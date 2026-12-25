const { execFileSync } = require('node:child_process')
const path = require('node:path')
const ts = require('typescript')

const js = /\.(?:[cm]?[jt]s|[jt]sx)$/
const swift =
  /^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:public|private|fileprivate|internal|package|open|static|class|final|override|required|convenience|mutating|nonmutating|nonisolated|distributed)\s+)*(?:(func|class|struct|actor|enum|protocol|extension|typealias)\s+([\w.]+)|(init|deinit)\b)/
const shell = /^\s*(?:function\s+([\w-]+)(?:\s*\(\s*\))?|([\w-]+)\s*\(\s*\))(?=\s*(?:\{|$))/

const python = String.raw`
import ast, json, sys


def missing(node, scope=''):
    """Yield qualified names and locations for declarations without docstrings."""
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
        name = node.name
        key = scope + name
        if not ast.get_docstring(node):
            yield [key, name, node.lineno]
        scope = key + '.'
    for child in ast.iter_child_nodes(node):
        yield from missing(child, scope)


source = ast.parse(sys.stdin.read())
rows = list(missing(source))
if not ast.get_docstring(source):
    rows.append(['<module>', '<module>', 1])
print(json.dumps(rows))
`

/** Collect named TypeScript and JavaScript declarations without JSDoc. */
function missingJs(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const rows = []
  /** Track enclosing declarations so members of unrelated classes do not match. */
  function visit(node, scope) {
    let name = node.name?.getText(source)
    let anchor = node
    if (
      (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      if (ts.isVariableDeclaration(node)) anchor = node.parent.parent
    } else if (!(
      ts.isFunctionDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isEnumDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node) ||
      ts.isConstructorDeclaration(node)
    )) {
      name = undefined
    }
    if (ts.isConstructorDeclaration(node)) name = 'constructor'
    if (
      !name &&
      (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) &&
      node.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.DefaultKeyword)
    )
      name = 'default'
    if (name) {
      const key = `${scope}${ts.SyntaxKind[node.kind]}:${name}`
      if (
        !ts.getJSDocCommentsAndTags(anchor).some((doc) => ts.isJSDoc(doc) && doc.comment?.length)
      ) {
        const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
        rows.push([key, name, line])
      }
      scope += `${name}.`
    }
    ts.forEachChild(node, (child) => visit(child, scope))
  }
  visit(source, '')
  return rows
}

/** Recognize the Swift and shell declaration forms used in the repository. */
function missingLines(text, pattern, isSwift) {
  const lines = text.split(/\r?\n/)
  return lines.flatMap((line, i) => {
    const match = line.match(pattern)
    if (!match) return []
    const name = isSwift ? (match[2] ?? match[3]) : (match[1] ?? match[2])
    let previous = i - 1
    while (isSwift && /^\s*@/.test(lines[previous] ?? '')) previous--
    const doc = isSwift ? /^\s*\/\/\/\s*\S/ : /^\s*#(?![!#])\s*\S/
    return doc.test(lines[previous] ?? '') ? [] : [[name, name, i + 1]]
  })
}

/** Return missing documentation for supported source files. */
function missing(file, text) {
  if (js.test(file)) return missingJs(file, text)
  if (file.endsWith('.py')) {
    return JSON.parse(execFileSync('python3', ['-c', python], { input: text, encoding: 'utf8' }))
  }
  if (file.endsWith('.swift')) return missingLines(text, swift, true)
  if (file.endsWith('.sh') || file.startsWith('.husky/') || file.startsWith('dev/hooks/')) {
    return missingLines(text, shell, false)
  }
  return []
}

/** Read Git objects without executing any code from the comparison. */
function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' })
}

/** Report new missing docs relative to a PR's merge base, retaining rename history. */
function check(base, head) {
  const root = git('rev-parse', '--show-toplevel').trim()
  process.chdir(root)
  const left = git('rev-parse', '--verify', '--end-of-options', `${base}^{commit}`).trim()
  const right = git('rev-parse', '--verify', '--end-of-options', `${head}^{commit}`).trim()
  const start = git('merge-base', left, right).trim()
  const changed = git(
    'diff',
    '--no-ext-diff',
    '--name-status',
    '-z',
    '-M',
    '--diff-filter=AMR',
    start,
    right,
  ).split('\0')
  let errors = 0
  for (let i = 0; changed[i];) {
    const status = changed[i++]
    const original = changed[i++]
    const file = status.startsWith('R') ? changed[i++] : original
    if (
      !/\.(?:[cm]?[jt]s|[jt]sx|py|swift|sh)$/.test(file) &&
      !file.startsWith('.husky/') &&
      !file.startsWith('dev/hooks/')
    )
      continue
    const known = new Map()
    if (status !== 'A') {
      for (const [key] of missing(original, git('show', `${start}:${original}`))) {
        known.set(key, (known.get(key) ?? 0) + 1)
      }
    }
    for (const [key, name, line] of missing(file, git('show', `${right}:${file}`))) {
      const count = known.get(key) ?? 0
      if (count > 0) known.set(key, count - 1)
      else {
        console.error(`${file}:${line}: Missing documentation for ${name}`)
        errors++
      }
    }
  }
  if (errors) process.exitCode = 1
  else console.log('Required code documentation check passed.')
}

if (process.argv.length < 3 || process.argv.length > 4) {
  console.error('Usage: node dev/check-docs.cjs <base> [head]')
  process.exitCode = 2
} else {
  check(process.argv[2], process.argv[3] ?? 'HEAD')
}
