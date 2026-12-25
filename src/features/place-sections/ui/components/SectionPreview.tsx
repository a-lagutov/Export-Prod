import { IconSection16 } from '@create-figma-plugin/ui'
import { useI18n } from '../../../../shared/i18n/useI18n'

/** Previews the physical sections along the selected branch, including missing parents.
 * @param props - Current destination and layout.
 * @param props.path - Four trimmed destination segments, starting with the uppercase format.
 * @param props.flat - Whether one section represents the entire path.
 * @param props.invalid - Whether the path fails flat layout validation.
 * @returns Destination preview or a hint until the path can be shown.
 */
export function SectionPreview({
  path,
  flat,
  invalid,
}: {
  path: string[]
  flat: boolean
  invalid: boolean
}) {
  const {
    strings: { organize },
  } = useI18n()
  const firstGap = path.indexOf('')
  const prefix = firstGap < 0 ? path : path.slice(0, firstGap)
  const rows = flat ? (firstGap < 0 && !invalid ? [path.join(' / ')] : []) : prefix

  return (
    <div class="section-preview">
      <strong>{flat ? organize.flatPreview : organize.preview}</strong>
      {rows.length === 0 ? (
        <span>{invalid ? organize.invalidFlatPath : organize.fillFields}</span>
      ) : (
        <ol>
          {rows.map((name, depth) => (
            <li key={depth} style={{ marginLeft: depth * 16 }}>
              <IconSection16 aria-hidden="true" />
              <span data-tooltip={name}>{name}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
