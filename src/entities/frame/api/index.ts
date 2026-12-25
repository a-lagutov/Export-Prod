import type { TreeNode, ExportItem, SectionFormat } from '../model/types'
import { isSection, isExportableNode } from '../../../shared/lib/figma'
import { FORMATS } from '../../../shared/config'

/** Logical section group shared by the flat and nested scanners. */
interface SectionGroup {
  name: string
  children: SectionGroup[]
  sections: SectionNode[]
}

export let exportItems: ExportItem[] = []
export let flatSectionsEnabled = false

/** Updates the export queue.
 * @param items - Scanned files in export order.
 */
export function updateExportItems(items: ExportItem[]): void {
  exportItems = items
}

/** Selects the section layout for this plugin session.
 * @param enabled - Whether to read paths from top-level section names.
 */
export function setFlatSections(enabled: boolean): void {
  flatSectionsEnabled = enabled
}

/** Resolves a supported format name regardless of case and surrounding whitespace.
 * @param name - Format segment.
 * @returns Lowercase format, if recognized.
 */
function getFormat(name: string): ExportItem['format'] | undefined {
  return FORMATS.find((format) => format === name.trim().toLowerCase())
}

/** Parses a top-level section name into its four ZIP path segments.
 * @param name - Figma section name.
 * @returns Format, channel, platform and creative, or null for an invalid path.
 */
export function parseFlatSectionPath(name: string): [string, string, string, string] | null {
  const parts = name.split('/').map((part) => part.trim())
  if (
    parts.length !== 4 ||
    parts.some((part) => !part || part === '.' || part === '..' || part.includes('\\'))
  ) {
    return null
  }
  const [formatName, channel, platform, creative] = parts
  const format = getFormat(formatName)
  return format ? [format.toUpperCase(), channel, platform, creative] : null
}

/** Lists recognized flat sections.
 * @param page - Page to read.
 * @returns Page-level sections with their normalized paths.
 */
export function getFlatSections(page = figma.currentPage) {
  return page.children.filter(isSection).flatMap((section) => {
    const path = parseFlatSectionPath(section.name)
    return path ? [{ section, path }] : []
  })
}

/** Lists creative sections in a valid four-level tree, regardless of the active layout.
 * @param page - Page to read.
 */
export function getNestedCreativeSections(page = figma.currentPage) {
  return page.children
    .filter(isSection)
    .filter((section) => getFormat(section.name))
    .flatMap((format) =>
      format.children.filter(isSection).flatMap((channel) =>
        channel.children.filter(isSection).flatMap((platform) =>
          platform.children.filter(isSection).flatMap((section) => {
            const path = parseFlatSectionPath(
              [format, channel, platform, section].map((part) => part.name).join('/'),
            )
            return path ? [{ section, path }] : []
          }),
        ),
      ),
    )
}

/** Builds the Organizer snapshot and advertises sections in the opposite layout. */
export function getSectionsData() {
  const opposite = flatSectionsEnabled ? getNestedCreativeSections() : getFlatSections()
  return { sections: getSectionsHierarchy(), ...(opposite.length > 0 ? { canConvert: true } : {}) }
}

/** Reads the physical section tree through the creative level.
 * @param section - Current section.
 * @param depth - Remaining levels before reaching a creative.
 * @returns Group at the current level.
 */
function readNestedGroup(section: SectionNode, depth: number): SectionGroup {
  return {
    name: section.name,
    children:
      depth > 0
        ? section.children.filter(isSection).map((child) => readNestedGroup(child, depth - 1))
        : [],
    sections: depth === 0 ? [section] : [],
  }
}

/** Builds the logical export hierarchy for the selected layout.
 * @param page - Page holding the sections.
 * @returns Format groups in page order.
 */
function readSectionGroups(page: PageNode): SectionGroup[] {
  if (!flatSectionsEnabled) {
    return page.children
      .filter(isSection)
      .filter((section) => getFormat(section.name))
      .map((section) => readNestedGroup(section, 3))
  }

  const formats: SectionGroup[] = []
  for (const { section, path } of getFlatSections(page)) {
    let siblings = formats
    for (const [index, name] of path.entries()) {
      let group = siblings.find((candidate) => candidate.name === name)
      if (!group) {
        group = { name, children: [], sections: [] }
        siblings.push(group)
      }
      if (index === path.length - 1) group.sections.push(section)
      siblings = group.children
    }
  }
  return formats
}

/** Groups local GIF slides by row and name.
 * @param section - Physical section containing the frames.
 * @param format - Output format for its frames.
 * @returns One group per export file.
 */
function collectFrameGroups(section: SectionNode, format: ExportItem['format']) {
  const frames = section.children.filter(isExportableNode)
  if (format !== 'gif') return frames.map((frame) => [frame])

  const groups = new Map<string, typeof frames>()
  for (const frame of frames) {
    const key = `${frame.name}_y${Math.round(frame.y)}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(frame)
  }
  return [...groups.values()].map((group) => group.sort((left, right) => left.x - right.x))
}

/** Builds the UI tree and export queue from the selected section layout.
 * @param page - Page to scan. An export keeps using its originating page.
 * @returns Pruned display tree and ordered export items.
 */
export function scanPage(page = figma.currentPage): { tree: TreeNode[]; items: ExportItem[] } {
  const items: ExportItem[] = []

  /** Scans a creative, sharing file suffixes across physical sections with the same path.
   * @param creative - Group of physical sections for the creative.
   * @param format - Output format.
   * @param channelName - Channel for selection and limits.
   * @param platformName - Platform limit key.
   * @param parentPath - ZIP path through the platform level.
   * @returns Creative tree with one child per output file.
   */
  function scanCreative(
    creative: SectionGroup,
    format: ExportItem['format'],
    channelName: string,
    platformName: string,
    parentPath: string,
  ): TreeNode {
    const children: TreeNode[] = []
    const sizeCount = new Map<string, number>()
    for (const section of creative.sections) {
      for (const group of collectFrameGroups(section, format)) {
        const { width, height } = group[0]
        const size = `${Math.round(width)}x${Math.round(height)}`
        const count = (sizeCount.get(size) ?? 0) + 1
        sizeCount.set(size, count)
        const suffix = count > 1 ? `_${count}` : ''
        const name = `${size}${suffix}.${format}`
        items.push({
          path: `${parentPath}/${creative.name}/${name}`,
          format,
          nodeIds: group.map((frame) => frame.id),
          channelName,
          platformName,
          width,
          height,
        })
        children.push({
          name,
          type: 'frame',
          size: format === 'gif' ? `${width}x${height} (${group.length} frames)` : size,
          ...(format === 'gif' ? { gifFrameCount: group.length } : {}),
        })
      }
    }
    return { name: creative.name, type: 'creative', children }
  }

  /** Checks whether an export tree group has children.
   * @param node - Group to test.
   * @returns True for a populated group.
   */
  function hasChildren(node: TreeNode): boolean {
    return Boolean(node.children?.length)
  }

  const tree = readSectionGroups(page)
    .map((formatGroup): TreeNode => ({
      name: formatGroup.name,
      type: 'format',
      children: formatGroup.children
        .map((channel): TreeNode => ({
          name: channel.name,
          type: 'channel',
          children: channel.children
            .map((platform): TreeNode => ({
              name: platform.name,
              type: 'platform',
              children: platform.children
                .map((creative) =>
                  scanCreative(
                    creative,
                    getFormat(formatGroup.name)!,
                    channel.name,
                    platform.name,
                    `${formatGroup.name}/${channel.name}/${platform.name}`,
                  ),
                )
                .filter(hasChildren),
            }))
            .filter(hasChildren),
        }))
        .filter(hasChildren),
    }))
    .filter(hasChildren)

  return { tree, items }
}

/** Reads the logical hierarchy for placement controls.
 * @returns Section names in layout order, including empty groups.
 */
export function getSectionsHierarchy(): SectionFormat[] {
  return readSectionGroups(figma.currentPage).map((format) => ({
    name: format.name.trim(),
    channels: format.children.map((channel) => ({
      name: channel.name,
      platforms: channel.children.map((platform) => ({
        name: platform.name,
        creatives: platform.children.map((creative) => creative.name),
      })),
    })),
  }))
}
