import { getFlatSections, getNestedCreativeSections } from '../../../entities/frame/api'
import { isSection, fitSectionToChildren, setSectionFill } from '../../../shared/lib/figma'
import {
  FORMAT_SECTION_OPACITY,
  CHANNEL_SECTION_OPACITY,
  PLATFORM_SECTION_OPACITY,
  PLACE_PADDING,
} from '../../../shared/config'

/**
 * Computes a section's page coordinates without relying on cached bounds.
 * @param section
 */
function pagePosition(section: SectionNode) {
  let { x, y } = section
  for (let parent = section.parent; parent?.type === 'SECTION'; parent = parent.parent) {
    x += parent.x
    y += parent.y
  }
  return { x, y }
}

/**
 * Reuses a parent or creates one with the matching style for its hierarchy level.
 * @param parent
 * @param name
 * @param depth
 */
function getParent(parent: PageNode | SectionNode, name: string, depth: number): SectionNode {
  const existing = parent.children
    .filter(isSection)
    .find((child) => (depth === 0 ? child.name.trim().toUpperCase() === name : child.name === name))
  if (existing) return existing
  const section = figma.createSection()
  section.name = name
  parent.appendChild(section)
  setSectionFill(
    section,
    [FORMAT_SECTION_OPACITY, CHANNEL_SECTION_OPACITY, PLATFORM_SECTION_OPACITY][depth],
  )
  return section
}

/** Converts creative sections in place, leaving ambiguous paths and nonempty parents intact.
 * @param flat - Target layout for the current page.
 */
export function convertSections(flat: boolean) {
  const page = figma.currentPage
  const nested = getNestedCreativeSections(page)
  const flatSections = getFlatSections(page)
  const source = flat ? nested : flatSections
  const pathCounts = new Map<string, number>()
  for (const { path } of [...nested, ...flatSections]) {
    const key = path.join('/')
    pathCounts.set(key, (pathCounts.get(key) ?? 0) + 1)
  }
  const candidates = source.filter(({ path }) => pathCounts.get(path.join('/')) === 1)
  if (candidates.length === 0) return { converted: 0, skipped: source.length }

  figma.commitUndo()
  const parentsToFit = new Set<SectionNode>()
  for (const { section, path } of candidates) {
    const { x, y } = pagePosition(section)
    let parent: PageNode | SectionNode = page
    if (!flat) {
      for (const [depth, name] of path.slice(0, -1).entries()) {
        parent = getParent(parent, name, depth)
        parentsToFit.add(parent)
      }
    }
    const origin = parent.type === 'SECTION' ? pagePosition(parent) : { x: 0, y: 0 }
    let previous = section.parent
    parent.appendChild(section)
    section.name = flat ? path.join(' / ') : path[3]
    section.x = x - origin.x
    section.y = y - origin.y

    while (previous?.type === 'SECTION' && previous.children.length === 0) {
      const empty = previous
      previous = empty.parent
      empty.remove()
    }
  }
  for (const section of [...parentsToFit].reverse()) fitSectionToChildren(section, PLACE_PADDING)
  figma.commitUndo()
  return { converted: candidates.length, skipped: source.length - candidates.length }
}
