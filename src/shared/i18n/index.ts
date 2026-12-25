import { strings as english } from './en'
import { strings as russian } from './ru'
import { messages, plurals } from './messages'

/** Locale identifier supported by the plugin UI. */
export type Language = 'ru' | 'en'
export const LANGUAGE_NAMES = { ru: 'Русский', en: 'English' } as const

const CATALOGS = {
  ru: { strings: russian, messages: messages.ru, plurals: plurals.ru },
  en: { strings: english, messages: messages.en, plurals: plurals.en },
}

/**
 * Returns static strings, parameterized messages and plural forms for one locale.
 * @param language
 */
export function getI18n(language: Language) {
  return { ...CATALOGS[language], language }
}
