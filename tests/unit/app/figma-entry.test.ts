/**
 * Code-thread entry point (src/app/figma.ts): window setup, feature registration, the pull-based
 * init handshake (no push on startup) and page-level Figma events.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as config from '../../../src/shared/config'
import {
  createMockFigma,
  flushAsync,
  frame,
  loadCodeThread,
  section,
  type MockFigmaHarness,
} from '../../support/mock-figma'

let harness: MockFigmaHarness

beforeEach(async () => {
  harness = createMockFigma()
  harness.build([section('JPG', [section('C', [section('P', [section('cr', [frame(10, 10)])])])])])
  // figma.ts references the build-injected __html__ global.
  vi.stubGlobal('__html__', '<html></html>')
  await loadCodeThread(harness, () => import('../../../src/app/figma'))
  await flushAsync()
})

describe('app/figma.ts', () => {
  it('opens the UI with the configured window size and theme colours', () => {
    expect(harness.figma.showUI).toHaveBeenCalledWith('<html></html>', {
      width: config.WINDOW_WIDTH,
      height: config.WINDOW_HEIGHT,
      themeColors: true,
    })
  })

  it('does not push data on startup (UI pulls via scan / get-sections)', () => {
    expect(harness.sentMessages).toEqual([])
  })

  it('registers both features: scan and get-sections are answered', () => {
    harness.send('scan')
    harness.send('get-sections')
    expect(harness.sentMessages.map(([name]) => name)).toEqual([
      'scan-result',
      'sections-data',
      'selection-change',
    ])
  })

  it('resize keeps the fixed width and clamps height to WINDOW_MIN_HEIGHT', () => {
    harness.send('resize', { height: 10 })
    harness.send('resize', { height: 700 })
    expect(harness.figma.ui.resize.mock.calls).toEqual([
      [config.WINDOW_WIDTH, config.WINDOW_MIN_HEIGHT],
      [config.WINDOW_WIDTH, 700],
    ])
  })

  it('currentpagechange pushes scan-result, sections-data and selection-change', () => {
    harness.trigger('currentpagechange')
    expect(harness.sentMessages.map(([name]) => name)).toEqual([
      'scan-result',
      'sections-data',
      'selection-change',
    ])
  })

  it('switches scanning, placement and alignment to top-level slash-named sections', async () => {
    const [existing, loose, invalid] = harness.build([
      section(' jpg / Context / VK / card ', [frame(300, 250, { name: 'banner' })]),
      frame(300, 250, { name: 'loose' }),
      section('JPG/Context/VK/card/extra', [frame(10, 10, { name: 'draft' })]),
    ])
    harness.send('set-flat-sections', { enabled: true })
    expect(harness.messagesNamed('scan-result').at(-1)?.[0]).toMatchObject({
      items: [{ path: 'JPG/Context/VK/card/300x250.jpg' }],
    })
    expect(harness.messagesNamed('sections-data').at(-1)?.[0]).toEqual({
      canConvert: true,
      sections: [
        {
          name: 'JPG',
          channels: [{ name: 'Context', platforms: [{ name: 'VK', creatives: ['card'] }] }],
        },
      ],
    })

    const target = {
      formatName: 'jpg',
      channelName: 'Context',
      platformName: 'VK',
      creativeName: 'card',
    }
    harness.page.selection = [loose]
    harness.send('place-frames', target)
    await flushAsync()
    expect(loose.parent).toBe(existing)
    expect(harness.messagesNamed('scan-result').at(-1)?.[0]).toMatchObject({
      items: [
        { path: 'JPG/Context/VK/card/300x250.jpg' },
        { path: 'JPG/Context/VK/card/300x250_2.jpg' },
      ],
    })

    harness.send('place-frames', { ...target, creativeName: 'other' })
    await flushAsync()
    const created = harness.findByName('JPG / Context / VK / other')!
    expect(created.parent).toBe(harness.page)
    expect(loose.parent).toBe(created)

    harness.send('align-sections')
    expect(existing.name).toBe('JPG / Context / VK / card')
    expect(created.name).toBe('JPG / Context / VK / other')
    expect(invalid.name).toBe('JPG/Context/VK/card/extra')
    expect(existing.children[0].name).toBe('300x250')
    expect(loose.name).toBe('300x250')
    expect(invalid.children[0].name).toBe('draft')

    harness.send('scan')
    expect(harness.messagesNamed('scan-result').at(-1)?.[0]).toMatchObject({
      items: [
        { path: 'JPG/Context/VK/card/300x250.jpg' },
        { path: 'JPG/Context/VK/other/300x250.jpg' },
      ],
    })

    harness.send('set-flat-sections', { enabled: false })
    expect(harness.messagesNamed('scan-result').at(-1)?.[0]).toMatchObject({
      items: [{ path: 'JPG/C/P/cr/10x10.jpg' }],
    })
  })

  it('exports GIF rows independently from flat sections that share a path', async () => {
    const [first, second] = harness.build([
      section('GIF/C/P/cr', [frame(20, 10, { x: 45 }), frame(20, 10, { x: 0 })]),
      section('gif/C/P/cr', [frame(20, 10)]),
      section('GIF/C/../cr', [frame(20, 10)]),
      section('GIF//P/cr', [frame(20, 10)]),
      section('BMP/C/P/cr', [frame(20, 10)]),
    ])
    harness.send('set-flat-sections', { enabled: true })
    expect(harness.messagesNamed('scan-result').at(-1)?.[0]).toMatchObject({
      items: [
        { path: 'GIF/C/P/cr/20x10.gif', nodeIds: [first.children[1].id, first.children[0].id] },
        { path: 'GIF/C/P/cr/20x10_2.gif', nodeIds: [second.children[0].id] },
      ],
    })

    harness.send('start-export')
    await flushAsync()
    expect(harness.messagesNamed('gif-data').at(-1)?.[0]).toMatchObject({
      path: 'GIF/C/P/cr/20x10.gif',
      platformName: 'P',
      total: 2,
    })
  })

  it('keeps selected frames in place when a flat target contains an extra slash', async () => {
    const [loose] = harness.build([frame(30, 25)])
    harness.page.selection = [loose]
    harness.send('set-flat-sections', { enabled: true })
    harness.send('place-frames', {
      formatName: 'JPG',
      channelName: 'Context',
      platformName: 'VK',
      creativeName: 'card/draft',
    })
    await flushAsync()
    expect(harness.page.children).toEqual(expect.arrayContaining([loose]))
    expect(harness.page.children.filter((node) => node.type === 'SECTION')).toHaveLength(1)
    expect(harness.messagesNamed('place-result').at(-1)?.[0]).toMatchObject({ success: false })
  })

  it('keeps the refreshed layout when an in-flight rename is cancelled', async () => {
    harness.build([section('PNG/C/P/flat', [frame(25, 30)])])
    harness.send('scan')
    harness.send('rename-frames', {})
    harness.send('cancel-export')
    harness.send('set-flat-sections', { enabled: true })
    await flushAsync()

    expect(harness.messagesNamed('rename-done')).toHaveLength(0)
    expect(harness.messagesNamed('scan-result').at(-1)?.[0]).toMatchObject({
      items: [{ path: 'PNG/C/P/flat/25x30.png' }],
    })
  })

  it('counts selected frames, components and nested instances, but not rectangles', () => {
    const [frameNode, component, rectangle] = harness.build([
      frame(1, 1),
      frame(1, 1, { type: 'COMPONENT' }),
      frame(1, 1, { type: 'RECTANGLE' }),
    ])
    const [instance] = harness.build([frame(1, 1, { type: 'INSTANCE' })], component)
    harness.page.selection = [frameNode, component, instance, rectangle]
    harness.send('get-sections')
    harness.trigger('currentpagechange')
    harness.trigger('selectionchange')
    expect(harness.messagesNamed('selection-change')).toEqual([
      [{ count: 3 }],
      [{ count: 3 }],
      [{ count: 3 }],
    ])
  })
})
