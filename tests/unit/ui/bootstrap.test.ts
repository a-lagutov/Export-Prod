// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => {
  vi.resetModules()
})

afterEach(() => {
  vi.doUnmock('@create-figma-plugin/ui')
  window.onmessage = null
  document.body.replaceChildren()
})

it('accepts a selection update before the iframe has mounted', async () => {
  const postMessage = vi.spyOn(window.parent, 'postMessage')
  await import('../../../src/app/index')
  const selection = new MessageEvent('message', {
    data: { pluginMessage: ['selection-change', { count: 1 }] },
  })

  expect(window.onmessage).toEqual(expect.any(Function))
  expect(() => window.onmessage!.call(window, selection)).not.toThrow()
  expect(document.body.childElementCount).toBe(0)
  expect(postMessage).not.toHaveBeenCalled()
})

it('shows the failure when Preact cannot mount the plugin', async () => {
  vi.doMock('@create-figma-plugin/ui', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@create-figma-plugin/ui')>()),
    render: () => () => {
      throw new Error('Unable to attach plugin')
    },
  }))
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  const root = document.createElement('div')
  root.id = 'create-figma-plugin'
  document.body.append(root)

  await import('../../../src/app/index')

  expect(document.body.textContent).toContain('Render error: Error: Unable to attach plugin')
  expect(consoleError).toHaveBeenCalledWith('[export-prod] render error:', expect.any(Error))
})
