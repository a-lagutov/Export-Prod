import { describe, expect, it } from 'vitest'
import { declension } from '../../../src/shared/lib/declension'
import { getI18n } from '../../../src/shared/i18n'

const { messages, plurals } = getI18n('ru')

describe('declension', () => {
  const fileForm = (count: number) => declension(count, 'файл', 'файла', 'файлов')

  it.each([
    [1, 'файл'],
    [21, 'файл'],
    [101, 'файл'],
    [2, 'файла'],
    [3, 'файла'],
    [4, 'файла'],
    [22, 'файла'],
    [0, 'файлов'],
    [5, 'файлов'],
    [10, 'файлов'],
    [11, 'файлов'],
    [12, 'файлов'],
    [14, 'файлов'],
    [19, 'файлов'],
    [111, 'файлов'],
    [112, 'файлов'],
    [25, 'файлов'],
  ])('%i → %s', (count, expected) => {
    expect(fileForm(count)).toBe(expected)
  })

  it('uses the absolute value for negative numbers', () => {
    expect(fileForm(-1)).toBe('файл')
    expect(fileForm(-3)).toBe('файла')
    expect(fileForm(-11)).toBe('файлов')
  })
})

describe('UI string templates', () => {
  it('exportBtnLabel declines "файл"', () => {
    expect(plurals.exportFiles(1)).toBe('Экспорт · 1 файл')
    expect(plurals.exportFiles(3)).toBe('Экспорт · 3 файла')
    expect(plurals.exportFiles(42)).toBe('Экспорт · 42 файла')
    expect(plurals.exportFiles(15)).toBe('Экспорт · 15 файлов')
  })

  it('placement labels decline "фрейм"', () => {
    expect(plurals.placeFrames(1)).toBe('Поместить 1 фрейм в секции')
    expect(plurals.placeFrames(5)).toBe('Поместить 5 фреймов в секции')
  })

  it('progressProcessing shows a 1-based index', () => {
    expect(messages.processing({ index: 0, total: 3, path: 'JPG/a/b/c/1x1.jpg' })).toBe(
      'Обработка 1/3: JPG/a/b/c/1x1.jpg',
    )
  })

  it('identifies the current GIF progress item', () => {
    expect(messages.assemblingGif({ index: 1, total: 3, path: 'GIF/a/b/c/1x1.gif' })).toBe(
      'Сборка GIF 2/3: GIF/a/b/c/1x1.gif',
    )
  })

  it('placeResultMessage handles 1, 2–4 and 5–20', () => {
    expect(plurals.placedFrames(1, 'JPG / Ch / VK / cr')).toBe(
      '1 фрейм помещён в JPG / Ch / VK / cr',
    )
    expect(plurals.placedFrames(3, 'JPG / Ch / VK / cr')).toBe(
      '3 фрейма помещено в JPG / Ch / VK / cr',
    )
    expect(plurals.placedFrames(11, 'JPG / Ch / VK / cr')).toBe(
      '11 фреймов помещено в JPG / Ch / VK / cr',
    )
  })

  it('placeResultMessage declines counts above 20 like declension()', () => {
    expect(plurals.placedFrames(21, 'JPG / Ch / VK / cr')).toBe(
      '21 фрейм помещён в JPG / Ch / VK / cr',
    )
    expect(plurals.placedFrames(22, 'JPG / Ch / VK / cr')).toBe(
      '22 фрейма помещено в JPG / Ch / VK / cr',
    )
  })
})

it('uses English plural rules independently from Russian', () => {
  const english = getI18n('en').plurals
  expect([0, 1, 21].map(english.files)).toEqual(['0 files', '1 file', '21 files'])
  expect(english.placedFrames(21, 'JPG / Ch / VK / cr')).toBe(
    '21 frames placed in JPG / Ch / VK / cr',
  )
})
