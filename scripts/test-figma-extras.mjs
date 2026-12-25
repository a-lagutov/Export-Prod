import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import JSZip from 'jszip'
import pixelmatch from 'pixelmatch'
import PNGJS from 'pngjs'

const { PNG } = PNGJS
const PLUGIN_FRAME = 'iframe[title="Plugin: Export Prod UI Tests"]'
const PALETTES = {
  light: {
    bg: '#ffffff',
    'bg-secondary': '#f5f5f5',
    'bg-tertiary': '#e6e6e6',
    'bg-hover': '#f5f5f5',
    'bg-selected': '#e5f4ff',
    'bg-brand': '#0d99ff',
    border: '#e6e6e6',
    'border-strong': '#2c2c2c',
    text: '#191919',
    'text-secondary': '#5e5e5e',
    'text-tertiary': '#808080',
    'text-disabled': '#b3b3b3',
    'text-brand': '#007be5',
    'text-onbrand': '#ffffff',
    'text-danger': '#dc3412',
    'bg-warning': '#ffc470',
    'text-onwarning': '#000000',
    'icon-onwarning': '#000000',
  },
  dark: {
    bg: '#2c2c2c',
    'bg-secondary': '#383838',
    'bg-tertiary': '#444444',
    'bg-hover': '#383838',
    'bg-selected': '#4a5878',
    'bg-brand': '#0d99ff',
    border: '#444444',
    'border-strong': '#ffffff',
    text: '#ffffff',
    'text-secondary': '#b3b3b3',
    'text-tertiary': '#8c8c8c',
    'text-disabled': '#757575',
    'text-brand': '#7cc4f8',
    'text-onbrand': '#ffffff',
    'text-danger': '#ff8a70',
    'bg-warning': '#ffc470',
    'text-onwarning': '#000000',
    'icon-onwarning': '#000000',
  },
}
const MAX_DIFF = 0.01

/** Polls observable CDP or filesystem state with a finite deadline. */
async function waitFor(read, timeout, message, signal) {
  const deadline = Date.now() + timeout
  do {
    signal?.throwIfAborted()
    const result = await read()
    if (result) return result
    await pause(150, undefined, { signal })
  } while (Date.now() < deadline)
  throw new Error(message)
}

/** Detects the exact isolated plugin frame while it waits for desktop verification. */
async function waitForStage(figma, stage, timeout, signal) {
  return waitFor(
    async () => {
      const frame = await figma.findReportFrame()
      if (!frame) return
      const state = await figma.evaluate(
        `(() => {
        const report = document.querySelector('#figma-ui-test-report')
        return { stage: report?.dataset.stage, result: report?.dataset.result }
      })()`,
        frame.executionContextId,
      )
      if (state.result) throw new Error(`Plugin ended before ${stage}.`)
      return state.stage === stage ? frame : undefined
    },
    timeout,
    `Plugin did not reach ${stage}.`,
    signal,
  )
}

/** Gets the visible plugin rectangle without capturing the surrounding Figma document. */
async function pluginRect(figma) {
  const bounds = await figma.evaluate(`(() => {
    const frame = document.querySelector(${JSON.stringify(PLUGIN_FRAME)})
    if (!frame || !frame.getClientRects().length) return null
    const { x, y, width, height } = frame.getBoundingClientRect()
    if (width < 200 || height < 200 || x < 0 || y < 0 ||
        x + width > innerWidth || y + height > innerHeight) return null
    return { x, y, width, height, scale: 1 / devicePixelRatio }
  })()`)
  if (!bounds) throw new Error('Plugin frame is clipped or missing.')
  return bounds
}

/** Applies a stable Figma token palette to the fixture without changing app preferences. */
async function applyPalette(figma, contextId, theme) {
  const properties = Object.entries(PALETTES[theme])
    .map(([token, value]) => `--figma-color-${token}:${value} !important`)
    .join(';')
  const css = `:root{${properties};color-scheme:${theme}}`
  await figma.evaluate(
    `(() => {
    const root = document.documentElement
    root.dataset.originalFigmaTheme ??= root.className
    root.classList.remove('figma-light', 'figma-dark')
    root.classList.add('figma-${theme}')
    let style = document.getElementById('export-prod-screenshot-theme')
    if (!style) {
      style = document.createElement('style')
      style.id = 'export-prod-screenshot-theme'
      document.head.append(style)
    }
    style.textContent = ${JSON.stringify(css)}
  })()`,
    contextId,
  )
  await pause(200)
}

/** Writes an actual screenshot and compares it to the committed approved image. */
async function compareSnapshot(image, theme, options) {
  const referencePath = join(options.baselines, `export-${theme}.png`)
  await writeFile(join(options.artifacts, `export-${theme}.png`), image)
  if (options.update) {
    console.log(`Snapshot ${theme}: captured for baseline review`)
    return
  }
  const actual = PNG.sync.read(image)
  const reference = PNG.sync.read(await readFile(referencePath))
  if (actual.width !== reference.width || actual.height !== reference.height) {
    throw new Error(
      `Snapshot ${theme}: expected ${reference.width}×${reference.height}, got ${actual.width}×${actual.height}.`,
    )
  }
  const diff = new PNG({ width: actual.width, height: actual.height })
  const changed = pixelmatch(reference.data, actual.data, diff.data, diff.width, diff.height, {
    threshold: 0.15,
  })
  const fraction = changed / (diff.width * diff.height)
  if (fraction > MAX_DIFF) {
    await writeFile(join(options.artifacts, `export-${theme}-diff.png`), PNG.sync.write(diff))
    throw new Error(
      `Snapshot ${theme}: ${(fraction * 100).toFixed(2)}% changed, limit ${MAX_DIFF * 100}%.`,
    )
  }
  console.log(`Snapshot ${theme}: PASS (${(fraction * 100).toFixed(2)}% changed)`)
}

/** Updates both reference files only after the caller has verified the completed run. */
export async function approveSnapshots(options) {
  const names = ['export-light.png', 'export-dark.png']
  const images = await Promise.all(names.map((name) => readFile(join(options.artifacts, name))))
  await mkdir(options.baselines, { recursive: true })
  await Promise.all(
    names.map((name, index) => writeFile(join(options.baselines, name), images[index])),
  )
}

/** Captures and verifies both theme variants of the same native Figma plugin surface. */
async function verifySnapshots(figma, frame, options) {
  const seen = new Set()
  try {
    for (const theme of ['light', 'dark']) {
      await applyPalette(figma, frame.executionContextId, theme)
      const { data } = await figma.cdp('Page.captureScreenshot', {
        format: 'png',
        clip: await pluginRect(figma),
        captureBeyondViewport: false,
      })
      const buffer = Buffer.from(data, 'base64')
      const checksum = createHash('sha256').update(buffer).digest('hex')
      if (seen.has(checksum)) throw new Error('Light and dark screenshots are identical.')
      seen.add(checksum)
      await compareSnapshot(buffer, theme, options)
    }
  } finally {
    await figma.evaluate(
      `(() => {
      const root = document.documentElement
      if (root.dataset.originalFigmaTheme !== undefined) {
        root.className = root.dataset.originalFigmaTheme
        delete root.dataset.originalFigmaTheme
      }
      document.getElementById('export-prod-screenshot-theme')?.remove()
    })()`,
      frame.executionContextId,
    )
  }
}

/** Confirms Figma writes a complete ZIP to disk after a real click on the download button. */
async function verifyNativeDownload(figma, frame, destination, signal) {
  const cdpBrowser = figma.browserCdp ?? figma.cdp
  signal?.throwIfAborted()
  try {
    await cdpBrowser('Browser.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: destination,
      eventsEnabled: true,
    })
    signal?.throwIfAborted()
    const bounds = await pluginRect(figma)
    const button = await figma.evaluate(
      `(() => {
      const matches = [...document.querySelectorAll('button')].filter(b =>
        /^Скачать ZIP · .* · 128 файлов$/.test(b.textContent.trim()) && !b.disabled && b.getClientRects().length)
      if (matches.length !== 1) return null
      const {x,y,width,height} = matches[0].getBoundingClientRect()
      return {x:x+width/2,y:y+height/2}
    })()`,
      frame.executionContextId,
    )
    if (!button) throw new Error('Native ZIP download button is missing.')
    const point = { x: bounds.x + button.x, y: bounds.y + button.y, button: 'left', clickCount: 1 }
    await figma.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...point })
    await figma.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point })
    const path = await waitFor(
      async () => {
        const files = await readdir(destination)
        return files.includes('export-prod.zip') ? join(destination, 'export-prod.zip') : undefined
      },
      20_000,
      'Figma did not write export-prod.zip to disk.',
      signal,
    )
    const zip = await JSZip.loadAsync(await readFile(path), { checkCRC32: true })
    const files = Object.values(zip.files).filter((file) => !file.dir)
    if (
      files.length !== 129 ||
      !zip.file('preview.html') ||
      files.filter((file) => file.name.endsWith('.png')).length !== 128
    ) {
      throw new Error(`Downloaded ZIP has unexpected contents (${files.length} files).`)
    }
    console.log('Native download: PASS (export-prod.zip, 128 PNG + preview.html)')
  } finally {
    await cdpBrowser('Browser.setDownloadBehavior', { behavior: 'default' })
  }
}

/** Sends the desktop result to the test fixture, even when a comparison fails. */
async function withStage(figma, stage, operation, timeout, signal) {
  const frame = await waitForStage(figma, stage, timeout, signal)
  console.log(`Desktop stage reached: ${stage}`)
  let failure
  try {
    await operation(frame)
  } catch (error) {
    failure = error
  }
  await figma.evaluate(
    `document.dispatchEvent(new CustomEvent('export-prod-desktop-stage', {
    detail: ${JSON.stringify({ stage, error: failure?.message })}
  }))`,
    frame.executionContextId,
  )
  if (failure) throw failure
}

/** Runs visual regression and the real download alongside the plugin's native scenarios. */
export async function runDesktopExtras(figma, options) {
  await mkdir(options.artifacts, { recursive: true })
  const destination = await mkdtemp(join(tmpdir(), 'export-prod-download-'))
  try {
    await withStage(
      figma,
      'visual-ready',
      (frame) => verifySnapshots(figma, frame, options),
      30_000,
      options.signal,
    )
    await withStage(
      figma,
      'download-ready',
      (frame) => verifyNativeDownload(figma, frame, destination, options.signal),
      240_000,
      options.signal,
    )
  } finally {
    await rm(destination, { recursive: true, force: true })
  }
}
