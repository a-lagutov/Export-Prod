import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vitest/config'

const FIGMA_UTILITIES = '@create-figma-plugin/utilities'
const FIGMA_UI = '@create-figma-plugin/ui'

/**
 * Adapts the published Figma packages to Vite's loader. Their source maps point at TS files
 * omitted from the packages, and UI styles use a webpack-specific import prefix.
 * @returns Vite plugin.
 */
function loadFigmaPackages(): Plugin {
  return {
    name: 'load-figma-packages',
    enforce: 'pre',
    /** Normalizes published Figma package sources for Vite. */
    load(id) {
      if (
        !id.endsWith('.js') ||
        ![FIGMA_UTILITIES, FIGMA_UI].some((name) => id.includes(`/node_modules/${name}/`))
      ) {
        return null
      }
      return readFileSync(id, 'utf-8')
        .replace(/^\/\/# sourceMappingURL=.*$/gm, '')
        .replace(/(\bimport\s+['"])!(?=\.\.\/css\/)/g, '$1')
    },
  }
}

export default defineConfig({
  plugins: [loadFigmaPackages()],
  test: {
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    environment: 'node',
    setupFiles: ['tests/support/build-constants.ts'],
    restoreMocks: true,
    unstubGlobals: true,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      reportsDirectory: '.local/coverage',
      reporter: ['text', 'json-summary', 'html'],
      thresholds: { statements: 90, branches: 90, functions: 90, lines: 90 },
    },
    server: {
      deps: {
        // The utilities module binds `figma.ui.onmessage` at import time and keeps a module-level
        // handler registry. Inlining it puts it under Vitest's module registry, so
        // vi.resetModules() re-evaluates it against each test's fresh mock `figma`.
        inline: [FIGMA_UTILITIES, FIGMA_UI],
      },
    },
  },
})
