import JSZip from 'jszip'

const FRAME_COUNT = 128
const SCAN_BUDGET_MS = 10_000
const EXPORT_BUDGET_MS = 120_000

/** UI and host operations used to measure export performance. */
interface PerformanceDriver {
  requestHost<Result>(event: string, reply: string): Promise<Result>
  waitFor<Result>(
    description: string,
    read: () => Result | undefined | false,
    timeout?: number,
  ): Promise<Result>
  enabledButton(label: string | RegExp): HTMLButtonElement | undefined
  captureDownload(button: HTMLButtonElement, expectedName: string): Blob
}

/** Measures full-plugin scan and export latency separately from fixture creation. */
export async function verifyPerformance(
  driver: PerformanceDriver,
  record: (line: string) => void,
): Promise<void> {
  const fixture = await driver.requestHost<{ paths?: string[]; error?: string }>(
    'figma-ui-test:performance-fixture',
    'figma-ui-test:performance-fixture-result',
  )
  if (!fixture.paths || fixture.paths.length !== FRAME_COUNT) {
    throw new Error(fixture.error ?? `В нагрузочной странице должно быть ${FRAME_COUNT} фреймов`)
  }

  const scanStartedAt = performance.now()
  const scan = await driver.requestHost<{ items: unknown[] }>('scan', 'scan-result')
  const scanMs = performance.now() - scanStartedAt
  if (scan.items.length !== FRAME_COUNT || scanMs > SCAN_BUDGET_MS) {
    throw new Error(
      `Сканирование: ${scan.items.length}/${FRAME_COUNT} фреймов, ${Math.round(scanMs)} мс`,
    )
  }
  record(
    `Нагрузка · сканирование ${FRAME_COUNT} фреймов: ${Math.round(scanMs)} мс, бюджет ${SCAN_BUDGET_MS} мс`,
  )

  const start = await driver.waitFor('экспорт нагрузочной страницы', () =>
    driver.enabledButton(`Экспорт · ${FRAME_COUNT} файлов`),
  )
  const exportStartedAt = performance.now()
  start.click()
  const download = await driver.waitFor(
    'ZIP нагрузочной страницы',
    () => driver.enabledButton(/^Скачать ZIP · [\d.]+ КБ · 128 файлов$/),
    EXPORT_BUDGET_MS,
  )
  const exportMs = performance.now() - exportStartedAt
  if (exportMs > EXPORT_BUDGET_MS) {
    throw new Error(`Экспорт занял ${Math.round(exportMs)} мс при бюджете ${EXPORT_BUDGET_MS} мс`)
  }
  const zipBlob = driver.captureDownload(download, 'export-prod.zip')
  const archive = await JSZip.loadAsync(await zipBlob.arrayBuffer(), { checkCRC32: true })
  const actualPaths = Object.values(archive.files)
    .filter((file) => !file.dir)
    .map((file) => file.name)
    .sort()
  const expectedPaths = ['preview.html', ...fixture.paths].sort()
  if (actualPaths.join('\n') !== expectedPaths.join('\n')) {
    throw new Error(
      `ZIP нагрузочной страницы содержит неожиданный набор файлов (${actualPaths.length})`,
    )
  }
  for (const path of fixture.paths) {
    const bytes = await archive.file(path)?.async('uint8array')
    const header = bytes && new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (
      !header ||
      header.byteLength < 24 ||
      header.getUint32(0) !== 0x89504e47 ||
      header.getUint32(4) !== 0x0d0a1a0a
    ) {
      throw new Error(`Нагрузочный экспорт не создал ожидаемый PNG: ${path}`)
    }
  }
  record(
    `Нагрузка · экспорт ${FRAME_COUNT} PNG и сборка ZIP: ${Math.round(exportMs)} мс, ` +
      `бюджет ${EXPORT_BUDGET_MS} мс, ZIP ${zipBlob.size} байт`,
  )
}
