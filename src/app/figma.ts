import { emit, on } from '@create-figma-plugin/utilities'
import * as config from '../shared/config'
import {
  scanPage,
  getSectionsData,
  setFlatSections,
  updateExportItems,
} from '../entities/frame/api'
import { isExportableNode } from '../shared/lib/figma'
import { isExporting, register as registerExport } from '../features/export-frames/api'
import { register as registerPlace } from '../features/place-sections/api'

declare const __html__: string

figma.showUI(__html__, {
  width: config.WINDOW_WIDTH,
  height: config.WINDOW_HEIGHT,
  themeColors: true,
})

registerExport()
registerPlace(() => isExporting)

on('resize', ({ height }: { height: number }) => {
  figma.ui.resize(config.WINDOW_WIDTH, Math.max(config.WINDOW_MIN_HEIGHT, height))
})

/** Refreshes both tabs from the current page and section layout. */
function refreshPage(): void {
  const result = scanPage()
  updateExportItems(result.items)
  emit('scan-result', { tree: result.tree, items: result.items })
  emit('sections-data', getSectionsData())
  const frames = figma.currentPage.selection.filter(isExportableNode)
  emit('selection-change', { count: frames.length })
}

on('set-flat-sections', ({ enabled }: { enabled: boolean }) => {
  setFlatSections(enabled)
  refreshPage()
})

figma.on('currentpagechange', refreshPage)

figma.on('selectionchange', () => {
  const frames = figma.currentPage.selection.filter(isExportableNode)
  emit('selection-change', { count: frames.length })
})
