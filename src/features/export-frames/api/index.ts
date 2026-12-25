import { emit, on } from '@create-figma-plugin/utilities'
import {
  scanPage,
  getSectionsData,
  updateExportItems,
  exportItems,
} from '../../../entities/frame/api'
import {
  exportTargetKey,
  exportItemChannel,
  type ExportItem,
  type ExportTarget,
} from '../../../entities/frame/model/types'
import * as config from '../../../shared/config'
import { isExportableNode, type ExportableNode } from '../../../shared/lib/figma'

export let isExporting = false
let exportRevision = 0

/**
 * Forwards a log message from the code thread to the UI thread via the `code-log` message.
 * @param message
 * @param data
 */
function codeLog(message: string, data?: unknown): void {
  emit('code-log', { level: 'log', message, data })
}

/**
 * Checks whether a Figma node belongs to the currently active page by walking up the parent chain.
 * Detached nodes (e.g. just deleted) are conservatively treated as being on the current page.
 * @param node
 */
function isOnCurrentPage(node: BaseNode): boolean {
  let n: BaseNode | null = node
  while (n) {
    if (n.type === 'PAGE') return n.id === figma.currentPage.id
    n = n.parent
  }
  // Detached node (e.g. just deleted) — conservatively treat as current page
  return true
}

/**
 * Exports the frame at the given index from the current export queue and emits the result to the UI thread.
 * For GIF items, exports all slide frames and emits `gif-data`; for others, emits `frame-data`.
 * @param index - Zero-based index into the active queue.
 * @param queue - Items for this export run.
 */
async function sendFrame(index: number, queue: ExportItem[]): Promise<void> {
  const revision = exportRevision
  const item = queue[index]
  const total = queue.length
  const exportSettings: ExportSettingsImage = {
    format: 'PNG',
    constraint: { type: 'SCALE', value: config.EXPORT_SCALE },
  }

  if (item.format === 'gif') {
    const gifSettings: ExportSettingsImage = {
      ...exportSettings,
      constraint: { type: 'SCALE', value: 2 },
      colorProfile: 'SRGB',
    }
    const framesData: Uint8Array[] = []
    for (const nodeId of item.nodeIds) {
      const node = (await figma.getNodeByIdAsync(nodeId)) as ExportableNode
      const bytes = await node.exportAsync(gifSettings)
      if (revision !== exportRevision) return
      framesData.push(bytes)
    }
    emit('gif-data', {
      index,
      total,
      path: item.path,
      frames: framesData,
      platformName: item.platformName,
      channelName: exportItemChannel(item),
      width: item.width,
      height: item.height,
    })
  } else {
    const node = (await figma.getNodeByIdAsync(item.nodeIds[0])) as ExportableNode
    const pngBytes = await node.exportAsync(exportSettings)
    if (revision !== exportRevision) return
    emit('frame-data', {
      index,
      total,
      path: item.path,
      format: item.format,
      pngBytes,
      platformName: item.platformName,
      channelName: exportItemChannel(item),
      width: item.width,
      height: item.height,
    })
  }
}

/**
 * Registers all code-thread message handlers for the export feature:
 * `scan`, `rename-frames`, `start-export`, `request-frame`, and `cancel-export`.
 * Also sets up a debounced `documentchange` listener for auto-rescanning on page edits.
 */
export function register(): void {
  // Keep the selected queue stable across scans from page changes and other tabs.
  let activeQueue: ExportItem[] | null = null

  on('scan', () => {
    const result = scanPage()
    updateExportItems(result.items)
    emit('scan-result', { tree: result.tree, items: result.items })
  })

  on('cancel-export', () => {
    // Invalidate pending Figma calls before a layout change can replace the queue.
    exportRevision += 1
    isExporting = false
    activeQueue = null
  })

  on(
    'rename-frames',
    async ({
      filterFormat,
      filterPlatform,
      targets,
    }: {
      filterFormat?: string
      filterPlatform?: string
      targets?: ExportTarget[]
    }) => {
      codeLog('rename-frames received', {
        filterFormat,
        filterPlatform,
        targets,
        exportItemsCount: exportItems.length,
      })
      isExporting = true
      const revision = ++exportRevision
      const page = figma.currentPage
      const fmtLower = filterFormat?.toLowerCase()
      const checkedKeys = targets && new Set(targets.map(exportTargetKey))
      /**
       * Matches each export item against the requested format, channel and platform.
       * @param item
       */
      const isRequested = (item: ExportItem) =>
        checkedKeys
          ? checkedKeys.has(exportTargetKey({ ...item, channelName: exportItemChannel(item) })) ||
            checkedKeys.has(exportTargetKey({ ...item, channelName: undefined }))
          : (!fmtLower || item.format === fmtLower) &&
            (!filterPlatform || item.platformName === filterPlatform)
      const { items: scannedItems } = scanPage(page)
      for (const item of scannedItems) {
        if (checkedKeys && !isRequested(item)) continue
        for (const nodeId of item.nodeIds) {
          const node = await figma.getNodeByIdAsync(nodeId)
          if (revision !== exportRevision) return
          if (isExportableNode(node)) {
            node.name = `${Math.round(node.width)}x${Math.round(node.height)}`
          }
        }
      }
      const result = scanPage(page)
      activeQueue = result.items.filter(isRequested)
      if (figma.currentPage.id === page.id) {
        updateExportItems(activeQueue)
        emit('scan-result', { tree: result.tree, items: result.items })
      }
      codeLog('rename-done emitted', { exportItemsCount: activeQueue.length })
      emit('rename-done')
    },
  )

  on('start-export', async () => {
    const queue = activeQueue ?? exportItems
    codeLog('start-export received', { exportItemsCount: queue.length })
    if (queue.length > 0) {
      await sendFrame(0, queue)
    } else {
      isExporting = false
      activeQueue = null
      codeLog('start-export: no items, emitting export-complete')
      emit('export-complete')
    }
  })

  on('request-frame', async ({ index }: { index: number }) => {
    const queue = activeQueue ?? exportItems
    if (index < queue.length) {
      await sendFrame(index, queue)
    } else {
      isExporting = false
      activeQueue = null
      emit('export-complete')
    }
  })

  // Debounced auto-rescan on document changes (section added/removed/renamed)
  ;(async () => {
    await figma.loadAllPagesAsync()
    let rescanTimer: ReturnType<typeof setTimeout> | null = null
    figma.on('documentchange', (event) => {
      if (isExporting) return
      const relevant = event.documentChanges.some((change) => {
        const node = (change as unknown as { node?: BaseNode }).node
        return node ? isOnCurrentPage(node) : false
      })
      if (!relevant) return
      if (rescanTimer) clearTimeout(rescanTimer)
      rescanTimer = setTimeout(() => {
        rescanTimer = null
        const result = scanPage()
        updateExportItems(result.items)
        emit('scan-result', { tree: result.tree, items: result.items })
        emit('sections-data', getSectionsData())
      }, config.RESCAN_DEBOUNCE_MS)
    })
  })()
}
