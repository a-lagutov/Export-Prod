// @vitest-environment jsdom

import { act } from 'preact/test-utils'
import { describe, expect, it } from 'vitest'
import { click, control, labeled, messages, mouse, receive, root, type } from './driver'
import { SECTION_FIXTURE } from './fixtures'

describe('place iframe', () => {
  it('places selected frames from independent fields and a completed slash-separated path', async () => {
    await click(labeled('Органайзер', 'button'))
    expect(root.textContent).toContain('Выделите фреймы или компоненты')
    expect(labeled('Поместить фреймы в секции', 'button')).toHaveProperty('disabled', true)
    await receive('sections-data', { sections: SECTION_FIXTURE })
    await receive('selection-change', { count: 2 })
    expect(root.textContent).toContain('Выбрано: 2 фрейма')
    expect(root.textContent).toContain('Заполните все поля для размещения')
    const action = labeled('Поместить 2 фрейма в секции', 'button')
    expect(action).toHaveProperty('disabled', true)
    await click(labeled('Выровнять секции', 'button'))
    expect(messages.at(-1)).toEqual(['align-sections'])

    for (const format of ['PNG', 'WEBP', 'GIF', 'JPG']) {
      await click(control(`input[type=radio][value="${format}"]`))
      expect(control('.section-preview').textContent).toContain(format)
    }
    const channel = control<HTMLInputElement>('input[placeholder*="Context"]')
    await act(() => channel.focus())
    await type(channel, 'Soc')
    const option = labeled('Social', 'div')
    await mouse(option, 'mouseenter')
    await mouse(option, 'mouseleave')
    await mouse(option, 'mousedown')
    expect(channel.value).toBe('Social')
    await type(channel, ' Social ')
    await type(control('input[placeholder*="Bigo"]'), ' VK ')
    await type(control('input[placeholder*="1234"]'), ' 001-Spring ')
    expect(action).toHaveProperty('disabled', false)
    expect(control('.section-preview').textContent).not.toContain('Новая')
    await click(action)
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
      expect(action).toHaveProperty('disabled', true)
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
    expect(control('input[value="JPG"]')).toHaveProperty('checked', true)
    await receive('selection-change', { count: 0 })
    expect(action).toHaveProperty('disabled', true)
  })

  it('offers conversion only when the current page has sections in the opposite layout', async () => {
    await click(labeled('Органайзер', 'button'))
    expect(root.textContent).not.toContain('Преобразовать во вложенные')
    await receive('sections-data', { sections: [], canConvert: true })
    await click(labeled('Преобразовать во вложенные', 'button'))
    expect(messages.at(-1)).toEqual(['convert-sections', { language: 'ru' }])
    await receive('sections-data', { sections: [] })
    expect(root.textContent).not.toContain('Преобразовать во вложенные')
    await click(control('button[aria-label="Настройки"]'))
    await click(control('.settings-hint code'))
    await click(labeled('Органайзер', 'button'))
    await receive('sections-data', { sections: [], canConvert: true })
    await click(labeled('Преобразовать в плоские', 'button'))
    expect(messages.at(-1)).toEqual(['convert-sections', { language: 'ru' }])
  })

  it('previews nested and flat paths without new-section badges', async () => {
    await click(labeled('Органайзер', 'button'))
    await receive('sections-data', { sections: SECTION_FIXTURE })
    await receive('selection-change', { count: 12 })
    await click(control('input[value="path"]'))
    const path = control<HTMLInputElement>('.path-input-wrap input')
    await type(path, 'jpg / Social / VK / 003-Winter')
    /** Finds the rendered section path preview. */
    const preview = () => control('.section-preview')
    expect(preview().querySelectorAll('li')).toHaveLength(4)
    expect(preview().textContent).toContain('003-Winter')
    expect(preview().textContent).not.toContain('Новая')
    await type(path, 'JPG/Email/VK/001-Spring')
    expect(preview().textContent).not.toContain('Новая')
    await click(control('button[aria-label="Настройки"]'))
    await click(control('.settings-hint code'))
    await click(control('input[value="en"]'))
    await click(labeled('Organizer', 'button'))
    expect(preview().querySelectorAll('li')).toHaveLength(1)
    expect(preview().textContent).toContain('JPG / Email / VK / 001-Spring')
    expect(preview().textContent).not.toContain('New')
    expect(root.textContent).toContain('12 frames selected')
    await type(path, 'jpg/Social/VK/001-Spring')
    expect(preview().textContent).not.toContain('New')
    await type(path, 'JPG/Social/VK/001-Spring/extra')
    expect(preview().querySelector('li')).toBeNull()
    expect(labeled('Place 12 frames in sections', 'button')).toHaveProperty('disabled', true)
  })

  it('filters and collapses section branches and adds from tree and table controls', async () => {
    await click(labeled('Органайзер', 'button'))
    await receive('sections-data', { sections: SECTION_FIXTURE })
    await click(control('input[type=radio][value=sections]'))
    expect(root.textContent?.match(/Выделите фреймы или компоненты/g)).toHaveLength(1)
    expect(root.textContent).not.toContain('Поместить фреймы в секции')
    const search = control<HTMLInputElement>('input[placeholder^="Поиск"]')
    expect(root.textContent).toContain('Выделите фреймы или компоненты')
    await click(control('button[aria-label="Выделите фреймы или компоненты"]'))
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
    const treeAdd = control('button[aria-label="Добавить выделенные фреймы"]')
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
    const tableAdd = control('button[aria-label="Добавить выделенные фреймы"]')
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
    await click(control('button[aria-label="Выделите фреймы или компоненты"]'))
    await type(search, 'no matching section')
    expect(root.textContent).not.toContain('003-Winter')
  })
})
