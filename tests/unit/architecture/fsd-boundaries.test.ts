import { resolve } from 'node:path'
import ts from 'typescript'
import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

/**
 * Lints an in-memory fixture against the FSD import rule.
 * @param filePath - Virtual path that determines the importing layer and slice.
 * @param source - TypeScript fixture to lint at that path.
 * @param paths - Optional TypeScript aliases used by the fixture.
 * @returns The ESLint result for the fixture.
 */
async function lintSnippet(filePath: string, source: string, paths?: ts.CompilerOptions['paths']) {
  const fileName = resolve(filePath)
  const options: ts.CompilerOptions = {
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noLib: true,
    noResolve: true,
    paths,
  }
  const host = ts.createCompilerHost(options)
  const getSourceFile = host.getSourceFile
  // Coverage loads the real source files; lint the snippet rather than a cached file AST.
  host.getSourceFile = (name, ...args) =>
    name === fileName ? ts.createSourceFile(name, source, args[0]) : getSourceFile(name, ...args)
  const program = ts.createProgram([fileName], options, host)
  const eslint = new ESLint({
    ruleFilter: ({ ruleId }) => ruleId === 'fsd/import-boundaries',
    overrideConfig: { languageOptions: { parserOptions: { programs: [program] } } },
  })
  const [result] = await eslint.lintText(source, { filePath })
  return result
}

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
    const result = await lintSnippet(`src/${file}`, source)

    expect(result.messages.filter(({ fatal }) => fatal)).toEqual([])
    expect(result.messages.filter(({ ruleId }) => ruleId === 'fsd/import-boundaries')).toHaveLength(
      expected,
    )
  })

  it('checks TypeScript path aliases', async () => {
    const filePath = 'src/shared/lib/preview.ts'
    const source = 'import "@app/figma"'
    const result = await lintSnippet(filePath, source, { '@app/*': [resolve('src/app/*')] })

    expect(result.messages).toEqual([expect.objectContaining({ ruleId: 'fsd/import-boundaries' })])
  })
})
