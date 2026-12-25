import './organize.css'
import { useState, useEffect } from 'preact/hooks'
import { emit, on } from '@create-figma-plugin/utilities'
import { Button, SegmentedControl } from '@create-figma-plugin/ui'
import { FORMATS } from '../../../shared/config'
import { parseFlatSectionPath } from '../../../entities/frame/api'
import { SectionPreview } from '../../../features/place-sections/ui/components/SectionPreview'
import { track } from '../../../shared/analytics/index'
import { useI18n } from '../../../shared/i18n/useI18n'
import type { Language } from '../../../shared/i18n'
import { SelectionIndicator } from '../../../features/place-sections/ui/components/SelectionIndicator'
import { PlaceResultMessage } from '../../../features/place-sections/ui/components/PlaceResultMessage'
import { PathField } from '../../../features/place-sections/ui/components/PathField'
import { PathInput } from '../../../features/place-sections/ui/components/PathInput'
import { SectionTreePanel } from '../../../widgets/section-tree/ui/SectionTreePanel'
import type { SectionFormat } from '../../../entities/frame/model/types'

/**
 * Place tab root component. Lets the user assign selected Figma frames to a section hierarchy.
 * Accepts separate fields, a slash-separated path or an existing section.
 * Emits `get-sections` on mount and listens for `sections-data`, `selection-change`, and `place-result`.
 * @param props - Place tab inputs.
 * @param props.flatSections - Whether path input requires exactly four segments.
 * @param props.isExporting - Whether conversion must wait for export to finish.
 * @param props.language - Language for placement results.
 * @returns Place tab content.
 */
export function OrganizePage({
  flatSections,
  isExporting,
  language,
}: {
  flatSections: boolean
  isExporting: boolean
  language: Language
}) {
  const { strings, plurals } = useI18n()
  const [canConvert, setCanConvert] = useState(false)
  const [sections, setSections] = useState<SectionFormat[]>([])
  const [selectedCount, setSelectedCount] = useState(0)
  const [inputMode, setInputMode] = useState<'fields' | 'path' | 'sections'>('fields')

  // Fields mode state
  const [format, setFormat] = useState('')
  const [channel, setChannel] = useState('')
  const [platform, setPlatform] = useState('')
  const [creative, setCreative] = useState('')

  // Path mode state
  const [pathInput, setPathInput] = useState('')

  const [result, setResult] = useState<{ success: boolean; message: string } | null>(null)

  useEffect(
    () => setResult(null),
    [language, flatSections, inputMode, format, channel, platform, creative, pathInput],
  )

  useEffect(() => {
    const offs = [
      on(
        'sections-data',
        ({ sections, canConvert }: { sections: SectionFormat[]; canConvert?: boolean }) => {
          setSections(sections)
          setCanConvert(canConvert ?? false)
        },
      ),
      on('selection-change', ({ count }: { count: number }) => setSelectedCount(count)),
      on('place-result', ({ success, message }: { success: boolean; message: string }) =>
        setResult({ success, message }),
      ),
    ]
    emit('get-sections')
    return () => offs.forEach((off) => off())
  }, [])

  // Derived autocomplete options — each field shows all unique values across all sections
  const channelOptions = [...new Set(sections.flatMap((s) => s.channels.map((c) => c.name)))]
  const platformOptions = [
    ...new Set(sections.flatMap((s) => s.channels.flatMap((c) => c.platforms.map((p) => p.name)))),
  ]
  const creativeOptions = [
    ...new Set(
      sections.flatMap((s) => s.channels.flatMap((c) => c.platforms.flatMap((p) => p.creatives))),
    ),
  ]

  const parts =
    inputMode === 'fields' ? [format, channel, platform, creative] : pathInput.split('/')
  const [fmt = '', ch = '', pl = '', cr = ''] = parts.map((part) => part.trim())
  const path = [fmt.toUpperCase(), ch, pl, cr]
  const complete = path.every(Boolean)
  const invalid =
    flatSections && (parts.length > 4 || (complete && !parseFlatSectionPath(path.join('/'))))
  const canPlace = complete && !invalid && selectedCount > 0

  /**
   * Clears the previous result, tracks the analytics event, and emits `place-frames` to the code thread.
   * @param fmt - Format section.
   * @param ch - Channel section.
   * @param pl - Platform section.
   * @param cr - Creative section.
   */
  function doPlace(fmt: string, ch: string, pl: string, cr: string) {
    setResult(null)
    track('frames_placed', {
      format: fmt,
      channel: ch,
      platform: pl,
      creative: cr,
      frame_count: selectedCount,
      input_mode: inputMode,
    })
    emit('place-frames', {
      formatName: fmt,
      channelName: ch,
      platformName: pl,
      creativeName: cr,
      ...(language === 'en' ? { language } : {}),
    })
  }

  return (
    <div class="organize-page">
      <div class="organize-header">
        <SelectionIndicator count={selectedCount} />
        {canConvert && (
          <Button
            secondary
            fullWidth
            disabled={isExporting}
            onClick={() => emit('convert-sections', { language })}
          >
            {flatSections ? strings.organize.convertToFlat : strings.organize.convertToNested}
          </Button>
        )}
        <div class="seg-full">
          <SegmentedControl
            value={inputMode}
            options={[
              { value: 'fields', children: strings.organize.byFields },
              { value: 'path', children: strings.organize.byPath },
              { value: 'sections', children: strings.organize.sections },
            ]}
            onValueChange={(value) => {
              // SegmentedControl reports a string even when all options use known modes.
              if (value === 'fields' || value === 'path' || value === 'sections')
                setInputMode(value)
            }}
          />
        </div>
      </div>

      {/* Sections mode: full-width panel fills remaining space */}
      {inputMode === 'sections' && (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <SectionTreePanel
            sections={sections}
            onPlace={doPlace}
            selectedCount={selectedCount}
            inline
          />
        </div>
      )}

      {/* Fields / path mode: scrollable content */}
      {inputMode !== 'sections' && (
        <div class="organize-body">
          {inputMode === 'fields' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div class="organize-format" role="radiogroup" aria-label={strings.fields.format}>
                <span>{strings.fields.format}</span>
                <div class="seg-full">
                  <SegmentedControl
                    value={format}
                    onValueChange={setFormat}
                    options={FORMATS.map((value) => ({ value: value.toUpperCase() }))}
                  />
                </div>
              </div>
              <PathField
                label={strings.fields.channel}
                value={channel}
                onChange={setChannel}
                options={channelOptions}
                placeholder={strings.fields.channelHint}
              />
              <PathField
                label={strings.fields.platform}
                value={platform}
                onChange={setPlatform}
                options={platformOptions}
                placeholder={strings.fields.platformHint}
              />
              <PathField
                label={strings.fields.creative}
                value={creative}
                onChange={setCreative}
                options={creativeOptions}
                placeholder={strings.fields.creativeHint}
              />
            </div>
          )}

          {inputMode === 'path' && (
            <PathInput value={pathInput} onChange={setPathInput} sections={sections} />
          )}

          {result ? (
            <PlaceResultMessage result={result} />
          ) : (
            <SectionPreview path={path} flat={flatSections} invalid={invalid} />
          )}
        </div>
      )}

      {inputMode !== 'sections' && (
        <div class="organize-action">
          <Button fullWidth disabled={!canPlace} onClick={() => doPlace(fmt, ch, pl, cr)}>
            {selectedCount ? plurals.placeFrames(selectedCount) : strings.organize.place}
          </Button>
        </div>
      )}
    </div>
  )
}
