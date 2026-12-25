import { MIXED_BOOLEAN } from '@create-figma-plugin/utilities'
import type { GifDelayOverrides } from '../../../shared/ui/GifDelayField'
import { useI18n } from '../../../shared/i18n/useI18n'
import {
  channelLimitKey,
  exportTargetKey,
  type ExportTarget,
} from '../../../entities/frame/model/types'
import { FormatRow } from './components/FormatRow'
import { PlatformRow } from './components/PlatformRow'
import './platform-limits.css'

/**
 * Returns the aggregate checkbox state for a branch.
 * @param keys
 * @param excluded
 */
function branchSelection(keys: string[], excluded: ReadonlySet<string>) {
  const count = keys.filter((key) => !excluded.has(key)).length
  return count > 0 && (count === keys.length || MIXED_BOOLEAN)
}

/**
 * Section displaying per-format, per-channel and per-platform size limits on the main export screen.
 * Renders a `FormatRow` for each format followed by channels and their platforms.
 * The format checkbox reflects the selection of its platform rows.
 * @param root0 Component properties.
 * @param root0.formatChannels Formats with their channels and platforms.
 * @param root0.platformSizes Size limits keyed by format, channel or platform.
 * @param root0.gifDelay Frame delay in seconds.
 * @param root0.gifDelays Delay overrides for GIF channels and platforms.
 * @param root0.onGifDelayChange Updates the frame delay.
 * @param root0.isExporting Whether to disable selection during export.
 * @param root0.onChange Updates a size limit.
 * @param root0.excludedTargets Platform keys unchecked for export.
 * @param root0.onSelectionChange Applies a selection to one or more platform keys.
 * @returns Grouped platform limit controls.
 */
export function PlatformLimitsSection({
  formatChannels,
  platformSizes,
  gifDelay,
  gifDelays,
  onGifDelayChange,
  isExporting,
  onChange,
  excludedTargets,
  onSelectionChange,
}: {
  formatChannels: {
    format: ExportTarget['format']
    channels: { name: string; platforms: string[] }[]
  }[]
  platformSizes: Record<string, string>
  gifDelay: string
  gifDelays: GifDelayOverrides
  onGifDelayChange: (value: string) => void
  isExporting: boolean
  onChange: (key: string, value: string) => void
  excludedTargets: ReadonlySet<string>
  onSelectionChange: (keys: string[], selected: boolean) => void
}) {
  const { strings } = useI18n()
  return (
    <section
      aria-label={strings.limits.platformLimits}
      style={{ marginBlockStart: 'var(--space-8)', padding: 8 }}
    >
      {formatChannels.map(({ format, channels }) => {
        const label = format.toUpperCase()
        const branches = channels.map(({ name, platforms }) => ({
          name,
          key: channelLimitKey(format, name),
          platforms: platforms.map((platformName) => ({
            name: platformName,
            key: exportTargetKey({ format, channelName: name, platformName }),
          })),
        }))
        const formatKeys = branches.flatMap(({ platforms }) => platforms.map(({ key }) => key))
        return (
          <div class="platform-limit-group" key={format}>
            <FormatRow
              format={format}
              value={platformSizes[format] ?? ''}
              onChange={(value) => onChange(format, value)}
              selectionDisabled={isExporting}
              selected={branchSelection(formatKeys, excludedTargets)}
              gifDelay={
                format === 'gif' ? { value: gifDelay, onChange: onGifDelayChange } : undefined
              }
              onSelectionChange={(checked) => onSelectionChange(formatKeys, checked)}
            />
            <ul class="platform-limit-branches" aria-label={label}>
              {branches.map(({ name, key, platforms }) => {
                const channelLabel = `${label} / ${name}`
                const keys = platforms.map((platform) => platform.key)
                return (
                  <li class="platform-limit-channel" key={key}>
                    <PlatformRow
                      name={name}
                      label={channelLabel}
                      value={platformSizes[key] ?? ''}
                      gifDelay={
                        format === 'gif'
                          ? {
                              value: gifDelays.values[key] ?? '',
                              onChange: (value) => gifDelays.onChange(key, value),
                            }
                          : undefined
                      }
                      onChange={(value) => onChange(key, value)}
                      selectionDisabled={isExporting}
                      selected={branchSelection(keys, excludedTargets)}
                      onSelectionChange={(checked) => onSelectionChange(keys, checked)}
                    />
                    <ul class="platform-limit-branches" aria-label={channelLabel}>
                      {platforms.map(({ name, key }) => (
                        <li key={key}>
                          <PlatformRow
                            name={name}
                            label={`${channelLabel} / ${name}`}
                            value={platformSizes[key] ?? ''}
                            gifDelay={
                              format === 'gif'
                                ? {
                                    value: gifDelays.values[key] ?? '',
                                    onChange: (value) => gifDelays.onChange(key, value),
                                  }
                                : undefined
                            }
                            onChange={(value) => onChange(key, value)}
                            selectionDisabled={isExporting}
                            selected={!excludedTargets.has(key)}
                            onSelectionChange={(checked) => onSelectionChange([key], checked)}
                          />
                        </li>
                      ))}
                    </ul>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </section>
  )
}
