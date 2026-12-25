const path = require('node:path')
const typescript = require('typescript')

const SOURCE_ROOT = path.resolve(__dirname, '../src')
const LAYERS = ['app', 'pages', 'widgets', 'features', 'entities', 'shared']

module.exports = {
  meta: {
    messages: {
      boundary:
        'FSD layer "{{layer}}" cannot import "{{specifier}}". Use a lower layer or the same slice.',
    },
  },

  /**
   * Check static module references against the importing file's FSD layer and slice.
   * @param {import('eslint').Rule.RuleContext} context - The importing file's ESLint context.
   * @returns {import('eslint').Rule.RuleListener} Visitors for module references in source files.
   */
  create(context) {
    const filename = context.physicalFilename
    const [layer, slice] = path.relative(SOURCE_ROOT, filename).split(path.sep)
    const layerIndex = LAYERS.indexOf(layer)
    if (layerIndex === -1) return {}

    const compilerOptions = context.sourceCode.parserServices.program.getCompilerOptions()

    /**
     * Report a reference that goes upward or crosses into a sibling slice.
     * @param {object} node - A module reference with a source literal or import expression.
     */
    function checkImport({ source, expression }) {
      const reference = source ?? expression
      const specifier =
        reference?.type === 'TemplateLiteral' && reference.expressions.length === 0
          ? reference.quasis[0].value.cooked
          : reference?.value
      if (typeof specifier !== 'string') return

      // Resolve relative paths even when the target is an asset or does not yet exist.
      const target = /^\.{1,2}(?:\/|$)/.test(specifier)
        ? path.resolve(path.dirname(filename), specifier)
        : typescript.resolveModuleName(specifier, filename, compilerOptions, typescript.sys)
            .resolvedModule?.resolvedFileName
      if (!target) return

      const [targetLayer, targetSlice] = path.relative(SOURCE_ROOT, target).split(path.sep)
      const targetIndex = LAYERS.indexOf(targetLayer)
      if (targetIndex === -1 || targetIndex > layerIndex) return
      if (
        targetLayer === layer &&
        (layer === 'app' || layer === 'shared' || targetSlice === slice)
      ) {
        return
      }

      context.report({ node: reference, messageId: 'boundary', data: { layer, specifier } })
    }

    return {
      'ImportDeclaration, ExportNamedDeclaration, ExportAllDeclaration, ImportExpression, TSImportType, TSExternalModuleReference':
        checkImport,
    }
  },
}
