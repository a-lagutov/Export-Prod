import { Checkbox } from '@create-figma-plugin/ui'
import { MIXED_BOOLEAN } from '@create-figma-plugin/utilities'
import { NumInput } from '../../../../shared/ui/NumInput'
import { useI18n } from '../../../../shared/i18n/useI18n'

import { GifDelayField } from '../../../../shared/ui/GifDelayField'

/**
 * Selection and size limit for a channel or platform.
 * @param root0 Component properties.
 * @param root0.name Platform name.
 * @param root0.label Full accessible name of the channel or platform.
 * @param root0.value Platform size limit.
 * @param root0.onChange Updates the platform size limit.
 * @param root0.selectionDisabled Whether platform selection is disabled.
 * @param root0.gifDelay Optional delay override for a GIF branch.
 * @param root0.gifDelay.value
 * @param root0.gifDelay.onChange
 * @param root0.selected Whether the platform is selected for export.
 * @param root0.onSelectionChange Updates selection for the platform.
 * @returns Platform checkbox and limit input.
 */
export function PlatformRow({
  name,
  label,
  value,
  onChange,
  selectionDisabled,
  selected,
  gifDelay,
  onSelectionChange,
}: {
  name: string
  label: string
  value: string
  onChange: (value: string) => void
  selectionDisabled: boolean
  gifDelay?: { value: string; onChange: (value: string) => void }
  selected: boolean | typeof MIXED_BOOLEAN
  onSelectionChange: (selected: boolean) => void
}) {
  const { strings } = useI18n()
  return (
    <div
      class="limit-row platform-limit-row"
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
        aria-label={label}
        value={selected}
        disabled={selectionDisabled}
        onValueChange={onSelectionChange}
      >
        <span class="platform-limit-name">{name}</span>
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
