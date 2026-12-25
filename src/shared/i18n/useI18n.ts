import { createContext } from 'preact'
import { useContext } from 'preact/hooks'
import { getI18n } from './index'

export const I18N_CONTEXT = createContext(getI18n('ru'))

/** Returns the active interface text catalog. */
export function useI18n() {
  return useContext(I18N_CONTEXT)
}
