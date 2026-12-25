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
  exportCheckbox(label: string): HTMLInputElement | undefined
  selectExportPlatforms(labels?: readonly string[]): Promise<void>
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
    exportCheckbox,
    selectExportPlatforms,
    typeText,
    captureDownload,
    verifyZip,
    expectedImages,
  } = driver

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

  driver.assert(
    exportCheckbox('JPG / Digital / Web')?.checked && exportCheckbox('PNG / Digital / Web')?.checked === false,
    'После экспорта выбор площадок должен сохраняться',
  )
  if (!(await driver.setAlternatePlatform(true)).ok) {
    throw new Error('Не удалось создать второй JPG на другой площадке')
  }
  await waitFor('вторую площадку JPG', () => exportCheckbox('JPG / Digital / Partner'))
  await selectExportPlatforms(['JPG / Digital / Web'])
  const jpgPlatformExport = await waitFor('кнопку «Экспорт · 1 файл»', () =>
    enabledButton('Экспорт · 1 файл'),
  )
  jpgPlatformExport.click()
  const jpgDownload = await waitFor(
    'ZIP выбранной площадки',
    () => enabledButton(/^Скачать ZIP Web · [\d.]+ КБ · 1 файл$/),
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
  await waitFor('удаление площадки Partner', () => !exportCheckbox('JPG / Digital / Partner'))
  await selectExportPlatforms()
  await waitFor('кнопку «Экспорт · 5 файлов»', () => enabledButton('Экспорт · 5 файлов'))
  /** Finds the current field because leaving the main screen unmounts the row. */
  function findPlatformLimit(): HTMLInputElement | undefined {
    return (
      exportCheckbox('JPG / Digital / Web')
        ?.closest('.limit-row')
        ?.querySelector<HTMLInputElement>(NUMERIC_FIELD) ?? undefined
    )
  }

  const platformLimit = await waitFor('лимит JPG / Web', findPlatformLimit)
  await edit(platformLimit, '1200')
  await edit(await openJpgResize(), '800')
  await closeResizes()
  const frameLimit = await openJpgResize()
  await waitFor('сохранённый лимит ресайза', () => frameLimit.value === '800')
  await edit(frameLimit, '-1')
  await waitFor('сброс отрицательного лимита', () => frameLimit.value === '')
  await closeResizes()
  const savedPlatformLimit = await waitFor('сохранённый лимит JPG / Web', () => {
    const field = findPlatformLimit()
    return field?.value === '1200' ? field : undefined
  })
  await edit(savedPlatformLimit, '')
  driver.pass('edit-size-limits')

  const gifDelay = await waitFor(
    'поле «Задержка GIF»',
    () =>
      exportCheckbox('GIF')
        ?.closest('.limit-row')
        ?.querySelector('.gif-delay-field')
        ?.querySelector<HTMLInputElement>(NUMERIC_FIELD) ?? undefined,
  )
  await edit(gifDelay, '0.7')
  await selectExportPlatforms(['GIF / Digital / Web'])
  const gifExport = await waitFor('кнопку «Экспорт · 1 файл»', () =>
    enabledButton('Экспорт · 1 файл'),
  )
  gifExport.click()
  const gifDownload = await waitFor(
    'ZIP с GIF',
    () => enabledButton(/^Скачать ZIP GIF · [\d.]+ КБ · 1 файл$/),
    EXPORT_TIMEOUT_MS,
  )
  const gifImages = expectedImages.filter(({ format }) => format === 'gif')
  const gifImage = gifImages[0]
  if (!gifImage) throw new Error('В тестовых данных нет GIF')
  const blob = captureDownload(gifDownload, 'export-prod-gif.zip')
  await verifyZip(blob, gifImages)
  const archive = await JSZip.loadAsync(await blob.arrayBuffer())
  const bytes = await archive.file(gifImage.path)?.async('arraybuffer')
  if (!bytes) throw new Error('В ZIP нет GIF для проверки задержки')
  if (!decodeFrames(bytes).every(({ delay }) => delay === 700)) {
    throw new Error('Задержка каждого кадра GIF должна быть 700 мс')
  }
  await selectExportPlatforms()
  driver.pass('configure-gif-delay')
}
