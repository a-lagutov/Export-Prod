import { GifDelayField, type GifDelayOverrides } from '../../../../shared/ui/GifDelayField'
import { useRef } from 'preact/hooks'
import { NumInput } from '../../../../shared/ui/NumInput'
import { FlatTableRow } from '../../../../shared/ui/FlatTableRow'
import { useI18n } from '../../../../shared/i18n/useI18n'
import type { FlatRow } from '../../../../entities/frame/model/tree'

/**
 * A single row in the resize-limits table view.
 * Uses the shared `FlatTableRow` layout; last cell is a numeric weight-limit input.
 * Clicking the row focuses the input.
 * @param root0
 * @param root0.hasGif Whether the table includes GIF rows.
 * @param root0.gifDelays GIF delay overrides.
 * @param root0.row
 * @param root0.frameSizes
 * @param root0.onFrameSizeChange
 */
export function TableRow({
  row,
  hasGif,
  gifDelays,
  frameSizes,
  onFrameSizeChange,
}: {
  row: FlatRow
  hasGif: boolean
  gifDelays: GifDelayOverrides
  frameSizes: Record<string, string>
  onFrameSizeChange: (key: string, value: string) => void
}) {
  const { strings, plurals } = useI18n()
  const containerRef = useRef<HTMLDivElement>(null)
  return (
    <FlatTableRow
      format={row.formatTag}
      channel={row.channel}
      platform={row.platform}
      creative={row.creative}
      onClick={() => containerRef.current?.querySelector('input')?.focus()}
      extraCell={
        <span
          style={{ width: 72, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 1 }}
        >
          <span style={{ fontSize: 11, color: 'var(--figma-color-text-secondary)' }}>
            {row.frameName}
          </span>
          {row.gifFrameCount !== undefined && (
            <span style={{ fontSize: 10, color: 'var(--figma-color-text-tertiary)' }}>
              ({plurals.gifFrames(row.gifFrameCount)})
            </span>
          )}
        </span>
      }
      lastCell={
        <div
          style={{
            flexShrink: 0,
            width: hasGif ? 132 : 72,
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 6,
          }}
          onClick={(event) => event.stopPropagation()}
        >
          {row.formatTag === 'gif' && (
            <GifDelayField
              value={gifDelays.values[row.path] ?? ''}
              onChange={(value) => gifDelays.onChange(row.path, value)}
            />
          )}
          <div style={{ width: 72 }}>
            <NumInput
              value={frameSizes[row.key] ?? ''}
              onChange={(v) => onFrameSizeChange(row.key, v)}
              suffix={strings.limits.kilobytes}
              label={strings.limits.sizeLimit}
              containerRef={containerRef}
            />
          </div>
        </div>
      }
    />
  )
}
