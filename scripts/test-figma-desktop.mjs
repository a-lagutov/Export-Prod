import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { FIGMA_TEST_REPORT_ORIGIN } from './figma-test-config.mjs'

const execute = promisify(execFile)
const PROJECT_DIRECTORY = fileURLToPath(new URL('../', import.meta.url))
const LAUNCHER = fileURLToPath(new URL('../tests/figma/launch.swift', import.meta.url))
const REPORT_TIMEOUT_MS = 180_000
const REPORT_LIMIT_BYTES = 16_384

/** Accepts only a Figma Design file URL as the automation target. */
function parseDesignUrl(value) {
  const url = new URL(value)
  if (
    url.protocol !== 'https:' ||
    !['figma.com', 'www.figma.com'].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.port ||
    !/^\/design\/[a-z0-9]+(?:\/|$)/i.test(url.pathname)
  ) {
    throw new Error('Pass the HTTPS link to an empty Figma Design file.')
  }
  return url.href
}

/** Reads a bounded report with the fields written by the test plugin. */
async function readReport(request) {
  let size = 0
  const chunks = []
  for await (const chunk of request) {
    size += chunk.length
    if (size > REPORT_LIMIT_BYTES) throw new Error('Report is too large.')
    chunks.push(chunk)
  }
  const report = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (
    !['pass', 'fail'].includes(report?.status) ||
    !Array.isArray(report.lines) ||
    !report.lines.every((line) => typeof line === 'string')
  ) {
    throw new Error('Invalid test report.')
  }
  return report
}

/** Runs the launcher or build with a deadline and preserves its output. */
async function runProcess(command, args, env = process.env) {
  const { stdout, stderr } = await execute(command, args, {
    cwd: PROJECT_DIRECTORY,
    env,
    timeout: 90_000,
  })
  if (stdout.trim()) console.log(stdout.trim())
  if (stderr.trim()) console.error(stderr.trim())
}

/** Builds, launches, and waits for the in-plugin report. */
async function main() {
  const args = process.argv.slice(2)
  const [fileUrl] = args
  if (args.length === 1 && fileUrl === '--help') {
    console.log('Usage: npm run test:figma:desktop -- <https://www.figma.com/design/...>')
    console.log('       npm run test:figma:desktop -- --check')
    return
  }
  if (process.platform !== 'darwin') throw new Error('Figma Desktop test launch requires macOS.')
  if (args.length !== 1) throw new Error('Pass one Figma Design URL or --check.')
  const designUrl = fileUrl === '--check' ? null : parseDesignUrl(fileUrl)

  const moduleCache = await mkdtemp(join(tmpdir(), 'export-prod-swift-'))
  const swiftArguments = ['-swift-version', '6', '-module-cache-path', moduleCache, LAUNCHER]
  try {
    await runProcess('/usr/bin/swift', [...swiftArguments, '--check'])
    if (designUrl !== null) await runDesktopTest(designUrl, swiftArguments)
  } finally {
    await rm(moduleCache, { recursive: true, force: true })
  }
}

/** Collects the plugin report for one verified Figma document launch. */
async function runDesktopTest(designUrl, swiftArguments) {
  const reportPath = `/report/${randomBytes(16).toString('hex')}`
  const reportUrl = `${FIGMA_TEST_REPORT_ORIGIN}${reportPath}`
  const result = Promise.withResolvers()
  const server = createServer(
    { requestTimeout: 5_000, headersTimeout: 5_000 },
    async (request, response) => {
      if (request.url !== reportPath) {
        response.writeHead(404).end()
        return
      }
      // The test UI is in Figma's opaque iframe. The unguessable path scopes each run.
      response.setHeader('Access-Control-Allow-Origin', '*')
      response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
      response.setHeader('Access-Control-Allow-Private-Network', 'true')
      if (request.method === 'OPTIONS') {
        response.writeHead(204).end()
        return
      }
      if (request.method !== 'POST') {
        response.writeHead(405).end()
        return
      }
      try {
        const report = await readReport(request)
        response.writeHead(204).end()
        result.resolve(report)
      } catch {
        response.writeHead(400).end()
      }
    },
  )

  let timer
  try {
    const port = Number(new URL(FIGMA_TEST_REPORT_ORIGIN).port)
    const listening = once(server, 'listening')
    server.listen(port, '127.0.0.1')
    await listening
    await runProcess(process.execPath, ['scripts/build.js', '--figma-ui-tests'], {
      ...process.env,
      EXPORT_PROD_TEST_REPORT_URL: reportUrl,
    })
    await runProcess('/usr/bin/swift', [...swiftArguments, designUrl])
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(
          new Error(
            'Figma did not send a report. Check that the file is empty and the test plugin is registered.',
          ),
        )
      }, REPORT_TIMEOUT_MS)
    })
    const report = await Promise.race([result.promise, timeout])
    for (const line of report.lines) console.log(line.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ''))
    process.exitCode = report.status === 'pass' ? 0 : 1
  } finally {
    clearTimeout(timer)
    server.close()
  }
}

void main().catch((error) => {
  console.error(error.stderr?.trim() || error.message)
  process.exitCode = 1
})
