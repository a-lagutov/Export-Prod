import axe from 'axe-core'

/** Result of a desktop verification stage. */
type CompletedStage = { stage: string; error?: string }
const DESKTOP_TIMEOUT_MS = 75_000

/** Pauses the fixture at a rendered state while the CDP runner completes a native operation. */
export async function waitForDesktopStage(report: HTMLElement, stage: string): Promise<void> {
  report.dataset.stage = stage
  // Keep the report overlay out of screenshots and away from the download control.
  report.style.visibility = 'hidden'
  try {
    await new Promise<void>((resolve, reject) => {
      const listener = new AbortController()
      const timer = window.setTimeout(() => {
        listener.abort()
        reject(new Error(`CDP не завершил этап ${stage}`))
      }, DESKTOP_TIMEOUT_MS)
      document.addEventListener(
        'export-prod-desktop-stage',
        (event) => {
          const detail = (event as CustomEvent<CompletedStage>).detail
          if (detail?.stage !== stage) return
          window.clearTimeout(timer)
          listener.abort()
          if (detail.error) reject(new Error(detail.error))
          else resolve()
        },
        { signal: listener.signal },
      )
    })
  } finally {
    delete report.dataset.stage
    report.style.visibility = ''
  }
}

/** Audits the current tab using WCAG A and AA rules and records fixable violations. */
export async function auditAccessibility(
  tab: string,
  record: (line: string) => void,
): Promise<void> {
  const plugin = document.querySelector('#create-figma-plugin')
  if (!plugin) throw new Error('Не найден интерфейс для аудита доступности')
  const result = await axe.run(plugin, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
  })
  record(
    `Доступность · ${tab}: ${result.passes.length} правил пройдено, ${result.violations.length} нарушений, ${result.incomplete.length} требуют ручной проверки`,
  )
  for (const violation of result.violations) {
    record(
      `Доступность · ${violation.id} (${violation.impact}): ${violation.nodes.length} элементов`,
    )
  }
}
