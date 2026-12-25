import { useState } from 'preact/hooks'
import {
  Button,
  IconButton,
  IconNavigateBack24,
  IconPause24,
  IconPlay24,
  IconRestart24,
  IconStop24,
  IconVersionHistorySmall24,
  Muted,
  VerticalSpace,
} from '@create-figma-plugin/ui'
import type { useExport } from '../../../features/export-frames/model/useExport'
import { ResizeLimitsScreen } from '../../../widgets/resize-limits/ui/ResizeLimitsScreen'
import { SetupGuide } from '../../../features/export-frames/ui/SetupGuide'
import { ResizeLimitsButton } from '../../../widgets/resize-limits/ui/components/ResizeLimitsButton'
import { PlatformLimitsSection } from '../../../widgets/platform-limits/ui/PlatformLimitsSection'
import { ProgressBar } from '../../../shared/ui/ProgressBar'
import { useI18n } from '../../../shared/i18n/useI18n'

/**
 * Export tab root component. Renders the export controls, resize limits, or session export history.
 * @param props - Export tab inputs.
 * @param props.exportState - Current export state and actions.
 * @param props.flatSections - Whether the flat section guide applies.
 * @returns Export tab content.
 */
export function ExportPage({
  exportState,
  flatSections,
}: {
  exportState: ReturnType<typeof useExport>
  flatSections: boolean
}) {
  const { strings, plurals, language } = useI18n()
  const [screen, setScreen] = useState<'main' | 'resize-limits' | 'history'>('main')

  const {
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
    progress,
    zipBlob,
    zipSizeKb,
    exportedCount,
    exportHistory,
    gifFailures,
    exportedFilter,
    search,
    setSearch,
    resizeLimitsView,
    setResizeLimitsView,
    resizeBtnHovered,
    setResizeBtnHovered,
    resizeBtnPressed,
    setResizeBtnPressed,
    formatChannels,
    progressPct,
    isExporting,
    isPaused,
    canPause,
    handleRescan,
    handleSelectedExport,
    changeExportSelection,
    handleCancel,
    togglePause,
    handleDownload,
    downloadArchive,
  } = exportState

  const gifDelays = {
    values: gifDelayOverrides,
    onChange: (key: string, value: string) =>
      setGifDelayOverrides((prev) => ({ ...prev, [key]: value })),
  }

  const historyButton = (
    <Button
      secondary
      fullWidth
      class="export-icon-button"
      aria-label={strings.export.history}
      data-tooltip={strings.export.history}
      onClick={() => setScreen('history')}
    >
      <IconVersionHistorySmall24 />
    </Button>
  )

  if (screen === 'history') {
    const dateFormat = new Intl.DateTimeFormat(language, {
      dateStyle: 'short',
      timeStyle: 'short',
    })
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
        <header style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 12px' }}>
          <IconButton
            aria-label={strings.export.historyBack}
            data-tooltip={strings.export.historyBack}
            onClick={() => setScreen('main')}
          >
            <IconNavigateBack24 />
          </IconButton>
          <h2 style={{ fontSize: 13, margin: 0 }}>{strings.export.history}</h2>
        </header>
        <div style={{ overflowY: 'auto', padding: 12, display: 'grid', gap: 8 }}>
          {exportHistory.length === 0 && <Muted>{strings.export.historyEmpty}</Muted>}
          {exportHistory.map((archive, index) => (
            <div key={exportHistory.length - index}>
              <Button fullWidth secondary onClick={() => downloadArchive(archive)}>
                {archive.name}
              </Button>
              <div style={{ marginTop: 4 }}>
                <Muted>
                  {dateFormat.format(archive.completedAt)} · {archive.sizeKb}{' '}
                  {strings.limits.kilobytes} · {plurals.files(archive.count)}
                </Muted>
              </div>
            </div>
          ))}
        </div>
      </div>
    )
  }

  // ── Loading state ──────────────────────────────────────────────────────────
  if (phase === 'loading') {
    return (
      <div style={{ padding: 16, textAlign: 'center' }}>
        <VerticalSpace space="large" />
        <Muted>{strings.export.scanning}</Muted>
      </div>
    )
  }

  // ── Empty state — show guide ──────────────────────────────────────────────
  if (phase === 'empty') {
    return (
      <div style={{ padding: 12, flex: 1, minHeight: 0, overflowY: 'auto' }}>
        <SetupGuide flatSections={flatSections} />
        <VerticalSpace space="small" />
        <Button fullWidth onClick={handleRescan}>
          {strings.export.rescan}
        </Button>
      </div>
    )
  }

  // ── Resize limits screen ───────────────────────────────────────────────────
  if (screen === 'resize-limits') {
    return (
      <ResizeLimitsScreen
        tree={tree}
        frameSizes={frameSizes}
        gifDelays={gifDelays}
        onFrameSizeChange={(key, val) => setFrameSizes((prev) => ({ ...prev, [key]: val }))}
        search={search}
        onSearch={setSearch}
        resizeLimitsView={resizeLimitsView}
        setResizeLimitsView={setResizeLimitsView}
        onBack={() => setScreen('main')}
      />
    )
  }

  // ── Main UI ────────────────────────────────────────────────────────────────
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 12,
      }}
    >
      <style>{`
        .export-btn-wrap { display: grid; grid-template-columns: 42px minmax(0, 1fr); gap: 8px; }
        .export-btn-wrap button { padding: 12px 16px !important; font-size: 13px !important; height: auto !important; min-height: 42px; }
        .export-btn-wrap.has-restart { grid-template-columns: 42px minmax(0, 1fr) 42px; }
        .export-btn-wrap button.export-icon-button { display: grid; place-items: center; padding: 0 !important; }
      `}</style>
      <div style={{ flex: 1, overflowY: 'auto', minHeight: 0, padding: 12 }}>
        {/* Resize limits button */}
        <ResizeLimitsButton
          count={items.length}
          hovered={resizeBtnHovered}
          pressed={resizeBtnPressed}
          onClick={() => setScreen('resize-limits')}
          onMouseEnter={() => setResizeBtnHovered(true)}
          onMouseLeave={() => {
            setResizeBtnHovered(false)
            setResizeBtnPressed(false)
          }}
          onMouseDown={() => setResizeBtnPressed(true)}
          onMouseUp={() => setResizeBtnPressed(false)}
        />

        {/* Platform limits */}
        {formatChannels.length > 0 && (
          <PlatformLimitsSection
            formatChannels={formatChannels}
            platformSizes={platformSizes}
            gifDelay={gifDelay}
            gifDelays={gifDelays}
            onGifDelayChange={setGifDelay}
            isExporting={isExporting}
            onChange={(key, v) => setPlatformSizes((prev) => ({ ...prev, [key]: v }))}
            excludedTargets={excludedTargets}
            onSelectionChange={changeExportSelection}
          />
        )}
      </div>

      {!isExporting && gifFailures.length > 0 && (
        <div
          role="alert"
          style={{
            padding: '4px 12px',
            maxHeight: '25%',
            overflowY: 'auto',
            overflowWrap: 'anywhere',
            color: 'var(--figma-color-text-danger)',
          }}
        >
          {gifFailures.map(({ path, overLimit }) => (
            <div key={path}>
              {overLimit ? strings.export.gifOverLimit : strings.export.gifFailed}: {path}
            </div>
          ))}
        </div>
      )}

      {/* Export button */}
      {!isExporting && phase !== 'done' && (
        <div
          style={{
            padding: '12px 16px 16px',
            background: 'var(--figma-color-bg)',
            borderTop: '1px solid var(--figma-color-border)',
          }}
        >
          <div class="export-btn-wrap">
            {historyButton}
            <Button fullWidth disabled={selectedCount === 0} onClick={handleSelectedExport}>
              {plurals.exportFiles(selectedCount)}
            </Button>
          </div>
        </div>
      )}

      {/* Progress + cancel */}
      {isExporting && (
        <div
          style={{
            padding: '12px 16px 16px',
            background: 'var(--figma-color-bg)',
            borderTop: '1px solid var(--figma-color-border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ProgressBar pct={progressPct} />
            <IconButton
              aria-label={isPaused ? strings.export.resume : strings.export.pause}
              data-tooltip={isPaused ? strings.export.resume : strings.export.pause}
              disabled={!canPause}
              style={{ color: 'var(--figma-color-icon-secondary)' }}
              onClick={togglePause}
            >
              {isPaused ? <IconPlay24 /> : <IconPause24 />}
            </IconButton>
            <IconButton
              aria-label={strings.export.stop}
              data-tooltip={strings.export.stop}
              style={{ color: 'var(--figma-color-icon-danger)' }}
              onClick={handleCancel}
            >
              <IconStop24 />
            </IconButton>
          </div>
          <VerticalSpace space="extraSmall" />
          <Muted>{isPaused ? strings.export.paused : progress.text}</Muted>
        </div>
      )}

      {/* Download */}
      {phase === 'done' && zipBlob && (
        <div
          style={{
            padding: '12px 16px 16px',
            background: 'var(--figma-color-bg)',
            borderTop: '1px solid var(--figma-color-border)',
          }}
        >
          <div class="export-btn-wrap has-restart">
            {historyButton}
            <Button fullWidth onClick={handleDownload}>
              {strings.export.downloadZip}
              {exportedFilter?.platform
                ? ` ${exportedFilter.platform}`
                : exportedFilter?.format
                  ? ` ${exportedFilter.format.toUpperCase()}`
                  : ''}{' '}
              · {zipSizeKb} {strings.limits.kilobytes} · {plurals.files(exportedCount)}
            </Button>
            <Button
              secondary
              fullWidth
              class="export-icon-button"
              aria-label={strings.export.restart}
              data-tooltip={strings.export.restart}
              disabled={selectedCount === 0}
              onClick={handleSelectedExport}
            >
              <IconRestart24 />
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
