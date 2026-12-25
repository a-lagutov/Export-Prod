import JSZip from 'jszip'
import { decodeFrames } from 'modern-gif'
import type { ScenarioId } from './scenarios'

/** Export settings scenario covered by this fixture. */
type SettingsScenario = Extract<
  ScenarioId,
  'edit-size-limits' | 'export-one-platform' | 'configure-gif-delay'
>

/** Exported image and its expected metadata. */
interface ImageFile {
  path: string
  width: number
  height: number
  format: string
}

/** UI operations used to verify export settings. */
interface ExportSettingsDriver<Image extends ImageFile> {
  assert(condition: unknown, message: string): asserts condition
  findVisible<ElementType extends HTMLElement>(
    selector: string,
    label?: string | RegExp,
  ): ElementType | undefined
  waitFor<Result>(
    description: string,
    read: () => Result | undefined | false,
    timeout?: number,
  ): Promise<Result>
  enabledButton(label: string | RegExp): HTMLButtonElement | undefined
  typeText(input: HTMLInputElement, value: string): void
  captureDownload(button: HTMLButtonElement, expectedName: string): Blob
  verifyZip(blob: Blob, images: readonly Image[]): Promise<void>
  expectedImages: readonly Image[]
  setAlternatePlatform(enabled: boolean): Promise<{ ok: boolean }>
  pass(scenario: SettingsScenario): void
}

const NUMERIC_FIELD = 'input[placeholder="0"]'
const EXPORT_TIMEOUT_MS = 45_000

/** Checks persistent limit edits, platform filtering and the configured GIF frame delay. */
export async function verifyExportSettings<Image extends ImageFile>(
  driver: ExportSettingsDriver<Image>,
): Promise<void> {
  const {
    findVisible,
    waitFor,
    enabledButton,
    typeText,
    captureDownload,
    verifyZip,
    expectedImages,
  } = driver

  /** Clears the completed archive and waits for the next export to become available. */
  async function clearExport(expectedLabel = 'Экспорт · 5 файлов'): Promise<void> {
    const clear = await waitFor('очистку результата', () => findVisible('span', 'Очистить экспорт'))
    clear.click()
    await waitFor('готовность к новому экспорту', () => enabledButton(expectedLabel))
  }

  /** Finds a platform export button by its visible tooltip. */
  function platformButton(format: string): HTMLButtonElement | undefined {
    return findVisible<HTMLButtonElement>(`button[title="Экспортировать ${format} / Web"]`)
  }

  /** Lets the controlled value render before focus leaves the input. */
  async function edit(input: HTMLInputElement, value: string): Promise<void> {
    typeText(input, value)
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0))
    input.blur()
  }

  /** Opens the JPG resize row and returns only its numeric field. */
  async function openJpgResize(): Promise<HTMLInputElement> {
    const resizes = await waitFor('раздел «Ресайзы»', () => enabledButton(/^Ресайзы\s*5 файлов ›$/))
    resizes.click()
    return waitFor(
      'поле лимита ресайза 88×56',
      () =>
        findVisible('span', '88x56')?.parentElement?.parentElement?.querySelector<HTMLInputElement>(
          NUMERIC_FIELD,
        ) ?? undefined,
    )
  }

  /** Returns from the resize editor to the main export screen. */
  async function closeResizes(): Promise<void> {
    const back = await waitFor('возврат из лимитов', () =>
      findVisible('span', 'Лимиты по ресайзам'),
    )
    back.click()
    await waitFor('основной экран экспорта', () => enabledButton('Экспорт · 5 файлов'))
  }

  if (!(await driver.setAlternatePlatform(true)).ok) {
    throw new Error('Не удалось создать второй JPG на другой площадке')
  }
  await clearExport('Экспорт · 6 файлов')
  await waitFor('вторую площадку JPG', () =>
    findVisible('button[title="Экспортировать JPG / Partner"]'),
  )
  const jpgPlatform = await waitFor('экспорт JPG / Web', () => platformButton('JPG'))
  jpgPlatform.click()
  const jpgDownload = await waitFor(
    'ZIP выбранной площадки',
    () => enabledButton(/^Скачать ZIP Web · [\d.]+ МБ · 1 файл$/),
    EXPORT_TIMEOUT_MS,
  )
  await verifyZip(
    captureDownload(jpgDownload, 'export-prod-jpg-web.zip'),
    expectedImages.filter(({ format }) => format === 'jpeg'),
  )
  driver.pass('export-one-platform')

  if (!(await driver.setAlternatePlatform(false)).ok) {
    throw new Error('Не удалось убрать тестовую площадку Partner')
  }
  await clearExport()
  /** Finds the current field because leaving the main screen unmounts the row. */
  function findPlatformLimit(): HTMLInputElement | undefined {
    return (
      platformButton('JPG')
        ?.closest('.limit-row')
        ?.querySelector<HTMLInputElement>(NUMERIC_FIELD) ?? undefined
    )
  }

  const platformLimit = await waitFor('лимит JPG / Web', findPlatformLimit)
  await edit(platformLimit, '1.2')
  await edit(await openJpgResize(), '0.8')
  await closeResizes()
  const frameLimit = await openJpgResize()
  await waitFor('сохранённый лимит ресайза', () => frameLimit.value === '0.8')
  await edit(frameLimit, '-1')
  await waitFor('сброс отрицательного лимита', () => frameLimit.value === '')
  await closeResizes()
  const savedPlatformLimit = await waitFor('сохранённый лимит JPG / Web', () => {
    const field = findPlatformLimit()
    return field?.value === '1.2' ? field : undefined
  })
  await edit(savedPlatformLimit, '')
  driver.pass('edit-size-limits')

  const gifDelay = await waitFor(
    'поле «Задержка GIF»',
    () =>
      findVisible('div', 'Задержка GIF')
        ?.closest('.limit-row')
        ?.querySelector<HTMLInputElement>(NUMERIC_FIELD) ?? undefined,
  )
  await edit(gifDelay, '0.7')
  const gifPlatform = await waitFor('экспорт GIF / Web', () => platformButton('GIF'))
  gifPlatform.click()
  const gifDownload = await waitFor(
    'ZIP с GIF',
    () => enabledButton(/^Скачать ZIP Web · [\d.]+ МБ · 1 файл$/),
    EXPORT_TIMEOUT_MS,
  )
  const gifImages = expectedImages.filter(({ format }) => format === 'gif')
  const gifImage = gifImages[0]
  if (!gifImage) throw new Error('В тестовых данных нет GIF')
  const blob = captureDownload(gifDownload, 'export-prod-gif-web.zip')
  await verifyZip(blob, gifImages)
  const archive = await JSZip.loadAsync(await blob.arrayBuffer())
  const bytes = await archive.file(gifImage.path)?.async('arraybuffer')
  if (!bytes) throw new Error('В ZIP нет GIF для проверки задержки')
  if (!decodeFrames(bytes).every(({ delay }) => delay === 700)) {
    throw new Error('Задержка каждого кадра GIF должна быть 700 мс')
  }
  driver.pass('configure-gif-delay')
}
