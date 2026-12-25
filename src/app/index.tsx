// Preact 11 keeps automatic CSS px and React-style event normalization in compat.
import 'preact/compat'
import '@create-figma-plugin/ui/css/theme.css'
import { useState, useEffect } from 'preact/hooks'
import { render } from '@create-figma-plugin/ui'
import { emit, on } from '@create-figma-plugin/utilities'
import { ExportPage } from '../pages/export/ui/ExportPage'
import { OrganizePage } from '../pages/organize/ui/OrganizePage'
import { SettingsPage, type Theme } from '../pages/settings/ui/SettingsPage'
import { useExport } from '../features/export-frames/model/useExport'
import { getI18n, type Language } from '../shared/i18n'
import { I18N_CONTEXT } from '../shared/i18n/useI18n'
import { TabBar, type TabId } from '../shared/ui/TabBar'
import { ResizeHandle } from '../shared/ui/ResizeHandle'
import { HoverTooltip } from '../shared/ui/HoverTooltip'

/**
 * Root UI component. Shares interface preferences across the plugin tabs.
 * Keeps the export and organize panels mounted to preserve their work on tab switch.
 * Emits `get-sections` when switching to the organize tab so it gets fresh section data.
 */
function Root() {
  const [activeTab, setActiveTab] = useState<TabId>('export')
  const [flatSections, setFlatSections] = useState(false)
  const [theme, setTheme] = useState<Theme>('figma')
  const [language, setLanguage] = useState<Language>('ru')
  const exportState = useExport(language)

  /** Applies the layout across both tabs and rescans the current page.
   * @param enabled - Whether the flat layout is active.
   */
  function changeSectionLayout(enabled: boolean): void {
    setFlatSections(enabled)
    emit('set-flat-sections', { enabled })
  }

  useEffect(() => {
    if (activeTab === 'organize') {
      emit('get-sections')
    }
  }, [activeTab])

  return (
    <I18N_CONTEXT.Provider value={getI18n(language)}>
      <div
        lang={language}
        class={theme === 'figma' ? undefined : `figma-${theme}`}
        style={{
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          backgroundColor: 'var(--figma-color-bg)',
          color: 'var(--figma-color-text)',
          colorScheme: theme === 'figma' ? undefined : theme,
        }}
      >
        <style>{`
        html, body, #create-figma-plugin { height: 100%; overflow: hidden; }
        .button_default:not(.button_danger, .button_loading) > button:enabled:hover:not(:active) {
          background-color: var(--figma-color-bg-brand-hover);
        }
        .button_default.button_danger:not(.button_loading) > button:enabled:hover:not(:active) {
          background-color: var(--figma-color-bg-danger-hover);
        }
        .button_secondary:not(.button_loading) > button:enabled:hover:not(:active),
        .icon_button_iconButton:enabled:hover:not(:active) {
          background-color: var(--figma-color-bg-tertiary);
        }
        .tab-btn:enabled:hover:not(:active) { background: var(--figma-color-bg-hover) !important; }
        .tab-btn:enabled:active { background: var(--figma-color-bg-selected) !important; }
        .btn-icon:not(:disabled):not(.btn-active):hover { background: var(--figma-color-bg-hover) !important; }
        .btn-icon:not(:disabled):not(.btn-active):active { filter: brightness(0.9); }
        .link-text:hover { opacity: 0.75; }
        .link-text:active { opacity: 0.5; }
        .back-row { cursor: pointer; user-select: none; }
        .back-row:hover { background: var(--figma-color-bg-hover); }
        .back-row:active { background: var(--figma-color-bg-selected); }
        .tree-header:hover { background: var(--figma-color-bg-hover); border-radius: 4px; }
        .tree-header:active { background: var(--figma-color-bg-selected); border-radius: 4px; }
        .limit-row { border-radius: 4px; }
        .limit-row:hover { background: var(--figma-color-bg-hover); }
        .limit-row:active { background: var(--figma-color-bg-selected); }
        .segmented_control_input:checked ~ .segmented_control_box { background-color: var(--figma-color-bg-brand) !important; color: var(--figma-color-text-onbrand) !important; border-color: var(--figma-color-bg-brand) !important; }
        .segmented_control_segmentedControl label { cursor: pointer; }
        .segmented_control_segmentedControl > label:hover > input[type="radio"]:enabled + div {
          background-color: var(--figma-color-bg-tertiary);
          color: var(--figma-color-text);
        }
        label:active .segmented_control_input:enabled:not(:checked) ~ .segmented_control_box {
          background-color: var(--figma-color-bg-selected);
        }
        .seg-full .segmented_control_segmentedControl { width: 100%; }
        .num-input-suffix input { padding-right: 30px !important; }
        .path-input-wrap [class*="searchIcon"] { display: none !important; }
        .path-input-wrap input { padding-left: 8px !important; }
        .path-field-input input { height: var(--space-32) !important; }
        .seg-full .segmented_control_segmentedControl label { flex: 1; }
        .seg-full .segmented_control_box { width: 100%; justify-content: center; }
        .settings-page { display: flex; flex: 1; min-height: 0; overflow-y: auto; flex-direction: column; gap: 16px; padding: 16px; }
        .settings-group { display: grid; gap: 8px; }
        .settings-group h2 { margin: 0; font-size: 13px; font-weight: 600; }
        .settings-card, .settings-section-toggle .toggle_toggle { padding: 12px; border: 1px solid var(--figma-color-border); border-radius: 8px; }
        .settings-card { display: grid; gap: 12px; }
        .settings-card .seg-full { display: grid; gap: 6px; }
        .settings-card .seg-full > div:first-child { font-weight: 600; }
        .settings-card .segmented_control_input:focus-visible ~ .segmented_control_box {
          box-shadow: inset 0 0 0 2px var(--figma-color-border-selected);
        }
        .settings-card .segmented_control_input:checked:focus-visible ~ .segmented_control_box {
          box-shadow: inset 0 0 0 2px var(--figma-color-border-onbrand-strong);
        }
        .settings-section-toggle .toggle_toggle { display: block; cursor: pointer; }
        .settings-section-toggle .toggle_toggle * { cursor: inherit; }
        .settings-section-toggle .toggle_toggle:has(.toggle_input:disabled) { cursor: not-allowed; }
        .settings-section-toggle .toggle_toggle:has(.toggle_input:enabled):hover { background-color: var(--figma-color-bg-hover); }
        .settings-section-toggle .toggle_toggle:has(.toggle_input:enabled):active { background-color: var(--figma-color-bg-pressed); }
        .settings-section-toggle .toggle_toggle:has(.toggle_input:focus-visible) { outline: 2px solid var(--figma-color-border-selected); outline-offset: 2px; }
        .settings-section-toggle .toggle_input { inset: 0; width: 100%; height: 100%; }
        .settings-section-toggle .toggle_box { position: absolute; inset-block-start: 12px; inset-inline-end: 12px; }
        .settings-section-toggle .toggle_children { display: grid; gap: 12px; min-width: 0; text-align: left; }
        .settings-switch-title { padding-inline-end: 40px; min-height: 16px; font-weight: 600; }
        .settings-hint { display: grid; gap: 4px; color: var(--figma-color-text-secondary); }
        .settings-hint code { justify-self: start; padding: 2px 6px; border-radius: 4px; background: var(--figma-color-bg-secondary); overflow-wrap: anywhere; }
        :is(.checkbox_checkbox, .toggle_toggle) { align-items: center; }
        :is(.checkbox_children, .toggle_children) { flex: 0 1 auto; padding-top: 0; text-align: center; }
        input:is([type="text"], [type="search"]) { outline: none; }
        input:is([type="text"], [type="search"]):enabled:hover:not(:focus) {
          border-color: transparent !important;
          box-shadow: none;
          background-color: var(--figma-color-bg-tertiary);
        }
        input:is([type="text"], [type="search"]):enabled:focus {
          border-color: var(--figma-color-border-selected) !important;
          box-shadow: inset 0 0 0 1px var(--figma-color-border-selected);
        }
      `}</style>
        <TabBar active={activeTab} onChange={setActiveTab} />
        <div
          style={{
            display: activeTab === 'export' ? 'flex' : 'none',
            flex: 1,
            flexDirection: 'column',
            minHeight: 0,
            overflow: 'hidden',
          }}
        >
          <ExportPage exportState={exportState} flatSections={flatSections} />
        </div>
        <div
          style={{
            display: activeTab === 'organize' ? 'block' : 'none',
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
          }}
        >
          <OrganizePage
            flatSections={flatSections}
            language={language}
            isExporting={exportState.isExporting}
          />
        </div>
        {activeTab === 'settings' && (
          <SettingsPage
            theme={theme}
            onThemeChange={setTheme}
            language={language}
            onLanguageChange={setLanguage}
            flatSections={flatSections}
            onFlatSectionsChange={changeSectionLayout}
            disabled={exportState.isExporting}
          />
        )}
        <ResizeHandle />
        <HoverTooltip />
      </div>
    </I18N_CONTEXT.Provider>
  )
}

// Register a fallback handler so invokeEventHandler doesn't throw if
// 'selection-change' arrives before OrganizePage.useEffect registers its handler.
// OrganizePage registers its own on('selection-change', ...) which will also fire.
on('selection-change', () => {})

try {
  const rootEl = document.getElementById('create-figma-plugin')
  if (rootEl) render(Root)(rootEl, {})
} catch (e) {
  console.error('[export-prod] render error:', e)
  document.body.innerHTML = `<div style="color:red;padding:16px;font-size:12px">Render error: ${e}</div>`
}
