import { TextboxNumeric } from '@create-figma-plugin/ui'
import { isValidNumericInput } from '@create-figma-plugin/utilities'

/**
 * Inserts normalized text using the numeric textbox's usual input event.
 * @param input
 * @param text
 */
function insertDecimalText(input: HTMLInputElement, text: string) {
  const start = input.selectionStart ?? input.value.length
  const end = input.selectionEnd ?? start
  if (!isValidNumericInput(input.value.slice(0, start) + text + input.value.slice(end))) return
  input.setRangeText(text, start, end, 'end')
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

/**
 * Numeric input wrapper around `TextboxNumeric` from `@create-figma-plugin/ui`.
 * Renders an optional suffix label (e.g. "КБ", "сек") as an absolutely positioned
 * element inside the input, matching the native Figma color-input "%" style.
 * Accepts a `containerRef` so callers can programmatically focus the inner input
 * via `containerRef.current?.querySelector('input')?.focus()`.
 * Validates on blur — rejects zero and negative values.
 * @param root0
 * @param root0.value
 * @param root0.onChange
 * @param root0.suffix
 * @param root0.label Accessible name and hover hint for the input.
 * @param root0.containerRef
 * @param root0.containerRef.current
 */
export function NumInput({
  value,
  onChange,
  suffix,
  label,
  containerRef,
}: {
  value: string
  onChange: (v: string) => void
  suffix?: string
  label?: string
  containerRef?: { current: HTMLDivElement | null }
}) {
  return (
    <div class="num-input" data-tooltip={label} ref={containerRef} style={{ position: 'relative' }}>
      <div class={suffix ? 'num-input-suffix' : undefined}>
        <TextboxNumeric
          value={value}
          onValueInput={onChange}
          onKeyDown={(event) => {
            if (event.key !== ',' || event.ctrlKey || event.metaKey || event.isComposing) return
            event.preventDefault()
            insertDecimalText(event.currentTarget, '.')
          }}
          onPasteCapture={(event) => {
            const text = event.clipboardData?.getData('text')
            if (!text?.includes(',')) return
            event.preventDefault()
            insertDecimalText(event.currentTarget, text.replaceAll(',', '.'))
          }}
          onInput={({ currentTarget: input }) => {
            if (!input.value.includes(',')) return
            const { selectionStart, selectionEnd } = input
            input.value = input.value.replaceAll(',', '.')
            input.setSelectionRange(selectionStart, selectionEnd)
          }}
          aria-label={label}
          placeholder="0"
          validateOnBlur={(v) => (v === null || v <= 0 ? null : v)}
        />
      </div>
      {suffix && (
        <span
          style={{
            position: 'absolute',
            top: '50%',
            right: 6,
            transform: 'translateY(-50%)',
            fontSize: 11,
            color: 'var(--figma-color-text-tertiary)',
            pointerEvents: 'none',
            zIndex: 3,
          }}
        >
          {suffix}
        </span>
      )}
    </div>
  )
}
