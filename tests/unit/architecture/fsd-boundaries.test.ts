import { resolve } from 'node:path'
import ts from 'typescript'
import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

const eslint = new ESLint()

describe('Feature-Sliced Design import boundaries', () => {
  it.each([
    ['shared/lib/preview.ts', 'import "../../app/figma"', 1],
    ['shared/lib/preview.ts', 'void import(`../../app/figma`)', 1],
    ['shared/lib/preview.ts', 'import "../../../src/app/figma"', 1],
    [
      'features/export-frames/api/index.ts',
      'import type { Placement } from "../../place-sections/api"',
      1,
    ],
    ['features/export-frames/api/index.ts', 'export * from "../../place-sections/api"', 1],
    [
      'features/export-frames/api/index.ts',
      'export { placeSections } from "../../place-sections/api"',
      1,
    ],
    ['features/export-frames/api/index.ts', 'void import("../../place-sections/api")', 1],
    [
      'features/export-frames/api/index.ts',
      'type Placement = import("../../place-sections/api").Placement',
      1,
    ],
    [
      'features/export-frames/api/index.ts',
      'import placement = require("../../place-sections/api")',
      1,
    ],
    ['features/export-frames/api/index.ts', 'import "../model/useExport"', 0],
    ['features/export-frames/api/index.ts', 'import "../../../entities/frame/model/tree"', 0],
    ['app/index.tsx', 'import "./figma"', 0],
    ['shared/lib/preview.ts', 'import "../config/strings"', 0],
    ['shared/lib/preview.ts', 'import "preact"', 0],
  ])('%s checks %s', async (file, source, expected) => {
    const [result] = await eslint.lintText(source, { filePath: `src/${file}` })

    expect(result.messages.filter(({ fatal }) => fatal)).toEqual([])
    expect(result.messages.filter(({ ruleId }) => ruleId === 'fsd/import-boundaries')).toHaveLength(
      expected,
    )
  })

  it('checks TypeScript path aliases', async () => {
    const filePath = 'src/shared/lib/preview.ts'
    const source = 'import "@app/figma"'
    const options = {
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      paths: { '@app/*': [resolve('src/app/*')] },
    }
    const host = ts.createCompilerHost(options)
    const getSourceFile = host.getSourceFile
    // ESLint's explicit TypeScript program must contain the same text as lintText.
    host.getSourceFile = (name, ...args) =>
      name === resolve(filePath)
        ? ts.createSourceFile(name, source, args[0])
        : getSourceFile(name, ...args)
    const program = ts.createProgram([resolve(filePath)], options, host)
    const eslintWithAlias = new ESLint({
      overrideConfig: {
        languageOptions: { parserOptions: { programs: [program] } },
      },
    })
    const [result] = await eslintWithAlias.lintText(source, { filePath })

    expect(result.messages).toEqual([expect.objectContaining({ ruleId: 'fsd/import-boundaries' })])
  })
})
