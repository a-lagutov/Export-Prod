import { execFile, spawn } from 'node:child_process'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const execute = promisify(execFile)
const FIGMA_EXECUTABLE = '/Applications/Figma.app/Contents/MacOS/Figma'
const PROJECT_DIRECTORY = fileURLToPath(new URL('../', import.meta.url))
const PLUGIN_NAME = 'Export Prod UI Tests'
const REPORT_TIMEOUT_MS = 300_000
const COMMAND_TIMEOUT_MS = 7_500
const QUIT_HELPER = fileURLToPath(new URL('../tests/figma/quit.swift', import.meta.url))
const BACKGROUND_SWITCHES = [
  '--disable-renderer-backgrounding',
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
]

/** Parses an exact public Figma Design URL into its desktop link and file key. */
export function parseFigmaDesignUrl(input) {
  let url
  try {
    url = new URL(input)
  } catch {
    throw new Error('Pass an HTTPS link to an empty Figma Design file.')
  }
  const match = /^\/design\/([a-z0-9]+)(?:\/|$)/i.exec(url.pathname)
  if (
    url.protocol !== 'https:' ||
    !['figma.com', 'www.figma.com'].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.port ||
    !match
  ) {
    throw new Error('Pass an HTTPS link to an empty Figma Design file.')
  }
  return {
    fileKey: match[1],
    deepLink: `figma://${url.pathname.slice(1)}${url.search}${url.hash}`,
  }
}

/** Returns the document key only for actual Figma editor routes. */
function targetFileKey(value) {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || !['figma.com', 'www.figma.com'].includes(url.hostname)) {
      return undefined
    }
    return /^\/(?:design|file)\/([a-z0-9]+)(?:\/|$)/i.exec(url.pathname)?.[1]
  } catch {
    return undefined
  }
}

/** Waits for a verified predicate with a bounded polling interval. */
async function waitFor(read, timeoutMs, failureMessage, signal) {
  const deadline = performance.now() + timeoutMs
  do {
    signal?.throwIfAborted()
    const value = await read()
    if (value) return value
    await sleep(150, undefined, { signal })
  } while (performance.now() < deadline)
  throw new Error(failureMessage)
}

/** Implements the private, NUL-delimited CDP pipe opened with the child process. */
export function createCdpClient(child) {
  const writer = child.stdio[3]
  const reader = child.stdio[4]
  const decoder = new StringDecoder('utf8')
  const pending = new Map()
  let nextId = 0
  let buffer = ''
  let connectionError

  /** Rejects all pending and future commands after transport closure. */
  function fail(error) {
    connectionError ??= error
    for (const request of pending.values()) {
      clearTimeout(request.timer)
      request.reject(connectionError)
    }
    pending.clear()
  }

  child.on('error', fail)
  child.on('exit', (code, signal) =>
    fail(new Error(`Figma closed its debugging pipe (${signal ?? code}).`)),
  )
  writer.on('error', fail)
  reader.on('error', fail)
  reader.on('end', () => fail(new Error('Figma closed its debugging pipe.')))
  reader.on('data', (chunk) => {
    buffer += decoder.write(chunk)
    for (let end = buffer.indexOf('\0'); end !== -1; end = buffer.indexOf('\0')) {
      const raw = buffer.slice(0, end)
      buffer = buffer.slice(end + 1)
      let message
      try {
        message = JSON.parse(raw)
      } catch (error) {
        fail(error)
        return
      }
      const request = pending.get(message.id)
      if (!request) continue
      pending.delete(message.id)
      clearTimeout(request.timer)
      if (message.error) {
        request.reject(new Error(`${request.method}: ${message.error.message}`))
      } else {
        request.resolve(message.result)
      }
    }
  })

  /** Sends one CDP command and resolves only its matching response. */
  function send(method, params = {}, sessionId) {
    if (connectionError) return Promise.reject(connectionError)
    const id = ++nextId
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(`Figma did not answer ${method}.`))
      }, COMMAND_TIMEOUT_MS)
      pending.set(id, { method, timer, resolve, reject })
      writer.write(JSON.stringify({ id, method, params, sessionId }) + '\0', (error) => {
        if (error) fail(error)
      })
    })
  }

  /** Closes this connection without automating a Figma quit action. */
  function disconnect() {
    fail(new Error('Disconnected from Figma.'))
    writer.destroy()
    reader.destroy()
    child.unref()
  }

  return { send, disconnect }
}

/** Refuses to attach to an existing app or trigger its singleton launch behavior. */
async function ensureDesktopClosed() {
  if (process.platform !== 'darwin') throw new Error('Figma Desktop test launch requires macOS.')
  await access(FIGMA_EXECUTABLE).catch(() => {
    throw new Error('Install Figma Desktop in /Applications and register the test manifest.')
  })
  try {
    await execute('/usr/bin/pgrep', ['-x', 'Figma'])
  } catch (error) {
    if (error.code === 1) return
    throw error
  }
  throw new Error('Quit Figma Desktop manually, then rerun this command.')
}

/** Opens a verified editor through Figma's own desktop scheme and private CDP pipe. */
export async function startFigmaCdp(input, { foreground = false } = {}) {
  const { fileKey, deepLink } = parseFigmaDesignUrl(input)
  await ensureDesktopClosed()
  const child = spawn(FIGMA_EXECUTABLE, ['--remote-debugging-pipe', ...BACKGROUND_SWITCHES], {
    stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
  })
  const client = createCdpClient(child)
  let sessionId

  /** Opens the draft without asking macOS to change the foreground application. */
  async function openDesign() {
    await execute('/usr/bin/open', [...(foreground ? [] : ['-g']), deepLink], {
      timeout: 10_000,
    })
  }

  /** Sends a command scoped to the verified editor target. */
  function cdp(method, params = {}) {
    return client.send(method, params, sessionId)
  }

  /** Evaluates a read in the editor, or in the explicitly supplied plugin frame context. */
  async function evaluate(expression, contextId) {
    const response = await cdp('Runtime.evaluate', {
      expression,
      contextId,
      returnByValue: true,
      awaitPromise: true,
    })
    if (response.exceptionDetails) {
      throw new Error(
        response.exceptionDetails.exception?.description ?? response.exceptionDetails.text,
      )
    }
    return response.result.value
  }

  /** Checks the editor identity before dispatching input to its renderer only. */
  async function isActiveEditor() {
    return evaluate(`location.protocol === 'https:' &&
      ['figma.com', 'www.figma.com'].includes(location.hostname) &&
      /^\\/(?:design|file)\\//i.test(location.pathname) &&
      location.pathname.split('/')[2] === ${JSON.stringify(fileKey)} &&
      ${foreground ? "document.visibilityState === 'visible' && document.hasFocus()" : 'true'}`)
  }

  /** Invokes only the unique exact Quick Actions result in the scoped editor. */
  async function launchTests() {
    await waitFor(
      () => evaluate(`!!document.querySelector('[aria-label="Main menu"]')`),
      15_000,
      'The requested Figma editor UI did not finish loading.',
    )
    if (await evaluate(`!!document.querySelector('iframe[title="Plugin: ${PLUGIN_NAME}"]')`)) {
      throw new Error('Close the existing test plugin window before starting another run.')
    }
    const key = { modifiers: 4, key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75 }
    await waitFor(
      async () => {
        if (await evaluate("document.activeElement?.placeholder === 'Search'")) return true
        if (foreground) {
          await openDesign()
          await cdp('Page.bringToFront')
        }
        await sleep(350)
        if (!(await isActiveEditor())) return false
        await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', macCharCode: 40, ...key })
        await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...key })
        await sleep(450)
        return evaluate("document.activeElement?.placeholder === 'Search'")
      },
      12_000,
      'Quick Actions did not open. Make sure the requested editable Figma Design file is active.',
    )
    if (!(await isActiveEditor()))
      throw new Error('The Figma editor lost focus before plugin search.')
    await cdp('Input.insertText', { text: PLUGIN_NAME })
    const point = await waitFor(
      () =>
        evaluate(`(() => {
        if (document.activeElement?.placeholder !== 'Search') return null
        const exact = [...document.querySelectorAll('body *')].filter(element =>
          element.childElementCount === 0 && element.textContent.trim() === ${JSON.stringify(PLUGIN_NAME)} &&
          element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible')
        if (exact.length !== 1) return null
        const leaf = exact[0]
        const bounds = leaf.getBoundingClientRect()
        const x = bounds.x + bounds.width / 2
        const y = bounds.y + bounds.height / 2
        const hit = document.elementFromPoint(x, y)
        return hit && (leaf.contains(hit) || hit.contains(leaf)) ? { x, y } : null
      })()`),
      8_000,
      'Could not find a unique Export Prod UI Tests result. Register the test manifest and retry.',
    )
    if (!(await isActiveEditor()))
      throw new Error('The Figma editor lost focus before plugin launch.')
    const mouse = { button: 'left', clickCount: 1, ...point }
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...mouse })
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...mouse })
  }

  /** Finds the test plugin iframe and its isolated execution context. */
  async function findReportFrame() {
    const { frameTree } = await cdp('Page.getFrameTree')
    const frames = [...(frameTree.childFrames ?? [])]
    for (const frame of frames) {
      frames.push(...(frame.childFrames ?? []))
      if (!frame.frame.url.startsWith('data:text/html')) continue
      try {
        const { executionContextId } = await cdp('Page.createIsolatedWorld', {
          frameId: frame.frame.id,
          worldName: 'export-prod-report',
        })
        if (
          await evaluate("!!document.querySelector('#figma-ui-test-report')", executionContextId)
        ) {
          return { executionContextId, frameId: frame.frame.id, sessionId }
        }
      } catch (error) {
        // Editor frames can detach while the plugin's iframe is being initialized.
        if (!/frame.*(?:not found|detach)|(?:find|destroy).*context/i.test(error.message))
          throw error
      }
    }
    return undefined
  }

  /** Reads the result from the test plugin after it publishes a terminal status. */
  async function readReport() {
    const frame = await findReportFrame()
    if (!frame) return undefined
    const report = await evaluate(
      `(() => {
        const element = document.querySelector('#figma-ui-test-report[data-result]')
        return element ? { status: element.dataset.result, text: element.textContent } : null
      })()`,
      frame.executionContextId,
    )
    return report && ['pass', 'fail'].includes(report.status) ? report : undefined
  }

  /** Waits until the test plugin publishes its final report. */
  function waitForReport(timeoutMs = REPORT_TIMEOUT_MS, signal) {
    return waitFor(readReport, timeoutMs, 'Figma did not publish a completed test report.', signal)
  }

  try {
    await client.send('Browser.getVersion')
    await openDesign()
    const editor = await waitFor(
      async () => {
        const { targetInfos } = await client.send('Target.getTargets')
        const matches = targetInfos.filter(
          (target) => target.type === 'page' && targetFileKey(target.url) === fileKey,
        )
        return matches.length === 1 ? matches[0] : undefined
      },
      40_000,
      'Could not identify a unique editor for the requested Figma Design file.',
    )
    const attachment = await client.send('Target.attachToTarget', {
      targetId: editor.targetId,
      flatten: true,
    })
    sessionId = attachment.sessionId
    if (!foreground) await cdp('Emulation.setFocusEmulationEnabled', { enabled: true })
    await waitFor(isActiveEditor, 15_000, 'The requested Figma Design editor never became active.')
    return {
      cdp,
      browserCdp: client.send,
      evaluate,
      findReportFrame,
      launchTests,
      readReport,
      waitForReport,
      disconnect: client.disconnect,
    }
  } catch (error) {
    client.disconnect()
    throw error
  }
}

/** Builds the isolated test plugin and returns the native test status to the terminal. */
async function main() {
  const args = process.argv.slice(2)
  if (args[0] === '--') args.shift()
  if (args.length === 1 && args[0] === '--help') {
    console.log(
      'Usage: npm run test:figma:cdp -- [--restart] [--foreground] [--extras] [--update-snapshots] <Figma Design URL>',
    )
    return
  }
  const flags = new Set(args.filter((argument) => argument.startsWith('--')))
  const urls = args.filter((argument) => !argument.startsWith('--'))
  if (
    urls.length !== 1 ||
    [...flags].some(
      (flag) => !['--restart', '--foreground', '--extras', '--update-snapshots'].includes(flag),
    )
  ) {
    throw new Error('Pass one Figma Design URL. Use --help for usage.')
  }
  const [url] = urls
  const update = flags.has('--update-snapshots')
  const extras = flags.has('--extras') || update
  parseFigmaDesignUrl(url)
  if (flags.has('--restart')) await quitFigma()
  await ensureDesktopClosed()
  const { stdout, stderr } = await execute(
    process.execPath,
    ['scripts/build.js', '--figma-ui-tests'],
    {
      cwd: PROJECT_DIRECTORY,
      timeout: 90_000,
      env: {
        ...process.env,
        EXPORT_PROD_TEST_REPORT_URL: '',
        EXPORT_PROD_FIGMA_EXTRAS: extras ? '1' : '0',
      },
    },
  )
  if (stdout.trim()) console.log(stdout.trim())
  if (stderr.trim()) console.error(stderr.trim())
  const figma = await startFigmaCdp(url, { foreground: flags.has('--foreground') })
  const interruption = new AbortController()
  /** Requests cleanup before releasing the private pipe. */
  function interrupt(signal) {
    interruption.abort(new Error(`Interrupted by ${signal}.`))
  }
  process.on('SIGINT', interrupt)
  process.on('SIGTERM', interrupt)
  try {
    await figma.launchTests()
    console.log('Started Export Prod UI Tests through CDP.')
    const extraOptions = {
      baselines: join(PROJECT_DIRECTORY, 'tests/figma/baselines'),
      artifacts: join(PROJECT_DIRECTORY, '.local/figma-screenshots'),
      update,
      signal: interruption.signal,
    }
    let extraError
    if (extras) {
      const { runDesktopExtras } = await import('./test-figma-extras.mjs')
      try {
        await runDesktopExtras(figma, extraOptions)
      } catch (error) {
        extraError = error
        console.error(error.message)
      }
    }
    interruption.signal.throwIfAborted()
    const report = await figma.waitForReport(undefined, interruption.signal)
    interruption.signal.throwIfAborted()
    console.log(report.text.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ''))
    if (extraError) throw extraError
    if (update && report.status === 'pass') {
      const { approveSnapshots } = await import('./test-figma-extras.mjs')
      await approveSnapshots(extraOptions)
    }
    process.exitCode = report.status === 'pass' ? 0 : 1
  } finally {
    process.off('SIGINT', interrupt)
    process.off('SIGTERM', interrupt)
    figma.disconnect()
  }
}

/** Requests a normal Figma quit only when the caller supplied --restart. */
async function quitFigma() {
  if (process.platform !== 'darwin') throw new Error('Figma Desktop test launch requires macOS.')
  const cache = await mkdtemp(join(tmpdir(), 'export-prod-figma-swift-'))
  try {
    await execute(
      '/usr/bin/swift',
      ['-swift-version', '6', '-module-cache-path', cache, QUIT_HELPER],
      {
        timeout: 30_000,
      },
    )
  } finally {
    await rm(cache, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main().catch((error) => {
    console.error(error.stderr?.trim() || error.message)
    process.exitCode = 1
  })
}
