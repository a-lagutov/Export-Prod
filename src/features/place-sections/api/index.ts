import { emit, on } from '@create-figma-plugin/utilities'
import {
  scanPage,
  getSectionsData,
  updateExportItems,
  flatSectionsEnabled,
  getFlatSections,
  parseFlatSectionPath,
} from '../../../entities/frame/api'
import { FORMATS } from '../../../shared/config'
import { getI18n, type Language } from '../../../shared/i18n'
import {
  isSection,
  isExportableNode,
  type ExportableNode,
  fitSectionToChildren,
  resizeSectionOnly,
  setSectionFill,
} from '../../../shared/lib/figma'
import * as config from '../../../shared/config'
import { convertSections } from './convert-sections'

/**
 * Finds or creates the physical section chain.
 * @param formatName - Format section name.
 * @param channelName - Channel section name.
 * @param platformName - Platform section name.
 * @param creativeName - Creative section name.
 * @param selectedFrames - Frames used to position the first section.
 * @returns Sections in fitting order and whether the new top section should be selected.
 */
function getNestedPlacement(
  formatName: string,
  channelName: string,
  platformName: string,
  creativeName: string,
  selectedFrames: ExportableNode[],
) {
  const page = figma.currentPage

  // Collect existing format sections before creating a new one (used for positioning)
  const existingFormatSections = page.children.filter(
    (n): n is SectionNode =>
      isSection(n) && FORMATS.includes(n.name.trim().toLowerCase() as (typeof FORMATS)[number]),
  )

  // Find or create format section
  let formatSection = page.children.find(
    (n): n is SectionNode => isSection(n) && n.name.toLowerCase() === formatName.toLowerCase(),
  )
  const selectSection = !formatSection && existingFormatSections.length === 0
  if (!formatSection) {
    formatSection = figma.createSection()
    formatSection.name = formatName.toUpperCase()
    if (existingFormatSections.length > 0) {
      // Place 5000px to the right of the rightmost format section
      const rightmostX = Math.max(...existingFormatSections.map((s) => s.x + s.width))
      formatSection.x = rightmostX + config.FORMAT_SECTION_GAP
      formatSection.y = Math.min(...existingFormatSections.map((s) => s.y))
    } else {
      // No format sections yet — place at the selected frames' position
      const absX = Math.min(...selectedFrames.map((f) => f.absoluteBoundingBox?.x ?? f.x))
      const absY = Math.min(...selectedFrames.map((f) => f.absoluteBoundingBox?.y ?? f.y))
      formatSection.x = absX
      formatSection.y = absY
    }
  }
  setSectionFill(formatSection, config.FORMAT_SECTION_OPACITY)

  // Find or create channel section
  let channelSection = formatSection.children.find(
    (n): n is SectionNode => isSection(n) && n.name === channelName,
  )
  if (!channelSection) {
    channelSection = figma.createSection()
    channelSection.name = channelName
    formatSection.appendChild(channelSection)
    const chSiblings = formatSection.children.filter(
      (n): n is SectionNode => isSection(n) && n !== channelSection,
    )
    if (chSiblings.length > 0) {
      channelSection.x = Math.min(...chSiblings.map((s) => s.x))
      channelSection.y = Math.max(...chSiblings.map((s) => s.y + s.height)) + config.FRAME_GAP
    } else {
      channelSection.x = config.PLACE_PADDING
      channelSection.y = config.PLACE_PADDING
    }
  }
  setSectionFill(channelSection, config.CHANNEL_SECTION_OPACITY)

  // Find or create platform section
  let platformSection = channelSection.children.find(
    (n): n is SectionNode => isSection(n) && n.name === platformName,
  )
  if (!platformSection) {
    platformSection = figma.createSection()
    platformSection.name = platformName
    channelSection.appendChild(platformSection)
    const plSiblings = channelSection.children.filter(
      (n): n is SectionNode => isSection(n) && n !== platformSection,
    )
    if (plSiblings.length > 0) {
      platformSection.x = Math.min(...plSiblings.map((s) => s.x))
      platformSection.y = Math.max(...plSiblings.map((s) => s.y + s.height)) + config.FRAME_GAP
    } else {
      platformSection.x = config.PLACE_PADDING
      platformSection.y = config.PLACE_PADDING
    }
  }
  setSectionFill(platformSection, config.PLATFORM_SECTION_OPACITY)

  // Find or create creative section
  let creativeSection = platformSection.children.find(
    (n): n is SectionNode => isSection(n) && n.name === creativeName,
  )
  if (!creativeSection) {
    creativeSection = figma.createSection()
    creativeSection.name = creativeName
    platformSection.appendChild(creativeSection)
    const crSiblings = platformSection.children.filter(
      (n): n is SectionNode => isSection(n) && n !== creativeSection,
    )
    if (crSiblings.length > 0) {
      creativeSection.x = Math.max(...crSiblings.map((s) => s.x + s.width)) + config.FRAME_GAP
      creativeSection.y = Math.min(...crSiblings.map((s) => s.y))
    } else {
      creativeSection.x = config.PLACE_PADDING
      creativeSection.y = config.PLACE_PADDING
    }
  }
  setSectionFill(creativeSection, config.CREATIVE_SECTION_OPACITY)

  return {
    sections: [creativeSection, platformSection, channelSection, formatSection],
    selectSection,
  }
}

/** Reuses a slash-named section or creates one directly on the page.
 * @param path - Normalized section path.
 * @param frames - Frames used to position the first section.
 * @returns Target section and whether it should be selected.
 */
function getFlatPlacement(path: [string, string, string, string], frames: ExportableNode[]) {
  const name = path.join('/')
  const existing = getFlatSections()
  let target = existing.find((entry) => entry.path.join('/') === name)?.section
  const selectSection = existing.length === 0
  if (!target) {
    target = figma.createSection()
    target.name = path.join(' / ')
    target.x =
      existing.length > 0
        ? Math.max(...existing.map(({ section }) => section.x + section.width)) + config.FRAME_GAP
        : Math.min(...frames.map((frame) => frame.absoluteBoundingBox?.x ?? frame.x))
    target.y =
      existing.length > 0
        ? Math.min(...existing.map(({ section }) => section.y))
        : Math.min(...frames.map((frame) => frame.absoluteBoundingBox?.y ?? frame.y))
  }
  setSectionFill(target, config.CREATIVE_SECTION_OPACITY)
  return { sections: [target], selectSection }
}

/** Returns a copy when moving a layer would modify a component hierarchy.
 * @param node - Selected layer to place.
 */
function getNodeForPlacement(node: ExportableNode): ExportableNode {
  for (let parent = node.parent; parent && parent.type !== 'PAGE'; parent = parent.parent) {
    if (
      parent.type === 'INSTANCE' ||
      parent.type === 'COMPONENT' ||
      parent.type === 'COMPONENT_SET'
    )
      return node.clone()
  }
  return node
}

/** Renames exportable layers and fits their creative section.
 * @param section - Section to align.
 */
function alignCreative(section: SectionNode): void {
  for (const child of section.children) {
    if (isExportableNode(child))
      child.name = `${Math.round(child.width)}x${Math.round(child.height)}`
  }
  fitSectionToChildren(section, config.ALIGN_PADDING)
  setSectionFill(section, config.CREATIVE_SECTION_OPACITY)
}

/**
 * Registers all code-thread message handlers for the place-sections feature:
 * `get-sections`, `place-frames`, `convert-sections`, and `align-sections`.
 * @param isExporting - Whether an export is running.
 */
export function register(isExporting = () => false): void {
  on('convert-sections', ({ language = 'ru' }: { language?: Language }) => {
    if (isExporting()) return
    const { converted, skipped } = convertSections(flatSectionsEnabled)
    emit('sections-data', getSectionsData())
    if (converted) {
      const { tree, items } = scanPage()
      updateExportItems(items)
      emit('scan-result', { tree, items })
      emit('selection-change', {
        count: figma.currentPage.selection.filter(isExportableNode).length,
      })
    }
    const { organize } = getI18n(language).strings
    if (skipped) figma.notify(organize.convertSkipped)
    else if (converted) figma.notify(organize.convertDone)
  })

  on('get-sections', () => {
    emit('sections-data', getSectionsData())
    const frames = figma.currentPage.selection.filter(isExportableNode)
    emit('selection-change', { count: frames.length })
  })

  on(
    'place-frames',
    async ({
      formatName,
      channelName,
      platformName,
      creativeName,
      language = 'ru',
    }: {
      formatName: string
      channelName: string
      platformName: string
      creativeName: string
      language?: Language
    }) => {
      const { strings, plurals } = getI18n(language)
      const selectedFrames = figma.currentPage.selection.filter(isExportableNode)

      if (selectedFrames.length === 0) {
        emit('place-result', { success: false, message: strings.organize.noFrames })
        return
      }

      const normalizedFormat = formatName.toUpperCase()
      const name = [normalizedFormat, channelName, platformName, creativeName].join('/')
      const flatPath = flatSectionsEnabled ? parseFlatSectionPath(name) : null
      if (flatSectionsEnabled && !flatPath) {
        emit('place-result', { success: false, message: strings.organize.invalidFlatPath })
        return
      }
      const { sections, selectSection } = flatPath
        ? getFlatPlacement(flatPath, selectedFrames)
        : getNestedPlacement(formatName, channelName, platformName, creativeName, selectedFrames)
      const creativeSection = sections[0]

      // Find bottom of existing frames in creative section (local coords)
      const existingFrames = creativeSection.children.filter(isExportableNode)
      let nextY =
        existingFrames.length > 0
          ? Math.max(...existingFrames.map((f) => f.y + f.height)) + config.FRAME_GAP
          : config.PLACE_PADDING

      // Place frames: vertically stacked; for GIF — group by name+y, slides horizontal
      if (flatPath ? flatPath[0] === 'GIF' : formatName.toLowerCase() === 'gif') {
        const groups = new Map<string, ExportableNode[]>()
        for (const frame of selectedFrames) {
          const key = `${frame.name}_y${Math.round(frame.y)}`
          if (!groups.has(key)) groups.set(key, [])
          groups.get(key)!.push(frame)
        }
        for (const [, groupFrames] of groups) {
          groupFrames.sort((a, b) => a.x - b.x)
          let groupNextX = config.PLACE_PADDING
          for (const source of groupFrames) {
            const frame = getNodeForPlacement(source)
            creativeSection.appendChild(frame)
            frame.x = groupNextX
            frame.y = nextY
            groupNextX += frame.width + config.GIF_SLIDE_GAP
          }
          nextY += Math.max(...groupFrames.map((f) => f.height)) + config.FRAME_GAP
        }
      } else {
        for (const source of selectedFrames) {
          const frame = getNodeForPlacement(source)
          creativeSection.appendChild(frame)
          frame.x = config.PLACE_PADDING
          frame.y = nextY
          nextY += frame.height + config.FRAME_GAP
        }
      }

      // Fit from the creative up through its physical parents.
      for (const section of sections) fitSectionToChildren(section, config.PLACE_PADDING)
      const viewportTarget = selectSection ? sections[sections.length - 1] : creativeSection
      if (selectSection) figma.currentPage.selection = [viewportTarget]
      figma.viewport.scrollAndZoomIntoView([viewportTarget])

      const count = selectedFrames.length
      emit('place-result', {
        success: true,
        message: plurals.placedFrames(
          count,
          [normalizedFormat, channelName, platformName, creativeName].join(' / '),
        ),
      })

      // Update both tabs
      emit('sections-data', getSectionsData())
      const result = scanPage()
      updateExportItems(result.items)
      emit('scan-result', { tree: result.tree, items: result.items })
    },
  )

  on('align-sections', () => {
    // Capture viewport center before any layout changes so we can reposition sections there
    const viewportCenter = figma.viewport.center
    const topSections: SectionNode[] = []

    if (flatSectionsEnabled) {
      const flatSections = getFlatSections()
      flatSections.sort((left, right) =>
        left.path.join('/').localeCompare(right.path.join('/'), undefined, { numeric: true }),
      )
      for (const { section, path } of flatSections) {
        section.name = path.join(' / ')
        alignCreative(section)
        topSections.push(section)
      }
    } else {
      for (const topChild of figma.currentPage.children) {
        if (!isSection(topChild)) continue
        const format = FORMATS.find((f) => f === topChild.name.trim().toLowerCase())
        if (!format) continue
        topChild.name = format.toUpperCase()
        topSections.push(topChild)

        for (const ch of topChild.children) {
          if (!isSection(ch)) continue

          for (const pl of ch.children) {
            if (!isSection(pl)) continue

            // Step 1: rename exportable nodes to {width}x{height}, then fit each creative
            for (const cr of pl.children) {
              if (!isSection(cr)) continue
              alignCreative(cr)
            }

            // Step 2: reposition creatives horizontally sorted by name
            const creatives = [...pl.children].filter(isSection) as SectionNode[]
            creatives.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
            let nextX = config.ALIGN_PADDING
            for (const cr of creatives) {
              cr.x = nextX
              cr.y = config.ALIGN_PADDING
              nextX += cr.width + config.ALIGN_GAP
            }

            // Step 3: resize platform to contain repositioned creatives
            resizeSectionOnly(pl, config.ALIGN_PADDING)
            setSectionFill(pl, 0.6)
          }

          // Step 4: reposition platforms vertically within channel
          let nextY = config.ALIGN_PADDING
          for (const pl of ch.children) {
            if (!isSection(pl)) continue
            pl.x = config.ALIGN_PADDING
            pl.y = nextY
            nextY += pl.height + config.ALIGN_GAP
          }

          // Step 5: resize channel
          resizeSectionOnly(ch, config.ALIGN_PADDING)
          setSectionFill(ch, 0.4)
        }

        // Step 6: reposition channels vertically within format
        let nextY = config.ALIGN_PADDING
        for (const ch of topChild.children) {
          if (!isSection(ch)) continue
          ch.x = config.ALIGN_PADDING
          ch.y = nextY
          nextY += ch.height + config.ALIGN_GAP
        }

        // Step 7: resize format section
        resizeSectionOnly(topChild, config.ALIGN_PADDING)
        setSectionFill(topChild, 0.2)
      }
      topSections.sort((a, b) => a.x - b.x)
    }
    const gap = flatSectionsEnabled ? config.ALIGN_GAP : config.ALIGN_FORMAT_GAP

    // Arrange the top-level sections in a row.
    const topY = Math.min(...topSections.map((s) => s.y))
    let nextX = topSections[0]?.x ?? 0
    for (const fmt of topSections) {
      fmt.x = nextX
      fmt.y = topY
      nextX += fmt.width + gap
    }

    if (topSections.length > 0) {
      // Shift all format sections so their collective bounding box is centered on the viewport
      const minX = Math.min(...topSections.map((s) => s.x))
      const maxX = Math.max(...topSections.map((s) => s.x + s.width))
      const minY = Math.min(...topSections.map((s) => s.y))
      const maxY = Math.max(...topSections.map((s) => s.y + s.height))
      const deltaX = viewportCenter.x - (minX + maxX) / 2
      const deltaY = viewportCenter.y - (minY + maxY) / 2
      for (const fmt of topSections) {
        fmt.x += deltaX
        fmt.y += deltaY
      }

      figma.currentPage.selection = topSections
    }

    emit('align-done')
  })
}
