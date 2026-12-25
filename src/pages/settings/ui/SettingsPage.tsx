import { SegmentedControl, Toggle } from '@create-figma-plugin/ui'
import { LANGUAGE_NAMES, type Language } from '../../../shared/i18n'
import { useI18n } from '../../../shared/i18n/useI18n'

/** Appearance choices exposed by plugin settings. */
export type Theme = 'figma' | 'light' | 'dark'

/** Current preferences and callbacks for changing them. */
interface SettingsPageProps {
  theme: Theme
  onThemeChange: (theme: Theme) => void
  language: Language
  onLanguageChange: (language: Language) => void
  flatSections: boolean
  onFlatSectionsChange: (flatSections: boolean) => void
  disabled: boolean
}

/**
 * Render the plugin appearance, language, and section layout controls.
 * @param root0
 * @param root0.theme
 * @param root0.onThemeChange
 * @param root0.language
 * @param root0.onLanguageChange
 * @param root0.flatSections
 * @param root0.onFlatSectionsChange
 * @param root0.disabled
 */
export function SettingsPage({
  theme,
  onThemeChange,
  language,
  onLanguageChange,
  flatSections,
  onFlatSectionsChange,
  disabled,
}: SettingsPageProps) {
  const { strings } = useI18n()
  const labels = strings.settings

  return (
    <div class="settings-page">
      <section class="settings-group" aria-labelledby="settings-appearance-title">
        <h2 id="settings-appearance-title">{labels.appearance}</h2>
        <div class="settings-card">
          <div class="seg-full" role="group" aria-labelledby="settings-theme-label">
            <div id="settings-theme-label">{labels.theme}</div>
            <SegmentedControl
              {...{ name: 'theme' }}
              value={theme}
              options={[
                { value: 'figma', children: labels.figma },
                { value: 'light', children: labels.light },
                { value: 'dark', children: labels.dark },
              ]}
              onValueChange={(value) => {
                if (value === 'figma' || value === 'light' || value === 'dark') onThemeChange(value)
              }}
            />
          </div>
          <div class="seg-full" role="group" aria-labelledby="settings-language-label">
            <div id="settings-language-label">{labels.language}</div>
            <SegmentedControl
              {...{ name: 'language' }}
              value={language}
              options={[
                { value: 'ru', children: <span lang="ru">{LANGUAGE_NAMES.ru}</span> },
                { value: 'en', children: <span lang="en">{LANGUAGE_NAMES.en}</span> },
              ]}
              onValueChange={(value) => {
                if (value === 'ru' || value === 'en') onLanguageChange(value)
              }}
            />
          </div>
        </div>
      </section>
      <section class="settings-group" aria-labelledby="settings-sections-title">
        <h2 id="settings-sections-title">{labels.sections}</h2>
        <div class="settings-section-toggle">
          <Toggle
            role="switch"
            aria-label={labels.flatSections}
            aria-describedby="settings-flat-hint"
            value={flatSections}
            onValueChange={onFlatSectionsChange}
            disabled={disabled}
          >
            <span class="settings-switch-title">{labels.flatSections}</span>
            <span class="settings-hint" id="settings-flat-hint">
              {labels.flatSectionsHint}
              <code>{strings.guide.flatExample}</code>
            </span>
          </Toggle>
        </div>
      </section>
    </div>
  )
}
