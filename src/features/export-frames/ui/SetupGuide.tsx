import { Fragment } from 'preact'
import { useI18n } from '../../../shared/i18n/useI18n'

/**
 * Empty-state guide shown on the Export tab when no valid section hierarchy is found on the page.
 * Explains section naming for the active layout.
 * @param props - Guide options.
 * @param props.flatSections - Whether to show slash-separated naming.
 * @returns Setup guide.
 */
export function SetupGuide({ flatSections }: { flatSections: boolean }) {
  const { strings } = useI18n()
  return (
    <div
      style={{
        padding: 16,
        background: 'var(--figma-color-bg-secondary)',
        borderRadius: 8,
        fontSize: 12,
        lineHeight: '18px',
        color: 'var(--figma-color-text)',
      }}
    >
      <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>{strings.guide.title}</div>
      <div style={{ color: 'var(--figma-color-text-secondary)', marginBottom: 12 }}>
        {flatSections ? strings.guide.flatDescription : strings.guide.description}
      </div>

      {flatSections ? (
        <code>{strings.guide.flatExample}</code>
      ) : (
        <Fragment>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
            {[
              {
                level: '1',
                label: strings.fields.format,
                desc: strings.fields.formatHint,
                color: '#7B61FF',
              },
              {
                level: '2',
                label: strings.fields.channel,
                desc: strings.fields.channelHint,
                color: '#0D99FF',
              },
              {
                level: '3',
                label: strings.fields.platform,
                desc: strings.fields.platformHint,
                color: '#14AE5C',
              },
              {
                level: '4',
                label: strings.fields.creative,
                desc: strings.fields.creativeHint,
                color: '#F24822',
              },
            ].map(({ level, label, desc, color }) => (
              <div
                key={level}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 8px',
                  background: 'var(--figma-color-bg)',
                  borderRadius: 6,
                  borderLeft: `3px solid ${color}`,
                }}
              >
                <span
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: '50%',
                    background: color,
                    color: '#fff',
                    fontSize: 11,
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {level}
                </span>
                <div>
                  <div style={{ fontWeight: 600 }}>{label}</div>
                  <div style={{ fontSize: 11, color: 'var(--figma-color-text-secondary)' }}>
                    {desc}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Example tree */}
          <div
            style={{
              padding: '8px 10px',
              background: 'var(--figma-color-bg)',
              borderRadius: 6,
              fontSize: 11,
              fontFamily: 'monospace',
              lineHeight: '17px',
              color: 'var(--figma-color-text-secondary)',
            }}
          >
            <div>JPG</div>
            <div style={{ paddingLeft: 12 }}>5_Context_Media</div>
            <div style={{ paddingLeft: 24 }}>VK</div>
            <div style={{ paddingLeft: 36 }}>1234-card</div>
          </div>
        </Fragment>
      )}

      {/* Naming rules */}
      <div
        style={{
          marginTop: 12,
          padding: '8px 10px',
          background: 'var(--figma-color-bg)',
          borderRadius: 6,
          fontSize: 11,
          lineHeight: '17px',
        }}
      >
        <div style={{ fontWeight: 600, marginBottom: 4 }}>{strings.guide.namingTitle}</div>
        <div style={{ color: 'var(--figma-color-text-secondary)' }}>
          <span style={{ fontWeight: 600 }}>xxxx</span> {strings.guide.jiraNumber}
          <br />
          <span style={{ fontWeight: 600 }}>yyy</span> {strings.guide.creativeHint}
        </div>
        <div style={{ marginTop: 6, color: 'var(--figma-color-text-secondary)' }}>
          <div>
            <span style={{ fontFamily: 'monospace', color: 'var(--figma-color-text)' }}>
              1234-card
            </span>
          </div>
          <div>
            <span style={{ fontFamily: 'monospace', color: 'var(--figma-color-text)' }}>
              1234-skidka
            </span>
          </div>
        </div>
        <div style={{ marginTop: 4, color: 'var(--figma-color-text-secondary)' }}>
          {strings.guide.wordsSeparator}
        </div>
        <div style={{ color: 'var(--figma-color-text-secondary)' }}>
          <div>
            <span style={{ fontFamily: 'monospace', color: 'var(--figma-color-text)' }}>
              1234-yellow.card
            </span>
          </div>
          <div>
            <span style={{ fontFamily: 'monospace', color: 'var(--figma-color-text)' }}>
              1234-black.card
            </span>
          </div>
        </div>
      </div>

      {/* Wiki link */}
      <a
        href="https://wiki.tcsbank.ru/pages/viewpage.action?pageId=6135577587"
        target="_blank"
        rel="noopener noreferrer"
        style={{
          display: 'block',
          marginTop: 8,
          padding: '7px 0',
          textAlign: 'center',
          fontSize: 11,
          fontWeight: 600,
          color: 'var(--figma-color-text-brand)',
          background: 'var(--figma-color-bg)',
          border: '1px solid var(--figma-color-border)',
          borderRadius: 6,
          textDecoration: 'none',
          cursor: 'pointer',
        }}
      >
        {strings.guide.namingGuide}
      </a>

      {/* Frame auto-rename note */}
      <div
        style={{
          marginTop: 12,
          fontSize: 11,
          color: 'var(--figma-color-text-secondary)',
        }}
      >
        {strings.guide.renameNote}{' '}
        <span style={{ fontFamily: 'monospace' }}>{strings.guide.frameSizeExample}</span>).
        <br />
        {strings.guide.gifNote}
      </div>
    </div>
  )
}
