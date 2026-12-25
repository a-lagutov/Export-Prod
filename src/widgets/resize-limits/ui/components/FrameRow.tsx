import { GifDelayField } from '../../../../shared/ui/GifDelayField'
import { useState, useRef } from 'preact/hooks'
import { NumInput } from '../../../../shared/ui/NumInput'
import { useI18n } from '../../../../shared/i18n/useI18n'
import type { TreeNode } from '../../../../entities/frame/model/types'
import { getGifFrameCount } from '../../../../entities/frame/model/tree'

/**
 * A single frame row in the tree view of the `Resizes` screen.
 * Shows the frame name (without extension) and a numeric size-limit input.
 * Clicking anywhere on the row focuses the input; hover highlight uses state (not CSS class)
 * because inline `background` would override CSS `:hover`.
 * @param root0
 * @param root0.node
 * @param root0.formatTag
 * @param root0.frameSizes
 * @param root0.gifDelay Optional GIF delay input.
 * @param root0.gifDelay.value
 * @param root0.gifDelay.onChange
 * @param root0.onFrameSizeChange
 */
export function FrameRow({
  node,
  formatTag,
  frameSizes,
  gifDelay,
  onFrameSizeChange,
}: {
  node: TreeNode
  formatTag: string
  frameSizes: Record<string, string>
  gifDelay?: { value: string; onChange: (value: string) => void }
  onFrameSizeChange: (key: string, value: string) => void
}) {
  const { strings, plurals } = useI18n()
  const key = `${node.name}_${formatTag}`
  const nameNoExt = node.name.replace(/\.[^.]+$/, '')
  const gifFrameCount = formatTag === 'gif' ? getGifFrameCount(node) : undefined
  const containerRef = useRef<HTMLDivElement>(null)
  const [hovered, setHovered] = useState(false)

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '3px 0 3px 8px',
        borderRadius: 4,
        cursor: 'default',
        background: hovered ? 'var(--figma-color-bg-hover)' : 'transparent',
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={(event) => {
        if (!(event.target instanceof HTMLInputElement))
          containerRef.current?.querySelector('input')?.focus()
      }}
    >
      <span style={{ flex: 1, fontSize: 11, color: 'var(--figma-color-text)' }}>
        {nameNoExt}
        {gifFrameCount !== undefined && (
          <span style={{ fontSize: 10, color: 'var(--figma-color-text-tertiary)', marginLeft: 4 }}>
            ({plurals.gifFrames(gifFrameCount)})
          </span>
        )}
      </span>
      {gifDelay && <GifDelayField {...gifDelay} />}
      <div style={{ flexShrink: 0, width: 72 }}>
        <NumInput
          value={frameSizes[key] ?? ''}
          onChange={(v) => onFrameSizeChange(key, v)}
          suffix={strings.limits.kilobytes}
          label={strings.limits.sizeLimit}
          containerRef={containerRef}
        />
      </div>
    </div>
  )
}
