import { Button, IconFrame16 } from '@create-figma-plugin/ui'
import { emit } from '@create-figma-plugin/utilities'
import { useI18n } from '../../../../shared/i18n/useI18n'

/** Shows the canvas selection independently of the placement mode.
 * @param props - Selection state.
 * @param props.count - Number of selected frames on the canvas.
 * @returns Selection status and the page alignment action.
 */
export function SelectionIndicator({ count }: { count: number }) {
  const { strings, plurals } = useI18n()
  return (
    <div class="organize-selection">
      <div role="status">
        <IconFrame16 aria-hidden="true" />
        <span>{count ? plurals.selectedFrames(count) : strings.organize.selectFrames}</span>
      </div>
      <Button
        secondary
        data-tooltip={strings.organize.alignHint}
        onClick={() => emit('align-sections')}
      >
        {strings.organize.alignSections}
      </Button>
    </div>
  )
}
