import { NumInput } from './NumInput'
import { useI18n } from '../i18n/useI18n'

/**
 * Inline control for configuring the GIF frame delay in seconds.
 * @param root0
 * @param root0.value
 * @param root0.onChange
 */
export function GifDelayField({
  value,
  onChange,
}: {
  value: string
  onChange: (v: string) => void
}) {
  const { strings } = useI18n()
  return (
    <div class="gif-delay-field" style={{ width: 54, flexShrink: 0 }}>
      <NumInput
        value={value}
        onChange={onChange}
        suffix={strings.limits.seconds}
        label={strings.limits.gifDelay}
      />
    </div>
  )
}

/** Custom GIF delays keyed by export item. */
export type GifDelayOverrides = {
  values: Record<string, string>
  onChange: (key: string, value: string) => void
}
