const esbuild = require('esbuild')
const path = require('node:path')

/** Embeds the worker next to the UI; Figma does not load adjacent script files. */
module.exports = function inlineResizeWorker(root) {
  return {
    name: 'inline-resize-worker',
    /** Registers the worker bundle loader with esbuild. */
    setup(build) {
      build.onLoad({ filter: /[/\\]resize-worker-source\.ts$/ }, async () => {
        const result = await esbuild.build({
          absWorkingDir: root,
          entryPoints: ['src/shared/lib/resize.worker.ts'],
          bundle: true,
          write: false,
          metafile: true,
          minify: true,
          target: 'es2017',
          loader: { '.wasm': 'binary' },
          define: { __DEV__: 'false', __LOG_SERVER__: '""' },
        })
        return {
          contents: result.outputFiles[0].text,
          loader: 'text',
          watchFiles: Object.keys(result.metafile.inputs).map((file) => path.resolve(root, file)),
        }
      })
    },
  }
}
