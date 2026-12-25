import { Checkbox } from '@create-figma-plugin/ui'
import { MIXED_BOOLEAN } from '@create-figma-plugin/utilities'
import { TagBadge } from '../../../../shared/ui/TagBadge'
import { NumInput } from '../../../../shared/ui/NumInput'
import { useI18n } from '../../../../shared/i18n/useI18n'
import { GifDelayField } from '../../../../shared/ui/GifDelayField'

/**
 * Format selection and the default size limit for its platforms.
 * @param root0 Component properties.
 * @param root0.format Format name.
 * @param root0.value Default size limit.
 * @param root0.onChange Updates the default size limit.
 * @param root0.selectionDisabled Whether format selection is disabled.
 * @param root0.selected Whether all, none, or some platforms are selected.
 * @param root0.gifDelay Optional GIF frame delay control.
 * @param root0.gifDelay.value
 * @param root0.gifDelay.onChange
 * @param root0.onSelectionChange Selects or deselects every platform in the format.
 * @returns Format checkbox and limit input.
 */
export function FormatRow({
  format,
  value,
  onChange,
  selectionDisabled,
  selected,
  gifDelay,
  onSelectionChange,
}: {
  format: string
  value: string
  onChange: (value: string) => void
  selectionDisabled: boolean
  selected: boolean | typeof MIXED_BOOLEAN
  gifDelay?: { value: string; onChange: (value: string) => void }
  onSelectionChange: (selected: boolean) => void
}) {
  const { strings } = useI18n()
  return (
    <div
      class="limit-row"
      onClick={(event) => {
        if (!selectionDisabled && event.target === event.currentTarget) {
          onSelectionChange(selected !== true)
        }
      }}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        padding: '2px 4px',
        cursor: selectionDisabled ? undefined : 'pointer',
      }}
    >
      <Checkbox
        aria-label={format.toUpperCase()}
        value={selected}
        disabled={selectionDisabled}
        onValueChange={onSelectionChange}
      >
        <TagBadge format={format} />
      </Checkbox>
      <div class="format-limit-fields">
        {gifDelay && <GifDelayField {...gifDelay} />}
        <NumInput
          value={value}
          onChange={onChange}
          suffix={strings.limits.kilobytes}
          label={strings.limits.sizeLimit}
        />
      </div>
    </div>
  )
}
