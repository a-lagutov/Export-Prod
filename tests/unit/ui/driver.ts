import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeAll, beforeEach, vi } from 'vitest'

export let root: HTMLElement
export let messages: unknown[][]

/** Gets a required control with a diagnostic when the UI is missing it. */
export function control<ElementType extends HTMLElement = HTMLElement>(
  selector: string,
  scope: ParentNode = root,
): ElementType {
  const element = scope.querySelector<ElementType>(selector)
  if (!element) throw new Error(`Missing UI control: ${selector}`)
  return element
}

/** Finds an element whose full visible label matches the given string. */
export function labeled(label: string | RegExp, selector = 'button, span, div'): HTMLElement {
  const element = Array.from(root.querySelectorAll<HTMLElement>(selector))
    .reverse()
    .find((candidate) =>
      typeof label === 'string'
        ? candidate.textContent?.trim() === label
        : label.test(candidate.textContent?.trim() ?? ''),
    )
  if (!element) throw new Error(`Missing UI label: ${label}`)
  return element
}

/** Sends a code-thread message through the real iframe listener. */
export async function receive(name: string, payload?: unknown) {
  await act(async () => {
    window.dispatchEvent(new MessageEvent('message', { data: { pluginMessage: [name, payload] } }))
  })
}

/** Activates a UI control and flushes Preact render effects. */
export async function click(element: HTMLElement) {
  await act(() => element.click())
}

/** Sets the native input value and sends the event delivered during typing. */
export async function type(input: HTMLInputElement, value: string) {
  await act(() => {
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/** Dispatches a mouse event with coordinates usable by the resize handler. */
export async function mouse(target: EventTarget, name: string, clientY = 0) {
  await act(() => {
    target.dispatchEvent(new MouseEvent(name, { bubbles: true, clientY }))
  })
}

beforeAll(async () => {
  await import('preact/compat')
})

beforeEach(async () => {
  root = document.createElement('div')
  root.id = 'create-figma-plugin'
  document.body.append(root)
  messages = []
  vi.spyOn(window.parent, 'postMessage').mockImplementation((message) => {
    messages.push(message.pluginMessage)
  })
  vi.resetModules()
  await act(async () => {
    await import('../../../src/app/index')
  })
})

afterEach(async () => {
  await act(() => render(null, root))
  root.remove()
  window.onmessage = null
})
