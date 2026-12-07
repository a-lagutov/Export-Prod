import { describe, expect, it, vi } from 'vitest'

describe('analytics', () => {
  it('sends no request when analytics has no configured key', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const { track } = await import('../../../src/shared/analytics')

    track('export_started')

    expect(fetch).not.toHaveBeenCalled()
  })

  it('sends the version and session ID, adding the test-user property only in development', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: true })
      .mockRejectedValueOnce(new Error('offline'))
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('__POSTHOG_KEY__', 'fixture-key')
    vi.stubGlobal('__POSTHOG_HOST__', 'https://example.invalid')
    const { track } = await import('../../../src/shared/analytics')

    track('export_started', { frame_count: 2 })
    vi.stubGlobal('__DEV__', true)
    track('export_completed')
    await Promise.resolve()

    const [production, development] = fetch.mock.calls.map(([url, request]) => {
      expect(url).toBe('https://example.invalid/capture/')
      expect(request.method).toBe('POST')
      return JSON.parse(request.body)
    })
    expect(production).toMatchObject({
      api_key: 'fixture-key',
      distinct_id: expect.stringMatching(/^session_/),
      event: 'export_started',
      properties: { version: 'test', frame_count: 2 },
    })
    expect(production.properties).not.toHaveProperty('$set')
    expect(development).toMatchObject({
      distinct_id: production.distinct_id,
      event: 'export_completed',
      properties: { version: 'test', $set: { is_test_user: true } },
    })
  })
})

describe('plugin logger', () => {
  it('keeps local diagnostics and avoids network in production, even with a log server set', async () => {
    const fetch = vi.fn()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('__LOG_SERVER__', 'http://localhost:3001')
    const logger = await import('../../../src/shared/logger')

    logger.log('ready')
    logger.fromCodeThread('info', 'plugin is ready', { files: 2 })

    expect(log.mock.calls).toEqual([['ready'], ['[code] plugin is ready', { files: 2 }]])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('forwards UI, code and uncaught browser diagnostics and preserves native console/context calls', async () => {
    vi.resetModules()
    const fetch = vi
      .fn()
      .mockResolvedValue({ ok: true })
      .mockRejectedValueOnce(new Error('offline'))
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    const events = new EventTarget()
    const getContext = vi.fn().mockReturnValue('context')

    /** Exposes the browser canvas method that the development logger wraps. */
    class TestCanvas {
      /** Records which renderer and options reached the original method. */
      getContext(type: string, options?: Record<string, unknown>) {
        return getContext(type, options)
      }
    }

    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('window', events)
    vi.stubGlobal('HTMLCanvasElement', TestCanvas)
    vi.stubGlobal('__DEV__', true)
    vi.stubGlobal('__LOG_SERVER__', 'http://localhost:3001')
    const logger = await import('../../../src/shared/logger')

    logger.log('plain', 7)
    logger.warn('warning')
    logger.error('failed', { format: 'gif' })
    logger.info('started')
    logger.info('completed', { count: 1 })
    logger.fromCodeThread('warn', 'code warning')
    console.warn('native warning', 1)
    console.error('native error')
    events.dispatchEvent(
      Object.assign(new Event('error'), {
        message: 'runtime error',
        filename: 'ui.js',
        lineno: 2,
        colno: 4,
      }),
    )
    events.dispatchEvent(
      Object.assign(new Event('unhandledrejection'), { reason: new Error('rejected') }),
    )
    const canvas = new TestCanvas()
    expect(canvas.getContext('2d', { alpha: false })).toBe('context')
    expect(canvas.getContext('webgl')).toBe('context')
    await Promise.resolve()

    expect(log.mock.calls).toEqual([['plain', 7], ['[code] code warning']])
    expect(warn.mock.calls).toEqual([['warning'], ['native warning', 1]])
    expect(error.mock.calls).toEqual([['failed', { format: 'gif' }], ['native error']])
    expect(info.mock.calls).toEqual([['started'], ['completed', { count: 1 }]])
    expect(getContext.mock.calls).toEqual([
      ['2d', { willReadFrequently: true, alpha: false }],
      ['webgl', undefined],
    ])
    expect(fetch.mock.calls.every(([url]) => url === 'http://localhost:3001/log')).toBe(true)
    const entries = fetch.mock.calls.map(([, request]) => {
      const { timestamp, ...entry } = JSON.parse(request.body)
      expect(Number.isNaN(Date.parse(timestamp))).toBe(false)
      return entry
    })
    expect(entries).toEqual([
      { level: 'log', thread: 'ui', message: 'plain', data: 7 },
      { level: 'warn', thread: 'figma', message: 'warning' },
      { level: 'warn', thread: 'ui', message: 'warning' },
      { level: 'error', thread: 'figma', message: 'failed', data: [{ format: 'gif' }] },
      { level: 'error', thread: 'ui', message: 'failed', data: { format: 'gif' } },
      { level: 'info', thread: 'ui', message: 'started' },
      { level: 'info', thread: 'ui', message: 'completed', data: { count: 1 } },
      { level: 'warn', thread: 'code', message: 'code warning' },
      { level: 'warn', thread: 'figma', message: 'native warning', data: [1] },
      { level: 'error', thread: 'figma', message: 'native error' },
      {
        level: 'error',
        thread: 'figma',
        message: 'runtime error',
        data: { filename: 'ui.js', line: 2, col: 4 },
      },
      { level: 'error', thread: 'figma', message: 'Error: rejected' },
    ])
  })
})
