// @vitest-environment jsdom

import { h } from 'preact'
import { expect, it, vi } from 'vitest'
import { click, control, labeled, receive, root, type } from './driver'
import { ITEMS_FIXTURE, SECTION_FIXTURE, TREE_FIXTURE } from './fixtures'

vi.mock('../../../src/shared/ui/SearchInput', async (importOriginal) => {
  const { SearchInput } =
    await importOriginal<typeof import('../../../src/shared/ui/SearchInput')>()
  return {
    SearchInput: (props: Parameters<typeof SearchInput>[0]) =>
      h('div', { 'data-shared-search': props.value }, h(SearchInput, props)),
  }
})

/** Checks that the screen renders exactly one search, via the shared component. */
async function checkSearch(query: string) {
  const selector = 'input[placeholder^="Поиск"]'
  expect(root.querySelectorAll(selector)).toHaveLength(1)
  const searches = root.querySelectorAll<HTMLElement>('[data-shared-search]')
  expect(searches).toHaveLength(1)
  expect(searches[0].dataset.sharedSearch).toBe('')
  await type(control<HTMLInputElement>(selector, searches[0]), query)
  expect(searches[0].dataset.sharedSearch).toBe(query)
}

it('reuses the shared search for resize limits and organizer sections', async () => {
  await receive('scan-result', { tree: TREE_FIXTURE, items: ITEMS_FIXTURE })
  await click(labeled(/^Ресайзы/, 'button'))
  await checkSearch('100x200')
  expect(root.textContent).not.toContain('800x600')

  await click(control('.back-row'))
  await click(labeled('Органайзер', 'button'))
  await receive('sections-data', { sections: SECTION_FIXTURE })
  await click(control('input[type=radio][value=sections]'))
  await checkSearch('spring')
  expect(root.textContent).not.toContain('002-Summer')
})
