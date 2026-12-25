import { IconSettingsSmall24 } from '@create-figma-plugin/ui'
import { useI18n } from '../i18n/useI18n'

/** Identifier for a top-level plugin tab. */
export type TabId = 'export' | 'organize' | 'settings'

/**
 * Top navigation bar for the plugin screens.
 * @param root0
 * @param root0.active
 * @param root0.onChange
 */
export function TabBar({ active, onChange }: { active: TabId; onChange: (tab: TabId) => void }) {
  const { strings } = useI18n()
  return (
    <div
      style={{
        display: 'flex',
        borderBottom: '1px solid var(--figma-color-border)',
        background: 'var(--figma-color-bg)',
        flexShrink: 0,
      }}
    >
      {(
        [
          { key: 'export', label: strings.tabs.export },
          { key: 'organize', label: strings.tabs.organize },
          { key: 'settings', label: strings.tabs.settings },
        ] as const
      ).map(({ key, label }) => (
        <button
          key={key}
          class={active === key ? 'tab-btn tab-active' : 'tab-btn'}
          aria-label={key === 'settings' ? label : undefined}
          aria-current={active === key ? 'page' : undefined}
          data-tooltip={key === 'settings' ? label : undefined}
          onClick={() => onChange(key)}
          style={{
            flex: key === 'settings' ? '0 0 42px' : 1,
            display: 'grid',
            placeItems: 'center',
            minHeight: 36,
            padding: '0 8px',
            border: 'none',
            borderLeft: key === 'settings' ? '1px solid var(--figma-color-border)' : 'none',
            borderBottom:
              active === key ? '2px solid var(--figma-color-bg-brand)' : '2px solid transparent',
            background: 'transparent',
            color: active === key ? 'var(--figma-color-text)' : 'var(--figma-color-text-secondary)',
            fontSize: 12,
            fontWeight: active === key ? 600 : 400,
            cursor: 'pointer',
          }}
        >
          {key === 'settings' ? <IconSettingsSmall24 aria-hidden="true" /> : label}
        </button>
      ))}
    </div>
  )
}
