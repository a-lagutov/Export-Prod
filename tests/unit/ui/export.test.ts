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
  it('nests platform limit rows under their own format', async () => {
    await scan()
    const jpg = control<HTMLInputElement>('input[aria-label="JPG"]')
    const gif = control<HTMLInputElement>('input[aria-label="GIF"]')
    /** Finds platform controls rendered for the given format. */
    const platformsFor = (format: HTMLInputElement) =>
      Array.from(
        format.closest('.limit-row')?.nextElementSibling?.querySelectorAll('li > ul input[type="checkbox"]') ?? [],
      ).map((checkbox) => checkbox.getAttribute('aria-label'))

    expect(platformsFor(jpg)).toEqual(['JPG / Social / VK', 'JPG / Social / TG Ads', 'JPG / Social / Default'])
    expect(platformsFor(gif)).toEqual(['GIF / Display / Web'])
  })

  it('selects identical platform names separately by channel and applies the channel limit', async () => {
    const item = ITEMS_FIXTURE[0]
    const other = { ...item, path: item.path.replace('/Social/', '/Display/') }
    await receive('scan-result', { tree: TREE_FIXTURE, items: [item, other] })
    const social = control<HTMLInputElement>('input[aria-label="JPG / Social"]')
    const display = control<HTMLInputElement>('input[aria-label="JPG / Display"]')
    const socialPlatform = control<HTMLInputElement>('input[aria-label="JPG / Social / VK"]')
    const displayPlatform = control<HTMLInputElement>('input[aria-label="JPG / Display / VK"]')
    await click(display)
    expect(social.checked).toBe(true)
    expect(socialPlatform.checked).toBe(true)
    expect(displayPlatform.checked).toBe(false)
    expect(control<HTMLInputElement>('input[aria-label="JPG"]').indeterminate).toBe(true)
    await type(control('input[aria-label="Лимит веса"]', social.closest('.limit-row')!), '125')
    await click(labeled('Экспорт · 1 файл', 'button'))
    expect(messages.at(-1)).toEqual([
      'rename-frames', { targets: [{ format: 'jpg', channelName: 'Social', platformName: 'VK' }] },
    ])
    await receive('frame-data', rasterPayload(0))
    expect(convertFrame).toHaveBeenLastCalledWith(new Uint8Array([1, 2, 3]), 'jpg', 125000)
  })

  it('keeps a long platform name in the label and its weight field separate', async () => {
    const name = 'Яндекс Urban Ads - Горизонтальный баннер'
    await receive('scan-result', {
      tree: TREE_FIXTURE,
      items: [{ ...ITEMS_FIXTURE[0], platformName: name }],
    })
    const checkbox = control<HTMLInputElement>(`input[aria-label="JPG / Social / ${name}"]`)
    const row = checkbox.closest('.limit-row')!
    const label = control('.platform-limit-name', row)
    const weight = control('input[aria-label="Лимит веса"]', row)
    expect(label.textContent).toBe(name)
    expect(label.closest('label')?.contains(checkbox)).toBe(true)
    expect(weight.closest('label')).toBeNull()
    await click(label)
    expect(checkbox.checked).toBe(false)
    await type(weight as HTMLInputElement, '150')
    expect(checkbox.checked).toBe(false)
  })

  it('shows button and numeric hints immediately on hover but not on focus', async () => {
    await scan()
    const settings = control('button[aria-label="Настройки"]')
    expect(settings.hasAttribute('title')).toBe(false)
    await act(() => settings.focus())
    expect(root.querySelector('.hover-tooltip')).toBeNull()
    await mouse(settings.querySelector('svg')!, 'mouseover')
    expect(control('.hover-tooltip').textContent).toBe('Настройки')
    await mouse(settings, 'mouseout')
    expect(root.querySelector('.hover-tooltip')).toBeNull()

    const delay = control('input[aria-label="Задержка GIF"]')
    await mouse(delay, 'mouseover')
    expect(control('.hover-tooltip').textContent).toBe('Задержка GIF')
    await mouse(delay, 'mouseout')
    expect(root.querySelector('.hover-tooltip')).toBeNull()
  })

  it('shows the weight-limit hint for formats, platforms and both resize views', async () => {
    await scan()
    const selector = 'input[placeholder="0"]:not([aria-label="Задержка GIF"])'
    /** Checks that visible suggestions match the expected file limits. */
    function expectWeightHints() {
      const inputs = Array.from(root.querySelectorAll<HTMLInputElement>(selector))
      expect(inputs.length).toBeGreaterThan(0)
      for (const input of inputs) {
        expect(input.getAttribute('aria-label')).toBe('Лимит веса')
        expect(input.hasAttribute('title')).toBe(false)
        expect(input.closest('.num-input')?.getAttribute('data-tooltip')).toBe(
          'Лимит веса',
        )
      }
    }
    expectWeightHints()
    await click(labeled(/^Ресайзы4 файла/, 'button'))
    expectWeightHints()
    await click(control('input[type=radio][value=table]'))
    expectWeightHints()
  })

  it('toggles the platform from its row and label without changing selection from the limit input', async () => {
    await scan()
    const checkbox = control<HTMLInputElement>('input[aria-label="JPG / Social / TG Ads"]')
    const row = checkbox.closest<HTMLDivElement>('.limit-row')!
    const limit = control<HTMLInputElement>('input:not([type="checkbox"])', row)

    await click(row)
    expect(checkbox.checked).toBe(false)
    await click(limit)
    expect(checkbox.checked).toBe(false)
    await click(control('label', row))
    expect(checkbox.checked).toBe(true)
    await click(row)
    expect(checkbox.checked).toBe(false)
    await click(row)
    expect(checkbox.checked).toBe(true)

    await click(labeled('Экспорт · 4 файла', 'button'))
    await click(row)
    expect(checkbox.disabled).toBe(true)
    expect(checkbox.checked).toBe(true)
  })

  it('toggles the GIF format from its badge and row without toggling from numeric fields', async () => {
    await scan()
    const gif = control<HTMLInputElement>('input[aria-label="GIF"]')
    const platform = control<HTMLInputElement>('input[aria-label="GIF / Display / Web"]')
    const row = gif.closest<HTMLDivElement>('.limit-row')!

    await click(row)
    expect(gif.checked).toBe(false)
    expect(platform.checked).toBe(false)
    const fields = control('.format-limit-fields', row)
    const [delay, weight] = fields.querySelectorAll<HTMLInputElement>('input')
    expect(delay.value).toBe('3')
    expect(weight.value).toBe('')
    await click(delay)
    await click(weight)
    expect(gif.checked).toBe(false)
    await click(control('label span', row))
    expect(gif.checked).toBe(true)
    expect(platform.checked).toBe(true)

    await click(labeled('Экспорт · 4 файла', 'button'))
    await click(row)
    expect(gif.disabled).toBe(true)
    expect(gif.checked).toBe(true)
  })

  it('exports only the checked platform pairs from the main button', async () => {
    await scan()
    const jpg = control<HTMLInputElement>('input[aria-label="JPG"]')
    const gif = control<HTMLInputElement>('input[aria-label="GIF"]')
    expect(jpg.checked).toBe(true)
    expect(gif.checked).toBe(true)
    const previousMessageCount = messages.length
    await click(jpg)
    await click(gif)
    expect((labeled('Экспорт · 0 файлов', 'button') as HTMLButtonElement).disabled).toBe(true)
    await click(control('input[aria-label="JPG / Social / TG Ads"]'))
    expect(jpg.indeterminate).toBe(true)
    await click(gif)
    expect(messages).toHaveLength(previousMessageCount)
    await click(labeled('Экспорт · 2 файла', 'button'))
    expect(messages.at(-1)).toEqual([
      'rename-frames',
      {
        targets: [
          { format: 'jpg', channelName: 'Social', platformName: 'TG Ads' },
          { format: 'gif', channelName: 'Display', platformName: 'Web' },
        ],
      },
    ])
  })

  it('changes the section layout in settings and applies it to export and placement', async () => {
    await receive('scan-result', { tree: [], items: [] })
    expect(root.querySelector('input[role="switch"]')).toBeNull()
    const settingsTab = control('button[aria-label="Настройки"]')
    expect(settingsTab.textContent).toBe('')
    expect(settingsTab.querySelector('svg')).not.toBeNull()
    await click(settingsTab)
    const example = control('.settings-hint code')
    expect(example.textContent).toBe('JPG / 5_Context_Media / VK / 1234-card')
    const sectionToggle = control<HTMLInputElement>(
      'input[role="switch"][aria-label="Плоские секции"]',
    )
    expect(sectionToggle.checked).toBe(false)
    await click(example)
    expect(messages.at(-1)).toEqual(['set-flat-sections', { enabled: true }])
    await click(labeled('Экспорт', 'button'))
    expect(root.textContent).toContain('JPG / 5_Context_Media / VK / 1234-card')
    await click(labeled('Органайзер', 'button'))
    expect(root.querySelector('input[role="switch"]')).toBeNull()
    await click(control('button[aria-label="Настройки"]'))
    const restoredToggle = control<HTMLInputElement>('input[role="switch"]')
    expect(restoredToggle.checked).toBe(true)
    await click(restoredToggle.labels![0])
    expect(messages.at(-1)).toEqual(['set-flat-sections', { enabled: false }])
  })

  it('switches the plugin theme and language from settings', async () => {
    await receive('scan-result', { tree: [], items: [] })
    await click(control('button[aria-label="Настройки"]'))
    const plugin = control('[lang="ru"]')
    await click(control('input[type="radio"][value="dark"]'))
    expect(plugin.classList.contains('figma-dark')).toBe(true)
    await click(control('input[type="radio"][value="light"]'))
    expect(plugin.classList.contains('figma-light')).toBe(true)
    await click(control('input[type="radio"][value="figma"]'))
    expect(plugin.matches('.figma-light, .figma-dark')).toBe(false)

    await click(control('input[type="radio"][value="en"]'))
    expect(plugin.lang).toBe('en')
    expect(control('.settings-hint code').textContent).toBe(
      'JPG / 5_Context_Media / VK / 1234-card',
    )
    expect(control('input[role="switch"]').getAttribute('aria-label')).toBe('Flat sections')
    await click(labeled('Organizer', 'button'))
    expect(root.textContent).toContain('Select frames or components')
    await click(labeled('Export', 'button'))
    expect(root.textContent).toContain('How to set up the page')
    await click(control('button[aria-label="Settings"]'))
    await click(control('input[type="radio"][value="ru"]'))
    expect(plugin.lang).toBe('ru')
    expect(control('button[aria-label="Настройки"]').getAttribute('aria-current')).toBe('page')
  })

  it('updates the visible export progress when the language changes mid-export', async () => {
    await scan()
    await click(labeled(/^Экспорт · /, 'button'))
    expect(root.textContent).toContain('Переименование фреймов...')
    await click(control('button[aria-label="Настройки"]'))
    expect(control<HTMLInputElement>('input[role="switch"]').disabled).toBe(true)
    const messageCount = messages.length
    await click(control('.settings-hint code'))
    expect(messages).toHaveLength(messageCount)
    await click(control('input[type="radio"][value="en"]'))
    await click(labeled('Export', 'button'))
    expect(root.textContent).toContain('Renaming frames...')
    expect(root.textContent).not.toContain('Переименование фреймов...')
  })

  it('rescans an empty page, edits limits in both views and preserves state across tabs', async () => {
    expect(root.textContent).toContain('Сканирование страницы...')
    expect(messages).toEqual(expect.arrayContaining([['scan'], ['get-sections']]))
    await receive('scan-result', { tree: [], items: [] })
    expect(root.textContent).toContain('Как настроить страницу')
    await click(labeled('Пересканировать'))
    expect(messages.at(-1)).toEqual(['scan'])
    await scan()

    const resizes = labeled(/^Ресайзы4 файла/, 'button')
    expect(resizes.style.background).toBe('transparent')
    await mouse(resizes, 'mouseenter')
    await mouse(resizes, 'mousedown')
    await mouse(resizes, 'mouseup')
    await mouse(resizes, 'mouseleave')
    await click(resizes)
    expect(root.textContent).toContain('Лимиты по ресайзам')
    expect(root.textContent).toContain('(2 кадра)')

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
    expect(root.textContent).toContain('(2 кадра)')

    await click(labeled('Органайзер', 'button'))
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
    expect(root.textContent).not.toContain('Лимиты по площадкам')
    expect(root.querySelector('section[aria-label="Лимиты по площадкам"] input[aria-label="JPG"]')).not.toBeNull()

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

  it('normalizes a typed or pasted decimal comma in a weight limit', async () => {
    await scan()
    const gif = control('input[aria-label="GIF"]')
    const weight = control<HTMLInputElement>(
      '.format-limit-fields > :last-child input',
      gif.closest('.limit-row')!,
    )
    await type(weight, '12')
    await act(() => {
      weight.focus()
      weight.setSelectionRange(2, 2)
      weight.dispatchEvent(
        new KeyboardEvent('keydown', { key: ',', keyCode: 188, bubbles: true, cancelable: true }),
      )
    })
    expect(weight.value).toBe('12.')
    expect(weight.selectionStart).toBe(3)
    await type(weight, '12,5')
    expect(weight.value).toBe('12.5')

    await act(() => {
      weight.select()
      const paste = new Event('paste', { bubbles: true, cancelable: true })
      Object.defineProperty(paste, 'clipboardData', { value: { getData: () => '100,5' } })
      weight.dispatchEvent(paste)
    })
    expect(weight.value).toBe('100.5')
    await click(control('input[aria-label="JPG"]'))
    await click(labeled('Экспорт · 1 файл', 'button'))
    await receive('rename-done')
    await receive('gif-data', gifPayload())
    expect(assembleGif).toHaveBeenLastCalledWith(gifPayload().frames, 800, 600, 3000, 100500)
  })

  it.each([600, 700, 800])('exports GIF with the most specific delay of %i ms', async (expected) => {
    await scan()
    await click(control('input[aria-label="JPG"]'))
    /** Finds the GIF delay field in the platform list. */
    const delay = (label: string) => control<HTMLInputElement>(
      'input[aria-label="Задержка GIF"]',
      control(`input[aria-label="${label}"]`).closest('.limit-row')!,
    )
    await type(delay('GIF / Display'), '0.6')
    if (expected >= 700) await type(delay('GIF / Display / Web'), '0.7')
    await click(labeled(/^Ресайзы4 файла/, 'button'))
    /** Finds the matching per-resize GIF delay field. */
    const resizeDelay = () => control<HTMLInputElement>('input[aria-label="Задержка GIF"]')
    if (expected === 800) await type(resizeDelay(), '0.8')
    await click(control('input[type=radio][value=table]'))
    expect(resizeDelay().value).toBe(expected === 800 ? '0.8' : '')
    await click(control('.back-row'))
    await click(labeled('Экспорт · 1 файл', 'button'))
    await receive('gif-data', gifPayload())
    expect(assembleGif).toHaveBeenLastCalledWith(gifPayload().frames, 800, 600, expected, null)
  })

  it('shows the failed GIF path instead of offering an empty or oversized archive', async () => {
    await scan()
    await click(control('input[aria-label="JPG"]'))
    const format = control('input[aria-label="GIF"]')
    const weight = control(
      '.format-limit-fields > :last-child input',
      format.closest('.limit-row')!,
    )
    await type(weight, '100')
    await click(labeled('Экспорт · 1 файл', 'button'))
    await receive('rename-done')
    assembleGif.mockResolvedValueOnce(new Blob([new Uint8Array(100001)]))
    await receive('gif-data', gifPayload())
    expect(assembleGif).toHaveBeenLastCalledWith(gifPayload().frames, 800, 600, 3000, 100000)
    await receive('export-complete')
    expect(control('[role="alert"]').textContent).toContain('800x600.gif')
    expect(root.textContent).not.toContain('Скачать ZIP')
    await click(labeled('Экспорт · 1 файл', 'button'))
    expect(root.querySelector('[role="alert"]')).toBeNull()
  })

  it('packages raster and animated results and applies frame, platform and format limits by priority', async () => {
    await scan()
    const format = control<HTMLInputElement>('input[aria-label="JPG"]')
    const platform = control<HTMLInputElement>('input[aria-label="JPG / Social / TG Ads"]')
    const formatInput = control<HTMLInputElement>(
      'input[placeholder="0"]',
      format.closest('.limit-row')!,
    )
    await type(formatInput, '1500.5')
    const platformInput = control<HTMLInputElement>(
      'input[placeholder="0"]',
      platform.closest('.limit-row')!,
    )
    await type(platformInput, '1250')
    expect(format.checked).toBe(true)
    expect(platform.checked).toBe(true)

    const delay = control<HTMLInputElement>('input[aria-label="Задержка GIF"]')
    const delayField = delay.closest('.num-input')!
    expect(delay.hasAttribute('title')).toBe(false)
    expect(delayField.getAttribute('data-tooltip')).toBe('Задержка GIF')
    expect(delay.value).toBe('3')
    await type(delay, '1.25')
    await click(labeled(/^Ресайзы4 файла/, 'button'))
    await type(control('input', labeled('100x200', 'span').parentElement!), '500')
    await click(control('.back-row'))

    await click(labeled('Экспорт · 4 файла', 'button'))
    expect(messages.at(-1)).toEqual([
      'rename-frames',
      {
        targets: ITEMS_FIXTURE.map(({ format, path, platformName }) => ({ format, channelName: path.split('/')[1], platformName })),
      },
    ])
    expect(root.textContent).toContain('Переименование фреймов...')
    expect(control<HTMLInputElement>('input[aria-label="JPG"]').disabled).toBe(true)
    expect(control<HTMLInputElement>('input[aria-label="JPG / Social / TG Ads"]').disabled).toBe(true)
    await scan()
    expect(root.textContent).toContain('Переименование фреймов...')
    await receive('rename-done')
    expect(messages.at(-1)).toEqual(['start-export'])
    await receive('frame-data', rasterPayload(0))
    expect(convertFrame).toHaveBeenLastCalledWith(new Uint8Array([1, 2, 3]), 'jpg', 500000)
    expect(messages.at(-1)).toEqual(['request-frame', { index: 1 }])
    await receive('frame-data', rasterPayload(1))
    expect(convertFrame).toHaveBeenLastCalledWith(new Uint8Array([1, 2, 3]), 'jpg', 1250000)
    await receive('frame-data', rasterPayload(2))
    expect(convertFrame).toHaveBeenLastCalledWith(new Uint8Array([1, 2, 3]), 'jpg', 1500500)
    await receive('gif-data', gifPayload())
    expect(assembleGif).toHaveBeenLastCalledWith(gifPayload().frames, 800, 600, 1250, null)
    expect(messages.at(-1)).toEqual(['request-frame', { index: 4 }])
    await receive('code-log', { level: 'info', message: 'fixture' })
    await receive('export-complete')
    await vi.waitFor(() => expect(root.textContent).toContain('Скачать ZIP'))
    expect(labeled(/^Скачать ZIP · [\d.]+ КБ · 4 файла$/, 'button')).toBeDefined()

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
    const restart = control('button[aria-label="Запустить заново"]')
    expect(restart.querySelector('svg')).not.toBeNull()
    expect(restart.parentElement?.previousElementSibling).toBe(
      labeled(/^Скачать ZIP/, 'button').parentElement,
    )
    expect(root.textContent).not.toContain('Очистить экспорт')
    await click(restart)
    expect(messages.at(-1)).toEqual([
      'rename-frames',
      { targets: ITEMS_FIXTURE.map(({ format, path, platformName }) => ({ format, channelName: path.split('/')[1], platformName })) },
    ])
    await click(control('button[aria-label="Остановить экспорт"]'))
    await click(control('button[aria-label="Предыдущие выгрузки"]'))
    expect(labeled('export-prod.zip', 'button')).toBeDefined()
  })

  it('pauses between frames, resumes once and discards pending work when stopped', async () => {
    await scan()
    await click(labeled('Экспорт · 4 файла', 'button'))
    /** Finds the enabled control for pausing the export. */
    const pause = () => control('button[aria-label="Приостановить экспорт"]')
    /** Finds the enabled control for resuming the export. */
    const resume = () => control('button[aria-label="Продолжить экспорт"]')
    expect(pause().querySelector('svg')).not.toBeNull()
    await click(pause())
    await receive('rename-done')
    expect(root.textContent).toContain('Экспорт на паузе')
    expect(messages).not.toContainEqual(['start-export'])
    await click(resume())
    expect(messages.at(-1)).toEqual(['start-export'])

    await click(pause())
    await receive('frame-data', rasterPayload(0))
    expect(messages).not.toContainEqual(['request-frame', { index: 1 }])
    await click(resume())
    expect(messages.filter(([name]) => name === 'request-frame')).toEqual([
      ['request-frame', { index: 1 }],
    ])

    await click(pause())
    await receive('frame-data', rasterPayload(1))
    await click(control('button[aria-label="Остановить экспорт"]'))
    expect(messages.at(-1)).toEqual(['cancel-export'])
    expect(messages).not.toContainEqual(['request-frame', { index: 2 }])
    await click(labeled('Экспорт · 4 файла', 'button'))
    await receive('rename-done')
    expect(messages.at(-1)).toEqual(['start-export'])
    expect(pause()).toBeDefined()
  })

  it('stops requesting frames after cancellation and completes a filtered retry despite failed frames', async () => {
    await scan()
    await click(control('button[aria-label="Предыдущие выгрузки"]'))
    expect(root.textContent).toContain('В этом сеансе пока нет выгрузок')
    await click(control('button[aria-label="Назад"]'))
    await click(control('input[aria-label="GIF"]'))
    await click(labeled('Экспорт · 3 файла', 'button'))
    expect(messages.at(-1)).toEqual([
      'rename-frames',
      {
        targets: [
          { format: 'jpg', channelName: 'Social', platformName: 'VK' },
          { format: 'jpg', channelName: 'Social', platformName: 'TG Ads' },
          { format: 'jpg', channelName: 'Social', platformName: 'Default' },
        ],
      },
    ])
    await receive('rename-done')
    await click(control('button[aria-label="Остановить экспорт"]'))
    convertFrame.mockRejectedValueOnce(new Error('unreadable frame'))
    assembleGif.mockRejectedValueOnce(new Error('unreadable frames'))
    await receive('frame-data', rasterPayload(0))
    await receive('gif-data', gifPayload())
    expect(messages).not.toContainEqual(['request-frame', { index: 1 }])
    expect(messages).not.toContainEqual(['request-frame', { index: 4 }])
    expect(root.textContent).toContain('Экспорт · 3 файла')

    await click(control('input[aria-label="JPG"]'))
    await click(control('input[aria-label="JPG / Social / TG Ads"]'))
    await click(labeled('Экспорт · 1 файл', 'button'))
    expect(messages.at(-1)).toEqual([
      'rename-frames',
      { targets: [{ format: 'jpg', channelName: 'Social', platformName: 'TG Ads' }] },
    ])
    await receive('rename-done')
    await receive('frame-data', { ...rasterPayload(1, 0), total: 1 })
    expect(messages.at(-1)).toEqual(['request-frame', { index: 1 }])
    await receive('export-complete')
    await vi.waitFor(() => expect(root.textContent).toContain('Скачать ZIP TG Ads'))
    let downloadedName: string | undefined
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:export')
    vi.stubGlobal('URL', { createObjectURL })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloadedName = this.download
    })
    await click(labeled(/^Скачать ZIP TG Ads/, 'button'))
    expect(downloadedName).toBe('export-prod-jpg-tg-ads.zip')

    await click(control('input[aria-label="GIF"]'))
    const exportButton = labeled('Экспорт · 2 файла', 'button')
    const historyButton = control('button[aria-label="Предыдущие выгрузки"]')
    expect(historyButton.parentElement?.nextElementSibling).toBe(exportButton.parentElement)
    expect(root.textContent).not.toContain('Скачать предыдущий ZIP')
    await click(exportButton)
    await receive('rename-done')
    await receive('frame-data', { ...rasterPayload(1, 0), total: 2 })
    await receive('gif-data', { ...gifPayload(), index: 1, total: 2 })
    await receive('export-complete')
    await vi.waitFor(() => expect(root.textContent).toContain('Скачать ZIP ·'))

    downloadedName = undefined
    await click(control('button[aria-label="Предыдущие выгрузки"]'))
    expect(downloadedName).toBeUndefined()
    const archiveButtons = Array.from(root.querySelectorAll('button')).filter((button) =>
      button.textContent?.includes('.zip'),
    )
    expect(archiveButtons.map((button) => button.textContent)).toEqual([
      expect.stringContaining('export-prod.zip'),
      expect.stringContaining('export-prod-jpg-tg-ads.zip'),
    ])
    await click(archiveButtons[1])
    expect(createObjectURL).toHaveBeenCalledTimes(2)
    expect(createObjectURL.mock.calls[1][0]).toBe(createObjectURL.mock.calls[0][0])
    expect(downloadedName).toBe('export-prod-jpg-tg-ads.zip')
    await click(control('button[aria-label="Назад"]'))
    expect(root.textContent).toContain('Скачать ZIP ·')
  })
})
