const assert = require('node:assert/strict')
const { spawnSync, execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

const checker = path.resolve(__dirname, '../check-docs.cjs')

/** Check real Git ranges in an isolated repository. */
function checkRange(t, before, after) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'code-docs-'))
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }))
  /** Run Git without inheriting repository hooks or author settings. */
  function git(...args) {
    return execFileSync(
      'git',
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.com',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      { cwd, encoding: 'utf8' },
    ).trim()
  }
  /** Commit one fixture snapshot. */
  function commit(files) {
    for (const [file, text] of Object.entries(files)) {
      if (text === null) fs.rmSync(path.join(cwd, file))
      else fs.writeFileSync(path.join(cwd, file), text)
    }
    git('add', '-A')
    git('commit', '-qm', 'test snapshot')
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q')
  const base = commit(before)
  const head = commit(after)
  return spawnSync(process.execPath, [checker, base, head], { cwd, encoding: 'utf8' })
}

test('fails with locations for new undocumented declarations in each code language', (t) => {
  const result = checkRange(
    t,
    { 'lib.ts': 'function legacy() {}\n' },
    {
      'lib.ts':
        'function legacy() { return 1 }\nconst make = () => 1\nclass Box { open() {}; close = () => 1 }\ninterface Contract {}\n',
      'test.py': '"""Test module."""\nasync def load():\n    pass\n',
      'run.swift': '@MainActor private func launch() {}\nprotocol Runner {}\n',
      'run.sh': '#!/bin/bash\nstart() {\n  :\n}\n',
    },
  )
  assert.equal(result.status, 1, result.stderr)
  for (const [file, line, name] of [
    ['lib.ts', 2, 'make'],
    ['lib.ts', 3, 'Box'],
    ['lib.ts', 3, 'open'],
    ['lib.ts', 3, 'close'],
    ['lib.ts', 4, 'Contract'],
    ['test.py', 2, 'load'],
    ['run.swift', 1, 'launch'],
    ['run.swift', 2, 'Runner'],
    ['run.sh', 2, 'start'],
  ]) {
    assert.match(result.stderr, new RegExp(`${file}:${line}:.*${name}`))
  }
  assert.doesNotMatch(result.stderr, /legacy/)
})

test('accepts documented declarations and does not backfill an unchanged legacy function', (t) => {
  const result = checkRange(
    t,
    { 'lib.ts': 'function legacy() {}\n' },
    {
      'lib.ts':
        'function legacy() { return 1 }\n/** Creates a box. */\nexport const make = () => 1\n',
      'test.py':
        '"""Test module."""\nclass Box:\n    """Holds a result."""\n    def open(self):\n        """Return the result."""\n',
      'run.swift': '/// Starts the fixture.\n@MainActor\nprivate func launch() {}\n',
      'run.sh': '#!/bin/bash\n# Starts the fixture.\nstart() {\n  :\n}\n',
    },
  )
  assert.equal(result.status, 0, result.stderr)
})

test('fails when existing documentation is deleted; accepts a pure file rename', (t) => {
  const result = checkRange(
    t,
    {
      'lib.ts': '/** Exposes a number. */\nexport function value() { return 1 }\n',
      'old.py': 'def legacy():\n    pass\n',
    },
    {
      'lib.ts': 'export function value() { return 1 }\n',
      'old.py': null,
      'renamed.py': 'def legacy():\n    pass\n',
    },
  )
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /lib.ts:1:.*value/)
  assert.doesNotMatch(result.stderr, /renamed.py/)
})
