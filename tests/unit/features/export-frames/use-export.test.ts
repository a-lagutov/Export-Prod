// @vitest-environment jsdom
import JSZip from 'jszip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h, render } from 'preact'
import { act } from 'preact/test-utils'
import type { ExportItem, TreeNode } from '../../../../src/entities/frame/model/types'
import { useExport } from '../../../../src/features/export-frames/model/useExport'

/** Message handler captured by the export hook test. */
type Handler = (payload?: unknown) => unknown

const transport = vi.hoisted(() => ({
  listeners: new Map<string, Handler>(),
  emit: vi.fn(),
  convert: vi.fn(),
  assemble: vi.fn(),
  track: vi.fn(),
  log: vi.fn(),
  error: vi.fn(),
  receiveLog: vi.fn(),
}))

vi.mock('@create-figma-plugin/utilities', () => ({
  emit: transport.emit,
  /** Stores and removes real hook subscriptions during the test. */
  on: (event: string, handler: Handler) => {
    transport.listeners.set(event, handler)
    return () => transport.listeners.delete(event)
  },
}))
vi.mock('../../../../src/shared/lib/compression', () => ({ convertFrame: transport.convert }))
vi.mock('../../../../src/shared/lib/gif', () => ({ assembleGif: transport.assemble }))
vi.mock('../../../../src/shared/analytics/index', () => ({ track: transport.track }))
vi.mock('../../../../src/shared/logger/index', () => ({
  log: transport.log,
  error: transport.error,
  fromCodeThread: transport.receiveLog,
}))

const JPG: ExportItem = {
  format: 'jpg',
  path: 'JPG/Channel/Web/Creative/20x10.jpg',
  platformName: 'Web',
  nodeIds: ['1'],
  width: 20,
  height: 10,
}
const GIF: ExportItem = {
  ...JPG,
  format: 'gif',
  path: 'GIF/Channel/Partner Site/Creative/20x10.gif',
  platformName: 'Partner Site',
  nodeIds: ['2', '3'],
}
const TREE: TreeNode[] = [
  {
    type: 'format',
    name: 'JPG',
    children: [
      {
        type: 'channel',
        name: 'Channel',
        children: [
          {
            type: 'platform',
            name: 'Web',
            children: [
              {
                type: 'creative',
                name: 'Creative',
                children: [{ type: 'frame', name: '20x10.jpg' }],
              },
            ],
          },
        ],
      },
    ],
  },
]
const RASTER = {
  index: 0,
  total: 1,
  path: JPG.path,
  platformName: JPG.platformName,
  format: JPG.format,
  pngBytes: new ArrayBuffer(2),
}
const ANIMATION = {
  index: 0,
  total: 1,
  path: GIF.path,
  platformName: GIF.platformName,
  frames: [new ArrayBuffer(2)],
  width: GIF.width,
  height: GIF.height,
}

let root: HTMLDivElement
let state: ReturnType<typeof useExport>

/** Mounts the actual hook without tying the test to an export screen layout. */
function ExportHarness() {
  state = useExport()
  return null
}

/** Delivers a Figma message inside Preact's render boundary. */
async function receive(event: string, payload?: unknown): Promise<void> {
  const handler = transport.listeners.get(event)
  expect(handler, event).toBeDefined()
  await act(async () => {
    await handler?.(payload)
  })
}

/** Announces the prepared export page through the standard scan response. */
async function ready(): Promise<void> {
  await receive('scan-result', { tree: TREE, items: [GIF, JPG] })
}

/** Reads the actual generated ZIP from jsdom's browser Blob. */
function readBlob(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blob)
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  transport.convert.mockResolvedValue(new Uint8Array([13, 20]))
  transport.assemble.mockResolvedValue(new Uint8Array([30, 44]))
  root = document.createElement('div')
  act(() => render(h(ExportHarness, {}), root))
})

afterEach(() => {
  act(() => render(null, root))
  expect(transport.listeners.size).toBe(0)
})

describe('export UI message flow', () => {
  it('requests a scan, transitions through empty and ready, and tracks opening once', async () => {
    expect(state.phase).toBe('loading')
    expect(transport.emit).toHaveBeenCalledWith('scan')
    await receive('scan-result', { tree: [], items: [] })
    expect(state.phase).toBe('empty')
    await ready()
    expect(state.phase).toBe('ready')
    expect(state.formatPlatforms).toEqual([
      { format: 'jpg', platforms: ['Web'] },
      { format: 'gif', platforms: ['Partner Site'] },
    ])
    expect(state.hasGif).toBe(true)
    expect(transport.track.mock.calls.filter(([event]) => event === 'plugin_opened')).toEqual([
      ['plugin_opened', { frame_count: 0, has_frames: false }],
    ])
    act(() => state.setSearch('different'))
    expect(state.filteredFlatRows).toHaveLength(0)
    act(() => state.handleRescan())
    expect(state.search).toBe('')
    expect(state.filteredFlatRows).toHaveLength(1)
    await receive('code-log', { level: 'info', message: 'host message', data: { ok: true } })
    expect(transport.receiveLog).toHaveBeenCalledWith('info', 'host message', { ok: true })
  })

  it.each([
    ['frame', { jpg: '0.3', 'jpg/Web': '0.2' }, { '20x10.jpg_jpg': '0.1' }, 102400],
    ['platform', { jpg: '0.3', 'jpg/Web': '0.2' }, { '20x10.jpg_jpg': '-1' }, 204800],
    ['format', { jpg: '0.3', 'jpg/Web': '0' }, {}, 307200],
    ['none', { jpg: '0' }, {}, null],
  ] as const)(
    'uses the %s size limit for the real archive pipeline',
    async (_name, platform, frame, limit) => {
      await ready()
      act(() => {
        state.setPlatformSizes(platform)
        state.setFrameSizes(frame)
      })
      act(() => state.handleExport({ format: 'jpg', platform: 'Web' }))
      expect(state.isExporting).toBe(true)
      expect(state.progress.total).toBe(1)
      expect(transport.emit).toHaveBeenLastCalledWith('rename-frames', {
        filterFormat: 'jpg',
        filterPlatform: 'Web',
      })
      await ready()
      expect(state.phase).toBe('exporting')
      await receive('rename-done')
      expect(transport.emit).toHaveBeenLastCalledWith('start-export')
      await receive('frame-data', RASTER)
      expect(transport.convert).toHaveBeenCalledWith(new Uint8Array(2), 'jpg', limit)
      expect(state.progressPct).toBe(100)
      expect(transport.emit).toHaveBeenLastCalledWith('request-frame', { index: 1 })
      await receive('export-complete')
      await vi.waitFor(() => expect(state.phase).toBe('done'))
      expect(state.exportedCount).toBe(1)
      const zip = await JSZip.loadAsync(await readBlob(state.zipBlob!))
      expect(await zip.file('Channel/Web/Creative/20x10.jpg')?.async('uint8array')).toEqual(
        new Uint8Array([13, 20]),
      )
      expect(await zip.file('preview.html')?.async('text')).toContain(
        'Channel/Web/Creative/20x10.jpg',
      )
      const openUrl = vi.fn(() => 'blob:export-test')
      const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        expect(this.download).toBe('export-prod-jpg-web.zip')
        expect(this.href).toBe('blob:export-test')
      })
      vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: openUrl }))
      state.handleDownload()
      expect(clicked).toHaveBeenCalledOnce()
      expect(openUrl).toHaveBeenCalledWith(state.zipBlob)
      expect(document.querySelector('a[download]')).toBeNull()
    },
  )

  it('uses the configured GIF delay, defaults invalid input, and resumes after encoder failures', async () => {
    await ready()
    act(() => {
      state.handleDownload()
      state.setGifDelay('0.7')
      state.handleExport({ platform: GIF.platformName })
    })
    expect(state.progress.total).toBe(1)
    await receive('gif-data', ANIMATION)
    expect(transport.assemble).toHaveBeenLastCalledWith(ANIMATION.frames, 20, 10, 700, null)
    act(() => state.setGifDelay('0'))
    transport.assemble.mockRejectedValueOnce(new Error('bad GIF'))
    await receive('gif-data', ANIMATION)
    expect(transport.assemble).toHaveBeenLastCalledWith(ANIMATION.frames, 20, 10, 3000, null)
    expect(transport.track).toHaveBeenCalledWith('export_error', {
      format: 'gif',
      error: 'Error: bad GIF',
    })
    expect(transport.emit).toHaveBeenLastCalledWith('request-frame', { index: 1 })
    transport.convert.mockRejectedValueOnce(new Error('bad raster'))
    await receive('frame-data', RASTER)
    expect(transport.track).toHaveBeenCalledWith('export_error', {
      format: 'jpg',
      error: 'Error: bad raster',
    })
    expect(transport.emit).toHaveBeenLastCalledWith('request-frame', { index: 1 })
  })

  it('does not ask Figma for another raster or GIF when its encoder finishes after cancellation', async () => {
    await ready()
    act(() => state.handleExport())
    expect(state.progress.total).toBe(2)
    act(() => state.handleCancel())
    expect(state.phase).toBe('ready')
    expect(state.progressPct).toBe(0)
    await receive('frame-data', RASTER)
    await receive('gif-data', ANIMATION)
    expect(transport.track).toHaveBeenCalledWith(
      'export_cancelled',
      expect.objectContaining({ frame_count: 2 }),
    )
    expect(transport.emit.mock.calls.some(([event]) => event === 'request-frame')).toBe(false)
  })
})
