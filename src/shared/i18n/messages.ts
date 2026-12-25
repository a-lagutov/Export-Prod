import { strings as english } from './en'
import { strings as russian } from './ru'
import { declension } from '../lib/declension'
import type { Language } from './index'

const PLURAL_RULES =
  typeof Intl === 'object' && typeof Intl.PluralRules === 'function'
    ? { en: new Intl.PluralRules('en'), ru: new Intl.PluralRules('ru') }
    : undefined

/**
 * Formats a count and selects its CLDR plural form.
 * @param count
 * @param language
 * @param forms
 */
function countLabel(
  count: number,
  language: Language,
  forms: Partial<Record<Intl.LDMLPluralRule, string>> & { other: string },
): string {
  // The Figma code thread may run without Intl. Counts in the plugin are integers.
  const form =
    PLURAL_RULES?.[language].select(count) ??
    (language === 'ru'
      ? declension(count, 'one', 'few', 'other')
      : Math.abs(count) === 1
        ? 'one'
        : 'other')
  return `${count} ${forms[form] ?? forms.other}`
}

/**
 * Formats the number of files in English.
 * @param count
 */
function englishFiles(count: number): string {
  return countLabel(count, 'en', { one: 'file', other: 'files' })
}

/**
 * Formats the number of files in Russian.
 * @param count
 */
function russianFiles(count: number): string {
  return countLabel(count, 'ru', { one: 'файл', few: 'файла', other: 'файлов' })
}

/**
 * Formats the number of frames in English.
 * @param count
 */
function englishFrames(count: number): string {
  return countLabel(count, 'en', { one: 'frame', other: 'frames' })
}

/**
 * Formats the number of frames in Russian.
 * @param count
 */
function russianFrames(count: number): string {
  return countLabel(count, 'ru', { one: 'фрейм', few: 'фрейма', other: 'фреймов' })
}

/** Values used to render the localized export status. */
interface ExportProgress {
  index: number
  total: number
  path: string
}

export const messages = {
  en: {
    /**
     * Reports progress while converting a raster frame.
     * @param root0
     * @param root0.index
     * @param root0.total
     * @param root0.path
     */
    processing: ({ index, total, path }: ExportProgress) =>
      `Processing ${index + 1}/${total}: ${path}`,
    /**
     * Reports progress while assembling a GIF.
     * @param root0
     * @param root0.index
     * @param root0.total
     * @param root0.path
     */
    assemblingGif: ({ index, total, path }: ExportProgress) =>
      `Assembling GIF ${index + 1}/${total}: ${path}`,
  },
  ru: {
    /**
     * Reports progress while converting a raster frame.
     * @param root0
     * @param root0.index
     * @param root0.total
     * @param root0.path
     */
    processing: ({ index, total, path }: ExportProgress) =>
      `Обработка ${index + 1}/${total}: ${path}`,
    /**
     * Reports progress while assembling a GIF.
     * @param root0
     * @param root0.index
     * @param root0.total
     * @param root0.path
     */
    assemblingGif: ({ index, total, path }: ExportProgress) =>
      `Сборка GIF ${index + 1}/${total}: ${path}`,
  },
}

export const plurals = {
  en: {
    files: englishFiles,
    gifFrames: englishFrames,
    /**
     * Labels the main export button with its file count.
     * @param count
     */
    exportFiles: (count: number) => `${english.tabs.export} · ${englishFiles(count)}`,
    /**
     * Reports the current canvas selection.
     * @param count
     */
    selectedFrames: (count: number) => `${englishFrames(count)} selected`,
    /**
     * Labels the placement action with its frame count.
     * @param count
     */
    placeFrames: (count: number) => `Place ${englishFrames(count)} in sections`,
    /**
     * Reports the count and destination of placed frames.
     * @param count
     * @param path
     */
    placedFrames: (count: number, path: string) => `${englishFrames(count)} placed in ${path}`,
  },
  ru: {
    files: russianFiles,
    /**
     * Formats a GIF's frame count.
     * @param count
     */
    gifFrames: (count: number) =>
      countLabel(count, 'ru', { one: 'кадр', few: 'кадра', other: 'кадров' }),
    /**
     * Labels the main export button with its file count.
     * @param count
     */
    exportFiles: (count: number) => `${russian.tabs.export} · ${russianFiles(count)}`,
    /**
     * Reports the current canvas selection.
     * @param count
     */
    selectedFrames: (count: number) => `Выбрано: ${russianFrames(count)}`,
    /**
     * Labels the placement action with its frame count.
     * @param count
     */
    placeFrames: (count: number) => `Поместить ${russianFrames(count)} в секции`,
    /**
     * Reports the count and destination of placed frames.
     * @param count
     * @param path
     */
    placedFrames: (count: number, path: string) =>
      `${countLabel(count, 'ru', { one: 'фрейм помещён', few: 'фрейма помещено', other: 'фреймов помещено' })} в ${path}`,
  },
}
