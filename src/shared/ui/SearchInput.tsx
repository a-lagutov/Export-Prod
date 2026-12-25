import { SearchTextbox } from '@create-figma-plugin/ui'
import { useI18n } from '../i18n/useI18n'

/**
 * Shared search input wrapper around Figma UI `SearchTextbox`.
 * Clears on Escape key by default and uses a shared placeholder.
 * @param root0
 * @param root0.value
 * @param root0.onValueInput
 */
export function SearchInput({
  value,
  onValueInput,
}: {
  value: string
  onValueInput: (v: string) => void
}) {
  const { strings } = useI18n()
  return (
    <SearchTextbox
      clearOnEscapeKeyDown
      placeholder={strings.fields.search}
      value={value}
      onValueInput={onValueInput}
    />
  )
}
