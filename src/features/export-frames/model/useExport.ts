import { useState, useEffect, useRef, useMemo } from 'preact/hooks'
import { emit, on } from '@create-figma-plugin/utilities'
import JSZip from 'jszip'
import { createResizeProcessor, type ResizeBytes } from '../../../shared/lib/resize-processor'
import { buildPreviewHtml } from '../../../shared/lib/preview'
import { filterTree, flattenToRows, filterFlatRows } from '../../../entities/frame/model/tree'
import { track } from '../../../shared/analytics/index'
import { log, error, fromCodeThread } from '../../../shared/logger/index'
import { getI18n, type Language } from '../../../shared/i18n'
import {
  exportTargetKey,
  channelLimitKey,
  exportItemChannel,
  type TreeNode,
  type ExportItem,
  type ExportTarget,
} from '../../../entities/frame/model/types'

const BYTES_PER_KILOBYTE = 1000

export type Phase = 'loading' | 'empty' | 'ready' | 'exporting' | 'done'

/** Tracks completed files and the current export queue size. */
type ExportProgress = { current: number; total: number } & (
  | { stage: 'idle' | 'starting' | 'renamingFrames' | 'creatingZip' }
  | { stage: 'processing' | 'assemblingGif'; path: string }
)

/** Optional format and platform filter for one ZIP export. */
type ExportFilter = { format?: string; platform?: string }

/** Completed ZIP blob and its proposed download name. */
type ExportArchive = {
  blob: Blob
  name: string
  sizeKb: number
  count: number
  filter: ExportFilter | null
  completedAt: number
}

/**
 * Builds the ZIP filename for the selection that produced it.
 * @param filter
 */
function archiveName(filter: ExportFilter | null): string {
  let name = 'export-prod'
  if (filter?.format) name += `-${filter.format}`
  if (filter?.platform) name += `-${filter.platform.toLowerCase().replace(/[\s/\\:*?"<>|]+/g, '-')}`
  return `${name}.zip`
}

/**
 * Downloads a completed archive.
 * @param root0
 * @param root0.blob
 * @param root0.name
 */
function downloadArchive({ blob, name }: ExportArchive): void {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL?.(a.href), 1000)
}

/**
 * Core hook for the Export tab. Manages all export state, message listeners, and handlers.
 *
 * State phases: `loading` → `empty` | `ready` → `exporting` → `done`.
 * Registers listeners for `scan-result`, `frame-data`, `gif-data`, `export-complete`, and `code-log`.
 * Emits `scan` on mount (pull pattern — avoids race condition with push-on-startup).
 *
 * @param language
 * @returns All export state, derived values, and handler functions needed by ExportPage.
 */
export function useExport(language: Language = 'ru') {
  const { strings, messages } = getI18n(language)
  const [phase, setPhase] = useState<Phase>('loading')
  const [tree, setTree] = useState<TreeNode[]>([])
  const [items, setItems] = useState<ExportItem[]>([])
  const [platformSizes, setPlatformSizes] = useState<Record<string, string>>({})
  const [frameSizes, setFrameSizes] = useState<Record<string, string>>({})
  const [excludedTargets, setExcludedTargets] = useState<ReadonlySet<string>>(() => new Set())
  const [gifDelay, setGifDelay] = useState('3')
  const [gifDelayOverrides, setGifDelayOverrides] = useState<Record<string, string>>({})
  const [progress, setProgress] = useState<ExportProgress>({ current: 0, total: 0, stage: 'idle' })
  const [isPaused, setIsPaused] = useState(false)
  const [currentArchive, setCurrentArchive] = useState<ExportArchive | null>(null)
  const [exportHistory, setExportHistory] = useState<ExportArchive[]>([])
  const [search, setSearch] = useState('')
  const [resizeLimitsView, setResizeLimitsView] = useState<'tree' | 'table'>('tree')
  const [resizeBtnHovered, setResizeBtnHovered] = useState(false)
  const [resizeBtnPressed, setResizeBtnPressed] = useState(false)

  // Refs for access inside async message handlers without stale closure issues
  const itemsRef = useRef<ExportItem[]>([])
  const platformSizesRef = useRef<Record<string, string>>({})
  const frameSizesRef = useRef<Record<string, string>>({})
  const gifDelayRef = useRef('3')
  const gifDelayOverridesRef = useRef(gifDelayOverrides)
  const activeCountRef = useRef(0)
  const exportFilterRef = useRef<ExportFilter | null>(null)
  const gifFailuresRef = useRef<{ path: string; overLimit: boolean }[]>([])
  const exportedFilesRef = useRef<string[]>([])
  const zipRef = useRef<JSZip | null>(null)
  const [resizeProcessor] = useState(createResizeProcessor)
  const pausedRef = useRef(false)
  const pendingStepRef = useRef<(() => void) | null>(null)
  const exportStartTimeRef = useRef<number>(0)
  const openTrackedRef = useRef(false)

  useEffect(() => {
    itemsRef.current = items
  }, [items])
  useEffect(() => {
    platformSizesRef.current = platformSizes
  }, [platformSizes])
  useEffect(() => {
    frameSizesRef.current = frameSizes
  }, [frameSizes])
  useEffect(() => {
    gifDelayRef.current = gifDelay
  }, [gifDelay])
  useEffect(() => {
    gifDelayOverridesRef.current = gifDelayOverrides
  }, [gifDelayOverrides])

  /**
   * Strips the leading format folder segment from a full path to produce the ZIP-relative path.
   * @param path
   */
  function resolvePath(path: string): string {
    return path.split('/').slice(1).join('/')
  }

  /**
   * Resolves the active size limit in bytes for a given frame, applying priority:
   * per-frame > per-platform > per-channel > per-format.
   * Returns null if no limit is configured or the configured value is zero.
   * @param path
   * @param format
   * @param platformName
   * @param channelName
   */
  function getLimit(
    path: string,
    format: ExportItem['format'],
    platformName: string,
    channelName?: string,
  ): number | null {
    const fSizes = frameSizesRef.current
    const pSizes = platformSizesRef.current
    const frameKey = path.split('/').pop()! + '_' + format
    const channel = exportItemChannel({ path, channelName })
    for (const raw of [
      fSizes[frameKey],
      pSizes[exportTargetKey({ format, channelName: channel, platformName })],
      pSizes[channelLimitKey(format, channel)],
      pSizes[exportTargetKey({ format, platformName })],
      pSizes[format],
    ]) {
      const kb = parseFloat(raw)
      if (kb > 0) return Math.floor(kb * BYTES_PER_KILOBYTE)
    }
    return null
  }

  useEffect(() => {
    const offs = [
      on(
        'scan-result',
        ({ tree: newTree, items: newItems }: { tree: TreeNode[]; items: ExportItem[] }) => {
          setTree(newTree)
          setItems(newItems)
          itemsRef.current = newItems
          if (!openTrackedRef.current) {
            openTrackedRef.current = true
            track('plugin_opened', {
              frame_count: newItems.length,
              has_frames: newItems.length > 0,
            })
          }
          log('scan-result', { frame_count: newItems.length })
          setPhase((prev) => (prev === 'exporting' ? prev : newTree.length > 0 ? 'ready' : 'empty'))
        },
      ),

      on('rename-done', () => {
        if (!zipRef.current) return
        log('rename-done → emitting start-export', { activeCount: activeCountRef.current })
        setProgress({
          current: 0,
          total: activeCountRef.current,
          stage: 'starting',
        })
        runExportStep(() => emit('start-export'))
      }),

      on(
        'frame-data',
        async ({
          index,
          total,
          path,
          format,
          pngBytes,
          platformName,
          channelName,
        }: {
          index: number
          total: number
          path: string
          format: ExportItem['format']
          pngBytes: ResizeBytes
          platformName: string
          channelName?: string
        }) => {
          const zip = zipRef.current
          if (!zip) return
          const limit = getLimit(path, format, platformName, channelName)
          setProgress({
            current: index + 1,
            total,
            stage: 'processing',
            path,
          })
          log('frame-data', { index, total, path, format, limitBytes: limit })
          try {
            const blob = await resizeProcessor.frame(pngBytes, format, limit)
            if (zip !== zipRef.current) return
            const zPath = resolvePath(path)
            zip.file(zPath, blob)
            exportedFilesRef.current.push(zPath)
          } catch (e) {
            if (zip !== zipRef.current) return
            error('convertFrame failed', { path, format, error: String(e) })
            track('export_error', { format, error: String(e) })
          }
          if (zip === zipRef.current) {
            runExportStep(() => emit('request-frame', { index: index + 1 }))
          }
        },
      ),

      on(
        'gif-data',
        async ({
          index,
          total,
          path,
          frames,
          width,
          height,
          platformName,
          channelName,
        }: {
          index: number
          total: number
          path: string
          frames: ResizeBytes[]
          width: number
          height: number
          platformName: string
          channelName?: string
        }) => {
          const zip = zipRef.current
          if (!zip) return
          const limit = getLimit(path, 'gif', platformName, channelName)
          const channel = exportItemChannel({ path, channelName })
          const overrides = gifDelayOverridesRef.current
          const seconds =
            [
              overrides[path],
              overrides[exportTargetKey({ format: 'gif', channelName: channel, platformName })],
              overrides[channelLimitKey('gif', channel)],
              gifDelayRef.current,
            ]
              .map(Number)
              .find((value) => Number.isFinite(value) && value > 0) ?? 3
          const delay = Math.round(seconds * 1000)
          setProgress({
            current: index + 1,
            total,
            stage: 'assemblingGif',
            path,
          })
          log('gif-data', { index, total, path, limitBytes: limit })
          try {
            const blob = await resizeProcessor.gif(frames, width, height, delay, limit)
            if (zip !== zipRef.current) return
            if (limit !== null && blob.size > limit) throw new RangeError('GIF exceeds byte limit')
            const zPath = resolvePath(path)
            zip.file(zPath, blob)
            exportedFilesRef.current.push(zPath)
          } catch (e) {
            if (zip !== zipRef.current) return
            gifFailuresRef.current.push({
              path,
              overLimit: e instanceof RangeError && limit !== null,
            })
            error('assembleGif failed', { path, error: String(e) })
            track('export_error', { format: 'gif', error: String(e) })
          }
          if (zip === zipRef.current) {
            runExportStep(() => emit('request-frame', { index: index + 1 }))
          }
        },
      ),

      on('export-complete', () => {
        const zip = zipRef.current
        if (!zip) return
        runExportStep(() => {
          resizeProcessor.stop()
          if (gifFailuresRef.current.length && !exportedFilesRef.current.length) {
            zipRef.current = null
            setPhase('ready')
            return
          }
          setProgress((previous) => ({
            current: previous.current,
            total: previous.total,
            stage: 'creatingZip',
          }))
          const previewHtml = buildPreviewHtml(exportedFilesRef.current)
          zip.file('preview.html', previewHtml)
          zip.generateAsync({ type: 'blob' }).then((blob) => {
            if (zip !== zipRef.current) return
            const filter = exportFilterRef.current
            const archive = {
              blob,
              name: archiveName(filter),
              sizeKb: Number((blob.size / BYTES_PER_KILOBYTE).toFixed(2)),
              count: exportedFilesRef.current.length,
              filter,
              completedAt: Date.now(),
            }
            setCurrentArchive(archive)
            setExportHistory((previous) => [archive, ...previous])
            setPhase('done')
            track('export_completed', {
              frame_count: activeCountRef.current,
              duration_ms: Date.now() - exportStartTimeRef.current,
              zip_size_mb: Number((blob.size / 1024 / 1024).toFixed(2)),
            })
          })
        })
      }),

      on(
        'code-log',
        ({
          level,
          message,
          data,
        }: {
          level: 'log' | 'warn' | 'error' | 'info'
          message: string
          data?: unknown
        }) => {
          fromCodeThread(level, message, data)
        },
      ),
    ]

    // Request initial scan now that the listeners are registered
    emit('scan')
    return () => {
      zipRef.current = null
      resizeProcessor.stop()
      offs.forEach((off) => off())
    }
  }, [])

  /** Clears the search input and triggers a fresh page scan. */
  function handleRescan() {
    gifFailuresRef.current = []
    setSearch('')
    setCurrentArchive(null)
    emit('scan')
  }

  /**
   * Applies a platform or format checkbox change without affecting size limits.
   * @param keys
   * @param selected
   */
  function changeExportSelection(keys: string[], selected: boolean): void {
    setExcludedTargets((previous) => {
      const next = new Set(previous)
      for (const key of keys) {
        if (selected) next.delete(key)
        else next.add(key)
      }
      return next
    })
    setPhase((previous) => (previous === 'done' ? 'ready' : previous))
  }

  const selectedCount = useMemo(
    () =>
      items.filter(
        (item) =>
          !excludedTargets.has(exportTargetKey({ ...item, channelName: exportItemChannel(item) })),
      ).length,
    [items, excludedTargets],
  )

  /**
   * Starts the export pipeline: renames frames, then triggers sequential frame processing.
   * @param filter - Optional format/platform filter to export a subset of frames.
   * @param filter.format
   * @param filter.platform
   * @param targets - Exact format/channel/platform targets selected by the platform checkboxes.
   */
  function handleExport(filter?: ExportFilter, targets?: ExportTarget[]) {
    log('handleExport called', { filter })
    const activeCount = targets
      ? selectedCount
      : items.filter(
          (item) =>
            (!filter?.format || item.format === filter.format) &&
            (!filter?.platform || item.platformName === filter.platform),
        ).length
    if (activeCount === 0) return
    activeCountRef.current = activeCount
    exportFilterRef.current = filter ?? null
    zipRef.current = new JSZip()
    exportedFilesRef.current = []
    gifFailuresRef.current = []
    exportStartTimeRef.current = Date.now()
    setCurrentArchive(null)
    setPhase('exporting')
    setProgress({
      current: 0,
      total: activeCount,
      stage: 'renamingFrames',
    })
    track('export_started', { frame_count: activeCount })
    emit(
      'rename-frames',
      targets ? { targets } : { filterFormat: filter?.format, filterPlatform: filter?.platform },
    )
  }

  /**
   * Queues the next step while paused, otherwise runs it immediately.
   * @param step
   */
  function runExportStep(step: () => void): void {
    if (pausedRef.current) pendingStepRef.current = step
    else step()
  }

  /** Pauses between export steps or runs the pending step on resume. */
  function togglePause(): void {
    if (phase !== 'exporting' || progress.stage === 'creatingZip') return
    const paused = !pausedRef.current
    pausedRef.current = paused
    setIsPaused(paused)
    if (!paused) {
      const step = pendingStepRef.current
      pendingStepRef.current = null
      step?.()
    }
  }

  /** Cancels the pending Figma export and discards its unfinished ZIP. */
  function handleCancel() {
    track('export_cancelled', {
      frame_count: activeCountRef.current,
      completed: progress.current,
      duration_ms: Date.now() - exportStartTimeRef.current,
    })
    zipRef.current = null
    resizeProcessor.stop()
    gifFailuresRef.current = []
    pendingStepRef.current = null
    pausedRef.current = false
    setIsPaused(false)
    emit('cancel-export')
    setPhase('ready')
    setProgress({ current: 0, total: 0, stage: 'idle' })
  }

  /** Downloads the current ZIP from the export footer. */
  function handleDownload() {
    if (currentArchive) downloadArchive(currentArchive)
  }

  const filteredTree = useMemo(() => filterTree(tree, search), [tree, search])
  const flatRows = useMemo(() => flattenToRows(tree), [tree])
  const filteredFlatRows = useMemo(() => filterFlatRows(flatRows, search), [flatRows, search])

  const formatChannels = useMemo(() => {
    const map = new Map<ExportItem['format'], Map<string, Set<string>>>()
    for (const item of items) {
      const channel = exportItemChannel(item)
      if (!map.has(item.format)) map.set(item.format, new Map())
      const channels = map.get(item.format)!
      if (!channels.has(channel)) channels.set(channel, new Set())
      channels.get(channel)!.add(item.platformName)
    }
    return (['jpg', 'png', 'webp', 'gif'] as const)
      .filter((format) => map.has(format))
      .map((format) => ({
        format,
        channels: Array.from(map.get(format)!, ([name, platforms]) => ({
          name,
          platforms: [...platforms],
        })),
      }))
  }, [items])

  /** Starts one ZIP export for the current selection and retains archive labels. */
  function handleSelectedExport(): void {
    const targets = formatChannels
      .flatMap(({ format, channels }) =>
        channels.flatMap(({ name: channelName, platforms }) =>
          platforms.map((platformName) => ({ format, channelName, platformName })),
        ),
      )
      .filter((target) => !excludedTargets.has(exportTargetKey(target)))
    const first = targets[0]
    if (!first) return
    if (selectedCount === items.length) {
      handleExport(undefined, targets)
      return
    }
    const format = targets.every((target) => target.format === first.format)
      ? first.format
      : undefined
    const platform =
      targets.length === 1 &&
      formatChannels
        .find((group) => group.format === format)
        ?.channels.flatMap(({ platforms }) => platforms).length !== 1
        ? first.platformName
        : undefined
    handleExport({ format, platform }, targets)
  }

  const hasGif = items.some((i) => i.format === 'gif')
  const progressPct = progress.total > 0 ? (progress.current / progress.total) * 100 : 0
  const progressText =
    'path' in progress
      ? messages[progress.stage]({
          index: progress.current - 1,
          total: progress.total,
          path: progress.path,
        })
      : progress.stage === 'idle'
        ? ''
        : strings.export[progress.stage]
  const isExporting = phase === 'exporting'

  return {
    // State
    phase,
    tree,
    items,
    platformSizes,
    setPlatformSizes,
    excludedTargets,
    selectedCount,
    frameSizes,
    setFrameSizes,
    gifDelay,
    setGifDelay,
    gifDelayOverrides,
    setGifDelayOverrides,
    progress: { current: progress.current, total: progress.total, text: progressText },
    zipBlob: currentArchive?.blob ?? null,
    zipSizeKb: currentArchive?.sizeKb ?? 0,
    exportedCount: currentArchive?.count ?? 0,
    exportHistory,
    gifFailures: gifFailuresRef.current,
    exportedFilter: currentArchive?.filter ?? null,
    search,
    setSearch,
    resizeLimitsView,
    setResizeLimitsView,
    resizeBtnHovered,
    setResizeBtnHovered,
    resizeBtnPressed,
    setResizeBtnPressed,
    // Derived
    filteredTree,
    flatRows,
    filteredFlatRows,
    formatChannels,
    hasGif,
    progressPct,
    isExporting,
    isPaused,
    canPause: progress.stage !== 'creatingZip',
    // Handlers
    handleRescan,
    handleExport,
    handleSelectedExport,
    changeExportSelection,
    handleCancel,
    togglePause,
    handleDownload,
    downloadArchive,
  }
}
