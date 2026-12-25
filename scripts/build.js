const esbuild = require('esbuild')
const inlineResizeWorker = require('./inline-resize-worker')
const minifyHtml = require('@minify-html/node')
const fs = require('fs')
const path = require('path')
const { FIGMA_TEST_REPORT_ORIGIN } = require('./figma-test-config.mjs')

const root = path.resolve(__dirname, '..')
const isFigmaUiTest = process.argv.includes('--figma-ui-tests')

// Load env files in CRA priority order (left = higher priority):
//   build:  .env.production.local > .env.local > .env.production > .env
//   watch:  .env.development.local > .env.local > .env.development > .env
//   test:   .env.test.local > .env.test > .env  (.env.local is skipped)
function loadEnv(mode) {
  const isTest = mode === 'test'
  const candidates = [
    `.env.${mode}.local`,
    ...(!isTest ? ['.env.local'] : []),
    `.env.${mode}`,
    '.env',
  ]
  const result = {}
  // Lowest priority first, higher priority overwrites
  for (const file of [...candidates].reverse()) {
    const filePath = path.join(root, file)
    if (!fs.existsSync(filePath)) continue
    const lines = fs.readFileSync(filePath, 'utf-8').split('\n')
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eq = trimmed.indexOf('=')
      if (eq === -1) continue
      const key = trimmed.slice(0, eq).trim()
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '')
      result[key] = val
    }
  }
  return result
}

const { execSync } = require('child_process')

const mode = isFigmaUiTest ? 'production' : process.env.NODE_ENV || 'production'
const env = isFigmaUiTest ? {} : loadEnv(mode)

let version
try {
  version = execSync('git describe --tags --abbrev=0', { encoding: 'utf-8' }).trim()
} catch {
  version = require('../package.json').version
}

// Inject POSTHOG_* vars as __VAR__ constants; always defined (empty string = analytics disabled)
const envDefine = Object.fromEntries(
  ['POSTHOG_KEY', 'POSTHOG_HOST'].map((k) => [`__${k}__`, JSON.stringify(env[k] ?? '')])
)
envDefine['__VERSION__'] = JSON.stringify(version)
envDefine['__DEV__'] = JSON.stringify(mode === 'development')
envDefine['__LOG_SERVER__'] = JSON.stringify(env.LOG_SERVER ?? '')
if (isFigmaUiTest) {
  const reportUrl = process.env.EXPORT_PROD_TEST_REPORT_URL ?? ''
  const reportPrefix = `${FIGMA_TEST_REPORT_ORIGIN}/report/`
  if (
    reportUrl &&
    (!reportUrl.startsWith(reportPrefix) || !/^[a-f0-9]{32}$/.test(reportUrl.slice(reportPrefix.length)))
  ) {
    throw new Error('Invalid local Figma UI test report URL')
  }
  envDefine['__FIGMA_UI_TEST_REPORT_URL__'] = JSON.stringify(reportUrl)
  envDefine['__FIGMA_UI_TEST_DESKTOP_EXTRAS__'] = JSON.stringify(
    process.env.EXPORT_PROD_FIGMA_EXTRAS === '1',
  )
}

/** Builds the production plugin or an isolated UI-test plugin. */
async function build() {
  const outputName = isFigmaUiTest ? 'dist-figma-test' : 'dist'
  const distDir = path.join(root, outputName)
  // Keep the production and UI-test artifacts independent.
  if (fs.existsSync(distDir)) {
    fs.rmSync(distDir, { recursive: true })
  }
  fs.mkdirSync(distDir)

  // 1. Bundle app/figma.ts → dist/code.js
  await esbuild.build({
    entryPoints: [path.join(root, isFigmaUiTest ? 'tests/figma/host.ts' : 'src/app/figma.ts')],
    bundle: true,
    outfile: path.join(distDir, 'code.js'),
    minify: true,
    target: 'es2017',
  })
  console.log(`✓ ${outputName}/code.js`)

  // Plugin: @create-figma-plugin/ui uses webpack "!" prefix to skip loaders.
  // Strip the "!" and resolve the CSS path normally.
  const fixFigmaPluginCssImports = {
    name: 'fix-figma-plugin-css',
    setup(build) {
      build.onResolve({ filter: /^!/ }, (args) => ({
        path: path.resolve(path.dirname(args.importer), args.path.slice(1)),
      }))
    },
  }

  // 3. Bundle app/index.tsx → JS + CSS in memory (write: false avoids intermediate files on disk)
  const uiResult = await esbuild.build({
    absWorkingDir: root,
    entryPoints: { ui: path.join(root, isFigmaUiTest ? 'tests/figma/ui.ts' : 'src/app/index.tsx') },
    bundle: true,
    outdir: distDir,
    write: false,
    // minifyIdentifiers must stay false: CSS module class names are shortened independently
    // per file, causing collisions (.t, .n etc. end up defined 3–9 times) that break styles.
    minifyWhitespace: true,
    minifySyntax: true,
    jsx: 'automatic',
    jsxImportSource: 'preact',
    define: {
      ...envDefine,
    },
    loader: { '.css': 'css', '.wasm': 'binary' },
    target: 'es2017',
    plugins: [fixFigmaPluginCssImports, inlineResizeWorker(root)],
  })

  // 4. Generate dist/ui.html — inline JS and CSS (Figma doesn't resolve external files)
  const jsFile = uiResult.outputFiles.find((f) => f.path.endsWith('.js'))
  const cssFile = uiResult.outputFiles.find((f) => f.path.endsWith('.css'))
  const jsContent = jsFile ? Buffer.from(jsFile.contents).toString('utf-8') : ''
  const cssContent = cssFile ? Buffer.from(cssFile.contents).toString('utf-8') : ''
  const cssTag = cssContent ? `<style>${cssContent}</style>` : ''
  const rawHtml = `<!DOCTYPE html><html><head><meta charset="utf-8">${cssTag}</head><body><div id="create-figma-plugin"></div><script>${jsContent}</script></body></html>`
  const html = minifyHtml.minify(Buffer.from(rawHtml), {
    minify_css: false, // already minified by esbuild
    minify_js: false,  // already minified by esbuild
  })
  fs.writeFileSync(path.join(distDir, 'ui.html'), html)
  console.log(`✓ ${outputName}/ui.html`)

  // 5. Generate dist/manifest.json from manifest.js + env
  const manifest = isFigmaUiTest
    ? {
        ...require('../manifest.js')({
          PLUGIN_NAME: 'Export Prod UI Tests',
          PLUGIN_ID: '904172803001120640',
        }),
        networkAccess: {
          allowedDomains: ['none'],
          devAllowedDomains: [FIGMA_TEST_REPORT_ORIGIN],
        },
      }
    : require('../manifest.js')(env)
  fs.writeFileSync(path.join(distDir, 'manifest.json'), JSON.stringify(manifest, null, 2))
  console.log(`✓ ${outputName}/manifest.json`)
}

build().catch((e) => {
  console.error(e)
  process.exit(1)
})
