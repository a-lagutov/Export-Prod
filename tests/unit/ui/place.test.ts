// @vitest-environment jsdom

import { act } from 'preact/test-utils'
import { describe, expect, it } from 'vitest'
import { click, control, labeled, messages, mouse, receive, root, type } from './driver'
import { SECTION_FIXTURE } from './fixtures'

describe('place iframe', () => {
  it('places selected frames from independent fields and a completed slash-separated path', async () => {
    await click(labeled('Разместить', 'button'))
    expect(root.textContent).toContain('Выделите фреймы на странице')
    await receive('sections-data', { sections: SECTION_FIXTURE })
    await receive('selection-change', { count: 2 })
    expect(root.textContent).toContain('Заполните все поля для размещения')
    await click(labeled('Выровнять секции', 'span'))
    expect(messages.at(-1)).toEqual(['align-sections'])

    const format = control<HTMLInputElement>('input[placeholder^="JPG"]')
    await act(() => format.focus())
    await type(format, 'jp')
    expect(root.textContent).not.toContain('WEBP')
    const option = labeled('JPG', 'div')
    await mouse(option, 'mouseenter')
    await mouse(option, 'mouseleave')
    await mouse(option, 'mousedown')
    expect(format.value).toBe('JPG')
    await type(control('input[placeholder*="Context"]'), ' Social ')
    await type(control('input[placeholder*="Bigo"]'), ' VK ')
    await type(control('input[placeholder*="1234"]'), ' 001-Spring ')
    await click(labeled('Поместить 2 фрейма в секции', 'button'))
    expect(messages.at(-1)).toEqual([
      'place-frames',
      {
        formatName: 'JPG',
        channelName: 'Social',
        platformName: 'VK',
        creativeName: '001-Spring',
      },
    ])
    await receive('place-result', { success: false, message: 'Place failed' })
    expect(root.textContent).toContain('Place failed')

    await click(control('input[type=radio][value=path]'))
    const path = control<HTMLInputElement>('.path-input-wrap input')
    await act(() => path.focus())
    for (const invalidPath of ['Other/', 'JPG/Missing/', 'JPG/Social/Missing/']) {
      await type(path, invalidPath)
      expect(root.textContent).toContain('Заполните все поля для размещения')
    }
    await type(path, 'jp')
    for (const completion of ['JPG', 'JPG/Social', 'JPG/Social/VK', 'JPG/Social/VK/002-Summer']) {
      await mouse(labeled(completion, 'div'), 'mousedown')
    }
    expect(path.value).toBe('JPG/Social/VK/002-Summer')
    await type(path, 'JPG/Social/VK/002-Summer/extra')
    expect(root.textContent).toContain('Поместить 2 фрейма в секции')
    await type(path, 'JPG/Social/VK/002-Summer')
    await act(() => path.blur())
    await act(() => path.focus())
    await act(() => path.blur())
    await click(labeled('Поместить 2 фрейма в секции', 'button'))
    expect(messages.at(-1)).toEqual([
      'place-frames',
      {
        formatName: 'JPG',
        channelName: 'Social',
        platformName: 'VK',
        creativeName: '002-Summer',
      },
    ])
    await receive('place-result', { success: true, message: 'Placed' })
    expect(root.textContent).toContain('Placed')
    await click(control('input[type=radio][value=fields]'))
    expect(control<HTMLInputElement>('input[placeholder^="JPG"]').value).toBe('JPG')
  })

  it('filters and collapses section branches and adds from tree and table controls', async () => {
    await click(labeled('Разместить', 'button'))
    await receive('sections-data', { sections: SECTION_FIXTURE })
    await click(control('input[type=radio][value=sections]'))
    const search = control<HTMLInputElement>('input[placeholder^="Поиск"]')
    expect(root.textContent).toContain('Выделите фреймы на странице')
    await click(control('button[title="Выделите фреймы на странице"]'))
    expect(messages.some(([name]) => name === 'place-frames')).toBe(false)
    await receive('selection-change', { count: 1 })

    for (const parent of ['JPG', 'Social', 'VK']) {
      const header = labeled(parent, '.tree-header span')
      await mouse(header.parentElement!, 'mouseenter')
      await mouse(header.parentElement!, 'mouseleave')
      await click(header)
      expect(root.textContent).not.toContain('001-Spring')
      await click(header)
      expect(root.textContent).toContain('001-Spring')
    }

    await type(search, 'spring')
    expect(root.textContent).not.toContain('002-Summer')
    const treeAdd = control('button[title="Добавить выделенные фреймы"]')
    await mouse(treeAdd.parentElement!, 'mouseenter')
    await mouse(treeAdd.parentElement!, 'mouseleave')
    await click(treeAdd)
    expect(messages.at(-1)).toEqual([
      'place-frames',
      {
        formatName: 'JPG',
        channelName: 'Social',
        platformName: 'VK',
        creativeName: '001-Spring',
      },
    ])

    await click(control('input[type=radio][value=table]'))
    expect(root.textContent).not.toContain('002-Summer')
    for (const filter of ['jpg', 'social', 'tg ads', 'winter']) {
      await type(search, filter)
      expect(root.textContent).toContain('003-Winter')
    }
    const tableAdd = control('button[title="Добавить выделенные фреймы"]')
    await mouse(tableAdd.parentElement!, 'mouseenter')
    await mouse(tableAdd.parentElement!, 'mouseleave')
    await click(tableAdd)
    expect(messages.at(-1)).toEqual([
      'place-frames',
      {
        formatName: 'JPG',
        channelName: 'Social',
        platformName: 'TG Ads',
        creativeName: '003-Winter',
      },
    ])
    await click(labeled('003-Winter', 'span'))
    expect(messages.at(-1)).toEqual([
      'place-frames',
      {
        formatName: 'JPG',
        channelName: 'Social',
        platformName: 'TG Ads',
        creativeName: '003-Winter',
      },
    ])
    await receive('selection-change', { count: 0 })
    await click(control('button[title="Выделите фреймы на странице"]'))
    await type(search, 'no matching section')
    expect(root.textContent).not.toContain('003-Winter')
  })
})
