// @vitest-environment jsdom

import { act } from 'preact/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import { click, control, labeled, messages, mouse, receive, root, type } from './driver'
import { ITEMS_FIXTURE, TREE_FIXTURE } from './fixtures'

const { convertFrame, assembleGif } = vi.hoisted(() => ({
  convertFrame: vi.fn(),
  assembleGif: vi.fn(),
}))

// The codecs have their own tests. Use deterministic image bytes to exercise the iframe protocol.
vi.mock('../../../src/shared/lib/compression', () => ({ convertFrame }))
vi.mock('../../../src/shared/lib/gif', () => ({ assembleGif }))

/** Supplies a common page scan to the export tab. */
async function scan() {
  await receive('scan-result', { tree: TREE_FIXTURE, items: ITEMS_FIXTURE })
}

/** Creates the code-thread payload for an individual raster item. */
function rasterPayload(itemIndex: number, index = itemIndex) {
  const { path, format, platformName } = ITEMS_FIXTURE[itemIndex]
  return {
    index,
    total: ITEMS_FIXTURE.length,
    path,
    format,
    platformName,
    pngBytes: new Uint8Array([1, 2, 3]).buffer,
  }
}

/** Creates the code-thread payload for the fixture GIF. */
function gifPayload() {
  const { path, platformName, width, height } = ITEMS_FIXTURE[3]
  return {
    index: 3,
    total: ITEMS_FIXTURE.length,
    path,
    platformName,
    width,
    height,
    frames: [new Uint8Array([4, 5]).buffer, new Uint8Array([6, 7]).buffer],
  }
}

/** Reads a browser Blob using the available iframe FileReader. */
function readBlob(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blob)
  })
}

beforeEach(() => {
  convertFrame.mockReset().mockResolvedValue(new Blob([new Uint8Array([1, 2, 3])]))
  assembleGif.mockReset().mockResolvedValue(new Blob([new Uint8Array([4, 5])]))
})

describe('export iframe', () => {
  it('rescans an empty page, edits limits in both views and preserves state across tabs', async () => {
    expect(root.textContent).toContain('Сканирование страницы...')
    expect(messages).toEqual(expect.arrayContaining([['scan'], ['get-sections']]))
    await receive('scan-result', { tree: [], items: [] })
    expect(root.textContent).toContain('Как настроить страницу')
    await click(labeled('Пересканировать'))
    expect(messages.at(-1)).toEqual(['scan'])
    await scan()

    const resizes = labeled(/^Ресайзы4 файла/, 'button')
    await mouse(resizes, 'mouseenter')
    await mouse(resizes, 'mousedown')
    await mouse(resizes, 'mouseup')
    await mouse(resizes, 'mouseleave')
    await click(resizes)
    expect(root.textContent).toContain('Лимиты по ресайзам')
    expect(root.textContent).toContain('(2 frames)')

    const frame = labeled('100x200', 'span')
    const frameRow = frame.parentElement!
    await mouse(frameRow, 'mouseenter')
    await mouse(frameRow, 'mouseleave')
    await click(frame)
    expect(document.activeElement).toBe(control('input', frameRow))
    await type(control('input', frameRow), '0.456')
    await act(() => control('input', frameRow).blur())

    const channel = labeled('Social', 'span')
    await mouse(channel.parentElement!, 'mouseenter')
    await mouse(channel.parentElement!, 'mouseleave')
    await click(channel)
    expect(root.textContent).not.toContain('100x200')
    await click(channel)
    expect(root.textContent).toContain('100x200')

    const search = control<HTMLInputElement>('input[placeholder^="Поиск"]')
    await type(search, 'no matching resize')
    expect(root.textContent).toContain('Ничего не найдено')
    await click(control('input[type=radio][value=table]'))
    expect(root.textContent).toContain('Ничего не найдено')
    await type(search, '100x200')
    expect(root.textContent).not.toContain('Ничего не найдено')
    expect(root.textContent).not.toContain('800x600')
    const tableFrame = labeled('100x200', 'span')
    await click(tableFrame)
    expect((document.activeElement as HTMLInputElement).value).toBe('0.456')
    await type(document.activeElement as HTMLInputElement, '0.789')
    await type(search, '')
    expect(root.textContent).toContain('(2 frames)')

    await click(labeled('Разместить', 'button'))
    expect(messages.at(-1)).toEqual(['get-sections'])
    await click(labeled('Экспорт', 'button'))
    expect(root.textContent).toContain('Лимиты по ресайзам')
    expect(control<HTMLInputElement>('input[type=radio][value=table]').checked).toBe(true)
    const storedFrame = labeled('100x200', 'span')
    await click(storedFrame)
    expect((document.activeElement as HTMLInputElement).value).toBe('0.789')
    await type(document.activeElement as HTMLInputElement, '-1')
    await act(() => (document.activeElement as HTMLInputElement).blur())
    expect(
      control<HTMLInputElement>('input', storedFrame.parentElement!.parentElement!).value,
    ).toBe('')
    await click(control('.back-row'))
    expect(root.textContent).toContain('Лимиты по площадкам')

    const resizeHandle = control('div[style*="nwse-resize"]')
    await mouse(resizeHandle, 'mousedown', 500)
    await mouse(window, 'mousemove', 530)
    expect(messages.at(-1)).toEqual(['resize', { height: window.innerHeight + 30 }])
    await mouse(window, 'mousemove', -2000)
    expect(messages.at(-1)).toEqual(['resize', { height: 200 }])
    await mouse(window, 'mouseup')
    const messageCount = messages.length
    await mouse(window, 'mousemove', 900)
    expect(messages).toHaveLength(messageCount)
  })

  it('packages raster and animated results and applies frame, platform and format limits by priority', async () => {
    await scan()
    const format = control('button[title="Экспортировать только JPG"]')
    const platform = control('button[title="Экспортировать JPG / TG Ads"]')
    await click(format.parentElement!)
    const formatInput = control<HTMLInputElement>('input', format.parentElement!)
    expect(document.activeElement).toBe(formatInput)
    await type(formatInput, '1.5')
    await click(platform.parentElement!)
    const platformInput = control<HTMLInputElement>('input', platform.parentElement!)
    expect(document.activeElement).toBe(platformInput)
    await type(platformInput, '1.25')

    await click(labeled('Задержка GIF'))
    const delay = document.activeElement as HTMLInputElement
    expect(delay.value).toBe('3')
    await type(delay, '1.25')
    await click(labeled(/^Ресайзы4 файла/, 'button'))
    await type(control('input', labeled('100x200', 'span').parentElement!), '0.5')
    await click(control('.back-row'))

    await click(labeled('Экспорт · 4 файла', 'button'))
    expect(messages.at(-1)).toEqual([
      'rename-frames',
      { filterFormat: undefined, filterPlatform: undefined },
    ])
    expect(root.textContent).toContain('Переименование фреймов...')
    expect(control<HTMLButtonElement>('button[title="Экспортировать только JPG"]').disabled).toBe(
      true,
    )
    expect(control<HTMLButtonElement>('button[title="Экспортировать JPG / TG Ads"]').disabled).toBe(
      true,
    )
    await scan()
    expect(root.textContent).toContain('Переименование фреймов...')
    await receive('rename-done')
    expect(messages.at(-1)).toEqual(['start-export'])
    await receive('frame-data', rasterPayload(0))
    expect(convertFrame).toHaveBeenLastCalledWith(new Uint8Array([1, 2, 3]), 'jpg', 512000)
    expect(messages.at(-1)).toEqual(['request-frame', { index: 1 }])
    await receive('frame-data', rasterPayload(1))
    expect(convertFrame).toHaveBeenLastCalledWith(new Uint8Array([1, 2, 3]), 'jpg', 1280000)
    await receive('frame-data', rasterPayload(2))
    expect(convertFrame).toHaveBeenLastCalledWith(new Uint8Array([1, 2, 3]), 'jpg', 1536000)
    await receive('gif-data', gifPayload())
    expect(assembleGif).toHaveBeenLastCalledWith(gifPayload().frames, 800, 600, 1250, null)
    expect(messages.at(-1)).toEqual(['request-frame', { index: 4 }])
    await receive('code-log', { level: 'info', message: 'fixture' })
    await receive('export-complete')
    await vi.waitFor(() => expect(root.textContent).toContain('Скачать ZIP'))
    expect(root.textContent).toContain('4 файла')

    let downloadedName: string | undefined
    let downloadedBlob: Blob | undefined
    vi.stubGlobal('URL', {
      /** Captures the ZIP blob in place of creating a browser download URL. */
      createObjectURL(blob: Blob) {
        downloadedBlob = blob
        return 'blob:export'
      },
    })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloadedName = this.download
    })
    await click(labeled(/^Скачать ZIP/, 'button'))
    expect(downloadedName).toBe('export-prod.zip')
    const archive = await JSZip.loadAsync(await readBlob(downloadedBlob!))
    expect(await archive.file('Social/VK/001-Spring/100x200.jpg')?.async('uint8array')).toEqual(
      new Uint8Array([1, 2, 3]),
    )
    expect(await archive.file('Display/Web/005-Motion/800x600.gif')?.async('uint8array')).toEqual(
      new Uint8Array([4, 5]),
    )
    expect(await archive.file('preview.html')?.async('string')).toContain('005-Motion/800x600.gif')
    await click(labeled('Очистить экспорт', 'span'))
    expect(messages.at(-1)).toEqual(['scan'])
  })

  it('stops requesting frames after cancellation and completes a filtered retry despite failed frames', async () => {
    await scan()
    await click(control('button[title="Экспортировать только JPG"]'))
    expect(messages.at(-1)).toEqual([
      'rename-frames',
      { filterFormat: 'jpg', filterPlatform: undefined },
    ])
    await receive('rename-done')
    await click(labeled('Отмена', 'span'))
    convertFrame.mockRejectedValueOnce(new Error('unreadable frame'))
    assembleGif.mockRejectedValueOnce(new Error('unreadable frames'))
    await receive('frame-data', rasterPayload(0))
    await receive('gif-data', gifPayload())
    expect(messages).not.toContainEqual(['request-frame', { index: 1 }])
    expect(messages).not.toContainEqual(['request-frame', { index: 4 }])
    expect(root.textContent).toContain('Экспорт · 4 файла')

    await click(control('button[title="Экспортировать JPG / TG Ads"]'))
    expect(messages.at(-1)).toEqual([
      'rename-frames',
      { filterFormat: 'jpg', filterPlatform: 'TG Ads' },
    ])
    await receive('rename-done')
    await receive('frame-data', { ...rasterPayload(1, 0), total: 1 })
    expect(messages.at(-1)).toEqual(['request-frame', { index: 1 }])
    await receive('export-complete')
    await vi.waitFor(() => expect(root.textContent).toContain('Скачать ZIP TG Ads'))
    let downloadedName: string | undefined
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:export' })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloadedName = this.download
    })
    await click(labeled(/^Скачать ZIP TG Ads/, 'button'))
    expect(downloadedName).toBe('export-prod-jpg-tg-ads.zip')
  })
})
