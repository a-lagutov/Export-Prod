import { FlatTableHeader } from '../../../../shared/ui/FlatTableHeader'
import { useI18n } from '../../../../shared/i18n/useI18n'

/**
 * Sticky column header for the resize-limits table view. Extra column: frame size. Last column: weight limit.
 * @param root0
 * @param root0.hasGif
 */
export function TableHeader({ hasGif }: { hasGif: boolean }) {
  const { strings } = useI18n()
  return (
    <FlatTableHeader
      extraCell={
        <span
          style={{
            width: 72,
            fontSize: 10,
            color: 'var(--figma-color-text-tertiary)',
            flexShrink: 0,
          }}
        >
          {strings.limits.size}
        </span>
      }
      lastCell={
        <span
          style={{
            width: hasGif ? 132 : 72,
            fontSize: 10,
            color: 'var(--figma-color-text-tertiary)',
            flexShrink: 0,
            textAlign: 'right',
          }}
        >
          {strings.limits.limit}
        </span>
      }
    />
  )
}
