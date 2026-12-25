# Architecture

Export Prod is a Figma plugin for placing frames into sections and
batch-exporting JPG, PNG, WebP and GIF with file size limits. It packages
exports as a ZIP archive.

## Execution and dependency boundaries

| Entry point | Responsibilities |
| --- | --- |
| [Figma sandbox](../src/app/figma.ts) | Read and update the Figma page, track selection and export frame bytes through the Figma API. |
| [Plugin UI](../src/app/index.tsx) | Render the Preact UI, manage export options and assemble the ZIP inside the plugin iframe.
| [Resize worker](../src/shared/lib/resize.worker.ts) | Encode JPG, PNG, WebP and GIF off the UI thread. | |

The sandbox and UI exchange typed messages through `emit` and `on` from
`@create-figma-plugin/utilities`. The UI transfers raw frame buffers to the
worker and receives encoded blobs. If the host cannot start the worker, the
UI uses the same codecs directly. The sandbox and UI use
[shared config](../src/shared/config/index.ts). Source dependencies run
from `app` through `pages`, `widgets`, `features`, `entities` and `shared`.
ESLint enforces imports from lower layers and within the same slice. App
and Shared can also import across their own segments. Features own export
and placement flows. Frame scanning and tree data belong to the frame entity.

## Figma UI components

Use Figma-styled components from the community Create Figma Plugin toolkit
(`@create-figma-plugin/ui`) wherever they support the interaction. The plugin
uses library buttons, text fields, numeric inputs, segmented controls and
icons. Extend these components with local wrappers when the interaction
needs additional behavior.

## Section layouts

Nested pages group creatives by format, channel, platform, and creative. A flat
page stores each creative in a top-level `FORMAT/Channel/Platform/Creative`
section. Both layouts feed the same export hierarchy. Flat paths must have four
nonempty segments; conversion leaves ambiguous sections and nonempty parents
in place. An active export keeps its original queue when the page is rescanned.

## Resize and export encoding

The plugin UI sends raster buffers to an embedded worker and receives a Blob for
ZIP assembly. If worker startup is unavailable, the same codecs run in the UI.
JPEG uses MozJPEG; PNG keeps a fitting original or optimizes it with OxiPNG and
palette quantization; WebP uses the browser encoder. GIF uses local quantization
and indexed-frame encoding. Size limits use decimal kilobytes (1,000 bytes).
A GIF that cannot fit the requested cap is not silently resized or retimed.

Review the distribution terms for libimagequant before shipping a build.

## Build and release

[Build scripts](../scripts) bundle the two entry points into `dist/code.js`
and `dist/ui.html` directly with esbuild, embedding the worker in the latter.
They also generate
`dist/manifest.json` with the plugin's network settings. The
[release workflow](../.github/workflows/release.yml) packages `dist/` on a
version-tag push. See the [README](../README.md#environment-variables) for environment
precedence, optional PostHog analytics and the development log server.

Record significant changes using the [decision template](decisions/0000-template.md).
