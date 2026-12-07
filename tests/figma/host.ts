import { emit, on } from '@create-figma-plugin/utilities'

/** Creates a visible section inside the test page or another test section. */
function createSection(parent: PageNode | SectionNode, name: string, size: number): SectionNode {
  const section = figma.createSection()
  parent.appendChild(section)
  section.name = name
  section.resizeWithoutConstraints(size, size)
  section.x = 24
  section.y = 24
  return section
}

/** Creates an opaque frame with real content for Figma's native exporter. */
function createFrame(
  parent: PageNode | SectionNode,
  name: string,
  width: number,
  height: number,
  color: RGB = { r: 0.12, g: 0.45, b: 0.79 },
) {
  const frame = figma.createFrame()
  parent.appendChild(frame)
  frame.name = name
  frame.resize(width, height)
  frame.x = 24
  frame.y = 24

  const rectangle = figma.createRectangle()
  frame.appendChild(rectangle)
  rectangle.resize(width, height)
  rectangle.x = 0
  rectangle.y = 0
  rectangle.fills = [{ type: 'SOLID', color }]
  return frame
}

/** Creates the section hierarchy scanned by the actual export workflow. */
function createCreative(page: PageNode, formatName: string, creativeName: string, x: number) {
  const format = createSection(page, formatName, 480)
  format.x = x
  const channel = createSection(format, 'Digital', 400)
  const platform = createSection(channel, 'Web', 320)
  return createSection(platform, creativeName, 240)
}

/** Verifies the plugin actually moved the frame into the requested Figma sections. */
function isPlaced(frame: FrameNode, page: PageNode, creativeName = 'E2E Placement'): boolean {
  const creative = frame.parent
  const platform = creative?.parent
  const channel = platform?.parent
  const format = channel?.parent
  return (
    creative?.type === 'SECTION' &&
    creative.name === creativeName &&
    platform?.type === 'SECTION' &&
    platform.name === 'Web' &&
    channel?.type === 'SECTION' &&
    channel.name === 'Digital' &&
    format?.type === 'SECTION' &&
    format.name === 'PNG' &&
    format.parent?.id === page.id
  )
}

/** Creates the four export formats and selects one loose frame for the path workflow. */
function populate(page: PageNode): FrameNode {
  const png = createCreative(page, 'PNG', 'E2E Export', 24)
  createFrame(png, 'PNG sample', 120, 80)
  const jpg = createCreative(page, 'JPG', 'E2E JPG', 544)
  createFrame(jpg, 'JPG sample', 88, 56)
  const webp = createCreative(page, 'WEBP', 'E2E WebP', 1064)
  createFrame(webp, 'WebP sample', 104, 72)
  const gif = createCreative(page, 'GIF', 'E2E GIF', 1584)
  createFrame(gif, 'GIF slide', 64, 48)
  // Equal names and y coordinates form one animated export in the product.
  const secondSlide = createFrame(gif, 'GIF slide', 64, 48, { r: 0.9, g: 0.3, b: 0.16 })
  secondSlide.x = 112
  const looseFrame = createFrame(page, 'Placement sample', 96, 64)
  looseFrame.x = 2104
  page.selection = [looseFrame]
  return looseFrame
}

/** Populates the temporary page with 128 independent PNG exports in nested sections. */
function populatePerformancePage(page: PageNode): string[] {
  page.selection = []
  for (const child of [...page.children]) child.remove()

  const format = createSection(page, 'PNG', 6300)
  const channel = createSection(format, 'Digital', 6200)
  const platform = createSection(channel, 'Web', 6100)
  const paths: string[] = []
  for (let creativeIndex = 0; creativeIndex < 16; creativeIndex++) {
    const creativeName = `Benchmark-${creativeIndex + 1}`
    const creative = createSection(platform, creativeName, 1250)
    creative.x = 24 + (creativeIndex % 4) * 1450
    creative.y = 24 + Math.floor(creativeIndex / 4) * 1450
    for (let frameIndex = 0; frameIndex < 8; frameIndex++) {
      const width = 240 + frameIndex * 7
      const height = 180 + creativeIndex * 3
      const frame = createFrame(creative, `Sample ${frameIndex + 1}`, width, height)
      frame.x = 24 + (frameIndex % 4) * 300
      frame.y = 24 + Math.floor(frameIndex / 4) * 270

      // Different fills and overlaps give the native rasterizer measurable pixel work.
      for (let shapeIndex = 0; shapeIndex < 12; shapeIndex++) {
        const shape = figma.createRectangle()
        frame.appendChild(shape)
        shape.resize(24 + shapeIndex * 4, 16 + shapeIndex * 3)
        shape.x = ((shapeIndex + frameIndex) * 31) % (width - 72)
        shape.y = ((shapeIndex + creativeIndex) * 23) % (height - 56)
        shape.fills = [
          {
            type: 'SOLID',
            color: { r: ((shapeIndex * 3) % 13) / 12, g: frameIndex / 7, b: creativeIndex / 15 },
          },
        ]
      }
      paths.push(`Digital/Web/${creativeName}/${width}x${height}.png`)
    }
  }
  return paths
}

/** Checks that both selected frames were moved and stacked vertically without touching. */
function verifiesPlacementPair(pair: FrameNode[], page: PageNode, creativeName: string): boolean {
  const [first, second] = [...pair].sort((one, other) => one.y - other.y)
  return (
    pair.length === 2 &&
    pair.every((frame) => isPlaced(frame, page, creativeName)) &&
    Math.abs(first.x - second.x) < 0.1 &&
    Math.abs(second.y - first.y - first.height - 250) < 0.1
  )
}

/** Verifies the actual aligned geometry, resized frames, and selected format sections. */
function verifiesAlignment(page: PageNode, pair: FrameNode[]): boolean {
  const formats = page.children
    .filter((child): child is SectionNode => child.type === 'SECTION')
    .sort((one, other) => one.x - other.x)
  if (formats.length !== 4 || page.selection.length !== formats.length || pair.length !== 2)
    return false
  return (
    formats.every((format, index) => {
      const previous = formats[index - 1]
      return (
        page.selection.some((node) => node.id === format.id) &&
        Math.abs(format.y - formats[0].y) < 0.1 &&
        (!previous || Math.abs(format.x - previous.x - previous.width - 5000) < 0.1)
      )
    }) &&
    pair.every((frame) => frame.name === `${Math.round(frame.width)}x${Math.round(frame.height)}`)
  )
}

/** Restores the original page and removes only the page created by this run. */
async function cleanup(originalPage: PageNode, testPage: PageNode): Promise<void> {
  if (figma.currentPage.id === testPage.id) await figma.setCurrentPageAsync(originalPage)
  if (!testPage.removed) testPage.remove()
}

/** Starts the real plugin on deterministic data in an otherwise empty design file. */
async function run(): Promise<void> {
  const originalPage = figma.currentPage
  if (figma.root.children.length !== 1 || originalPage.children.length !== 0) {
    throw new Error('Run Export Prod UI Tests in a new, empty Figma Design file.')
  }

  const testPage = figma.createPage()
  try {
    testPage.name = 'Export Prod UI Tests'
    await figma.setCurrentPageAsync(testPage)
    let looseFrame: FrameNode | undefined
    let placementPair: FrameNode[] = []
    let alternatePlatform: SectionNode | undefined

    on('figma-ui-test:populate', () => {
      if (!looseFrame) looseFrame = populate(testPage)
      emit('figma-ui-test:populated', {})
    })
    on('figma-ui-test:verify-placement', () => {
      emit('figma-ui-test:placement-result', { ok: !!looseFrame && isPlaced(looseFrame, testPage) })
    })
    on('figma-ui-test:select', ({ count }: { count: 0 | 2 }) => {
      if (count === 2 && placementPair.length === 0) {
        placementPair = [
          createFrame(testPage, 'Fields sample', 72, 44),
          createFrame(testPage, 'Sections sample', 52, 36),
        ]
        placementPair[0].x = 2200
        placementPair[1].x = 2320
      }
      testPage.selection = count === 2 ? placementPair : []
      emit('figma-ui-test:selected', { count: testPage.selection.length })
    })
    on('figma-ui-test:verify-pair', ({ creative }: { creative: string }) => {
      emit('figma-ui-test:pair-result', {
        ok: verifiesPlacementPair(placementPair, testPage, creative),
      })
    })
    on('figma-ui-test:verify-align', () => {
      emit('figma-ui-test:align-result', { ok: verifiesAlignment(testPage, placementPair) })
    })
    on('figma-ui-test:alternate-platform', (enabled: boolean) => {
      if (enabled && !alternatePlatform) {
        const jpg = testPage.children.find((node) => node.type === 'SECTION' && node.name === 'JPG')
        const digital =
          jpg?.type === 'SECTION' ? jpg.children.find((node) => node.name === 'Digital') : undefined
        if (digital?.type !== 'SECTION') {
          emit('figma-ui-test:alternate-platform-result', { ok: false })
          return
        }
        alternatePlatform = createSection(digital, 'Partner', 320)
        alternatePlatform.x = 360
        createFrame(
          createSection(alternatePlatform, 'E2E Alternate', 240),
          'Alternate sample',
          72,
          48,
        )
      } else if (!enabled && alternatePlatform) {
        alternatePlatform.remove()
        alternatePlatform = undefined
      }
      emit('figma-ui-test:alternate-platform-result', { ok: !!alternatePlatform === enabled })
    })
    on('figma-ui-test:performance-fixture', () => {
      try {
        if (figma.currentPage.id !== testPage.id || testPage.removed) {
          throw new Error('Switch back to the temporary test page before running the benchmark.')
        }
        const paths = populatePerformancePage(testPage)
        emit('figma-ui-test:performance-fixture-result', { paths })
      } catch (error) {
        emit('figma-ui-test:performance-fixture-result', { error: String(error) })
      }
    })
    on('figma-ui-test:finish', async () => {
      try {
        await cleanup(originalPage, testPage)
        emit('figma-ui-test:finished', {})
      } catch (error) {
        emit('figma-ui-test:finished', { error: String(error) })
      }
    })

    // First let the production UI show and rescan the empty page, then populate it on request.
    await import('../../src/app/figma')
  } catch (error) {
    await cleanup(originalPage, testPage)
    throw error
  }
}

void run().catch((error: unknown) => {
  console.error('Export Prod UI Tests:', error)
  figma.closePlugin(String(error))
})
