import '../../src/app/index'
import { emit, on } from '@create-figma-plugin/utilities'
import JSZip from 'jszip'
import { decodeFrames } from 'modern-gif'
import { verifyExportSettings } from './export-settings'
import { verifyPerformance } from './performance'
import { createCoverage } from './scenarios'

declare const __FIGMA_UI_TEST_REPORT_URL__: string
declare const __FIGMA_UI_TEST_DESKTOP_EXTRAS__: boolean

const UI_ROOT = '#create-figma-plugin'
const UI_TIMEOUT_MS = 12_000
const EXPORT_TIMEOUT_MS = 45_000
const PLACEMENT_PATH = 'PNG/Digital/Web/E2E Placement'
const PLACEMENT_SUCCESS = '1 фрейм помещён в PNG / Digital / Web / E2E Placement'
const PLACE_BUTTON = 'Поместить 1 фрейм в секции'
const SEARCH_FIELD = 'input[placeholder="Поиск по размеру, формату, названию..."]'
const EXPECTED_IMAGES = [
  { path: 'Digital/Web/E2E Export/120x80.png', width: 120, height: 80, format: 'png' },
  { path: 'Digital/Web/E2E Placement/96x64.png', width: 96, height: 64, format: 'png' },
  { path: 'Digital/Web/E2E JPG/88x56.jpg', width: 88, height: 56, format: 'jpeg' },
  { path: 'Digital/Web/E2E WebP/104x72.webp', width: 104, height: 72, format: 'webp' },
  { path: 'Digital/Web/E2E GIF/64x48.gif', width: 64, height: 48, format: 'gif' },
] as const

/** Image entry expected in the exported archive. */
type ExpectedImage = (typeof EXPECTED_IMAGES)[number]

/** Fails the current test step with the expected user-visible behavior. */
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

/** Finds a rendered element in the actual plugin UI, including when other tabs stay mounted. */
function findVisible<ElementType extends HTMLElement>(
  selector: string,
  label?: string | RegExp,
): ElementType | undefined {
  return Array.from(document.querySelectorAll<ElementType>(`${UI_ROOT} ${selector}`)).find(
    (element) => {
      if (
        element.getClientRects().length === 0 ||
        getComputedStyle(element).visibility !== 'visible'
      ) {
        return false
      }
      const text = element.textContent?.trim() ?? ''
      return label === undefined || (typeof label === 'string' ? text === label : label.test(text))
    },
  )
}

/** Waits for an observable UI state and reports which condition timed out. */
async function waitFor<Result>(
  description: string,
  read: () => Result | undefined | false,
  timeout = UI_TIMEOUT_MS,
): Promise<Result> {
  const deadline = performance.now() + timeout
  do {
    const result = read()
    if (result !== undefined && result !== false) return result
    await new Promise<void>((resolve) => window.setTimeout(resolve, 50))
  } while (performance.now() < deadline)
  throw new Error(`Не дождались: ${description}`)
}

/** Subscribes before triggering a UI action and removes the listener on completion or timeout. */
function waitForMessage<Result>(reply: string, action: () => void): Promise<Result> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      stopListening()
      reject(new Error(`Figma не прислала ${reply}`))
    }, UI_TIMEOUT_MS)
    const stopListening = on(reply, (result: Result) => {
      window.clearTimeout(timer)
      stopListening()
      resolve(result)
    })
    try {
      action()
    } catch (error) {
      window.clearTimeout(timer)
      stopListening()
      reject(error)
    }
  })
}

/** Uses test-only messages to prepare fixtures or check their geometry in the real host. */
function requestHost<Result>(event: string, reply: string, payload?: unknown): Promise<Result> {
  return waitForMessage(reply, () => emit(event, ...(payload === undefined ? [] : [payload])))
}

/** Returns the visible action only when it can be invoked. */
function enabledButton(label: string | RegExp): HTMLButtonElement | undefined {
  const button = findVisible<HTMLButtonElement>('button', label)
  return button?.disabled === false ? button : undefined
}

/** Finds a format or platform checkbox by its accessible label. */
function exportCheckbox(label: string): HTMLInputElement | undefined {
  return findVisible<HTMLInputElement>(`input[type="checkbox"][aria-label="${label}"]`)
}

/** Selects the named platforms, or all platforms when no labels are supplied. */
async function selectExportPlatforms(labels?: readonly string[]): Promise<void> {
  const platforms = Array.from(
    document.querySelectorAll<HTMLInputElement>(
      `${UI_ROOT} .platform-limit-channel > ul input[type="checkbox"]`,
    ),
  )
  assert(platforms.length > 0, 'Нет чекбоксов площадок экспорта')
  for (const platform of platforms) {
    const label = platform.getAttribute('aria-label')!
    const checked = labels?.includes(label) ?? true
    if (platform.checked === checked) continue
    assert(!platform.disabled, `Чекбокс «${label}» недоступен`)
    platform.click()
    // Let Preact render the new selection before the next click reads it.
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0))
    assert(exportCheckbox(label)?.checked === checked, `Выбор «${label}» не обновился`)
  }
}

/** Sends the same bubbling input event that updates controlled text fields. */
function typeText(input: HTMLInputElement, value: string): void {
  input.focus()
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

/** Dispatches Escape through the focused input's real keyboard handler. */
function pressEscape(input: HTMLInputElement): void {
  input.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
}

/** Captures the real download Blob and suppresses the browser's download action. */
function captureDownload(button: HTMLButtonElement, expectedName: string): Blob {
  const createObjectURL = URL.createObjectURL
  const blobs = new Map<string, Blob>()
  let download: { name: string; blob: Blob | undefined } | undefined

  /** Intercepts the anchor before its default action opens the download dialog. */
  function intercept(event: MouseEvent): void {
    const anchor = event.target
    if (!(anchor instanceof HTMLAnchorElement) || !anchor.hasAttribute('download')) return
    event.preventDefault()
    download = { name: anchor.download, blob: blobs.get(anchor.href) }
  }

  URL.createObjectURL = (object) => {
    const url = createObjectURL.call(URL, object)
    if (object instanceof Blob) blobs.set(url, object)
    return url
  }
  document.addEventListener('click', intercept, true)
  try {
    button.click()
    assert(
      download?.name === expectedName,
      `Ожидали ${expectedName}, получили ${download?.name ?? 'нет скачивания'}`,
    )
    assert(download.blob?.size, 'Приложение не создало ZIP для скачивания')
    return download.blob
  } finally {
    document.removeEventListener('click', intercept, true)
    URL.createObjectURL = createObjectURL
    for (const url of blobs.keys()) URL.revokeObjectURL(url)
  }
}

/** Verifies each expected file, preview reference, image format, and decoded dimensions. */
async function verifyZip(blob: Blob, expectedImages: readonly ExpectedImage[]): Promise<void> {
  const archive = await JSZip.loadAsync(await blob.arrayBuffer(), { checkCRC32: true })
  const actualFiles = Object.values(archive.files)
    .filter((file) => !file.dir)
    .map((file) => file.name)
    .sort()
  const expectedFiles = ['preview.html', ...expectedImages.map(({ path }) => path)].sort()
  assert(
    actualFiles.join('\n') === expectedFiles.join('\n'),
    `Файлы в ZIP: ${actualFiles.join(', ')}`,
  )

  const preview = await archive.file('preview.html')?.async('text')
  assert(preview, 'В ZIP нет preview.html')
  for (const { path, width, height, format } of expectedImages) {
    assert(preview.includes(`<img src="${path}"`), `В preview.html нет ссылки на ${path}`)
    const bytes = await archive.file(path)?.async('arraybuffer')
    assert(bytes && bytes.byteLength >= 24, `Файл ${path} пуст или слишком короткий`)
    const header = new DataView(bytes)
    // The decoder may infer the real format regardless of MIME type, so check the signature too.
    const signatures = {
      png: header.getUint32(0) === 0x89504e47 && header.getUint32(4) === 0x0d0a1a0a,
      jpeg: header.getUint16(0) === 0xffd8 && header.getUint8(2) === 0xff,
      webp: header.getUint32(0) === 0x52494646 && header.getUint32(8) === 0x57454250,
      gif: header.getUint32(0) === 0x47494638 && [0x3761, 0x3961].includes(header.getUint16(4)),
    }
    assert(signatures[format], `У файла ${path} нет сигнатуры ${format.toUpperCase()}`)
    const image = await createImageBitmap(new Blob([bytes], { type: `image/${format}` }))
    try {
      assert(
        image.width === width && image.height === height,
        `${path}: ожидали ${width}×${height}, получили ${image.width}×${image.height}`,
      )
    } finally {
      image.close()
    }
    if (format === 'gif') {
      const frames = decodeFrames(bytes)
      assert(frames.length === 2, `${path}: ожидали 2 кадра, получили ${frames.length}`)
      const center = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4
      const firstPixel = frames[0].data.subarray(center, center + 3)
      const secondPixel = frames[1].data.subarray(center, center + 3)
      assert(
        firstPixel.some((channel, index) => channel !== secondPixel[index]),
        `${path}: оба кадра содержат один и тот же цвет вместо двух слайдов`,
      )
    }
  }
}

/** Exercises searching, view switching, empty results, and reset on the resize limits screen. */
async function verifyResizeLimits(): Promise<void> {
  const resizes = await waitFor('кнопку «Ресайзы» с четырьмя файлами', () =>
    enabledButton(/^Ресайзы\s*4 файла ›$/),
  )
  resizes.click()
  const search = await waitFor('поиск на экране «Лимиты по ресайзам»', () =>
    findVisible<HTMLInputElement>(SEARCH_FIELD),
  )
  await waitFor(
    'креативы PNG и JPG в дереве',
    () => !!findVisible('span', 'E2E Export') && !!findVisible('span', 'E2E JPG'),
  )
  typeText(search, '120x80')
  await waitFor(
    'PNG-креатив после поиска по размеру',
    () => !!findVisible('span', 'E2E Export') && !findVisible('span', 'E2E JPG'),
  )

  // The view choices are icon-only. Use their radio values and verify the visible table header.
  const tableToggle = document.querySelector<HTMLInputElement>(
    `${UI_ROOT} input[type="radio"][value="table"]`,
  )
  assert(tableToggle?.labels?.[0], 'Нет переключателя табличного вида')
  tableToggle.labels[0].click()
  await waitFor(
    'табличный вид с сохранённым поиском',
    () =>
      !!findVisible('span', 'Размер') &&
      !!findVisible('span', '120x80') &&
      !findVisible('span', '88x56'),
  )
  const tableSearch = await waitFor('поиск в табличном виде', () =>
    findVisible<HTMLInputElement>(SEARCH_FIELD),
  )
  typeText(tableSearch, 'nothing-matches-this-frame')
  await waitFor('«Ничего не найдено» в табличном виде', () =>
    findVisible('span', 'Ничего не найдено'),
  ).catch((error: Error) => {
    const renderedSearch = findVisible<HTMLInputElement>(SEARCH_FIELD)
    throw new Error(
      `${error.message}. Поле: ${renderedSearch?.value ?? 'скрыто'}. Сообщение в DOM: ${
        document.querySelector(UI_ROOT)?.textContent?.includes('Ничего не найдено') ?? false
      }`,
    )
  })
  pressEscape(tableSearch)
  await waitFor(
    'сброс поиска и возврат PNG и JPG',
    () =>
      tableSearch.value === '' && !!findVisible('span', '120x80') && !!findVisible('span', '88x56'),
  )

  const back = findVisible('span', 'Лимиты по ресайзам')
  assert(back, 'Нет кнопки возврата из лимитов')
  back.click()
  await waitFor('возврат на вкладку экспорта', () => enabledButton('Экспорт · 4 файла'))
}

/** Cancels after the real code thread delivers a frame for conversion. */
async function verifyCancel(): Promise<void> {
  const start = await waitFor('кнопку нового экспорта', () => enabledButton('Экспорт · 5 файлов'))
  const root = document.querySelector(UI_ROOT)
  assert(root, 'Нет корневого элемента интерфейса')

  let cancelled = false
  let checkboxesDisabled = false
  let workAfterCancel = false
  const unexpectedWork = ['frame-data', 'gif-data', 'export-complete'].map((event) =>
    on(event, () => {
      if (cancelled) workAfterCancel = true
    }),
  )
  const observer = new MutationObserver(() => {
    const cancel = findVisible('span', 'Отмена')
    const converting = findVisible('div, span', /^(Обработка \d+\/\d+:|Сборка GIF \d+\/\d+:)/)
    if (!cancel || !converting) return
    observer.disconnect()
    checkboxesDisabled =
      exportCheckbox('JPG')?.disabled === true && exportCheckbox('JPG / Digital / Web')?.disabled === true
    cancel.click()
    cancelled = true
  })
  observer.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
  })
  try {
    start.click()
    await waitFor('отмену в момент обработки фрейма', () => cancelled)
    assert(checkboxesDisabled, 'Во время экспорта чекбоксы должны быть недоступны')
    await waitFor('возврат к кнопке экспорта после отмены', () =>
      enabledButton('Экспорт · 5 файлов'),
    )
    assert(!findVisible('span', 'Отмена'), 'Действие отмены осталось видимым')
    // The fixture's tiny frame can finish encoding after the UI returns to ready.
    await new Promise<void>((resolve) => window.setTimeout(resolve, 1_000))
    assert(!workAfterCancel, 'После отмены плагин продолжил обрабатывать очередь')
    assert(!enabledButton(/^Скачать ZIP/), 'После отмены доступен ZIP')
  } finally {
    observer.disconnect()
    unexpectedWork.forEach((unsubscribe) => unsubscribe())
  }
}

/** Verifies the empty guide and the actual host result of a rescan before populating the page. */
async function verifyEmptyRescan(): Promise<void> {
  const rescan = await waitFor('кнопку «Пересканировать» на пустой странице', () =>
    enabledButton('Пересканировать'),
  )
  assert(findVisible('div', 'Как настроить страницу'), 'Руководство для пустой страницы не видно')
  const result = await waitForMessage<{ items: unknown[] }>('scan-result', () => rescan.click())
  assert(result.items.length === 0, 'Пересканирование нашло файлы на пустой странице')
  assert(!enabledButton(/^Экспорт ·/), 'На пустой странице доступен экспорт')
  await requestHost('figma-ui-test:populate', 'figma-ui-test:populated')
  // Native documentchange may already start a rescan after the fixture was added.
  enabledButton('Пересканировать')?.click()
}

/** Opens a named placement mode by its visible segment label. */
async function choosePlacementMode(label: string): Promise<void> {
  const mode = await waitFor(`режим «${label}»`, () =>
    findVisible<HTMLLabelElement>('label', label),
  )
  mode.click()
}

/** Selects a rendered autocomplete option using the same event as pointer selection. */
async function chooseCompletion(name: string): Promise<void> {
  const option = await waitFor(`вариант автодополнения «${name}»`, () =>
    findVisible('div[style*="cursor: pointer"]', name),
  )
  option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
}

/** Uses partial input to complete several path segments and choose an existing creative. */
async function verifyPathAutocomplete(input: HTMLInputElement): Promise<void> {
  const cases = [
    { partial: 'PN', option: 'PNG', filled: 'PNG/' },
    { partial: 'PNG/Dig', option: 'PNG/Digital', filled: 'PNG/Digital/' },
    {
      partial: 'PNG/Digital/Web/E2E Ex',
      option: 'PNG/Digital/Web/E2E Export',
      filled: 'PNG/Digital/Web/E2E Export',
    },
  ]
  for (const { partial, option, filled } of cases) {
    typeText(input, partial)
    await chooseCompletion(option)
    await waitFor(`автодополненный путь «${filled}»`, () => input.value === filled)
  }
}

/** Drives selection changes via Figma and verifies the test host selected the requested frame count. */
async function selectFrames(count: 0 | 2): Promise<void> {
  const result = await requestHost<{ count: number }>(
    'figma-ui-test:select',
    'figma-ui-test:selected',
    { count },
  )
  assert(result.count === count, `Figma выделила ${result.count} фреймов вместо ${count}`)
}

/** Confirms placement by both the production response and host geometry inspection. */
async function placePair(action: HTMLElement, creative: string): Promise<void> {
  const result = await waitForMessage<{ success: boolean; message: string }>('place-result', () =>
    action.click(),
  )
  assert(
    result.success && result.message === `2 фрейма помещено в PNG / Digital / Web / ${creative}`,
    result.message,
  )
  const geometry = await requestHost<{ ok: boolean }>(
    'figma-ui-test:verify-pair',
    'figma-ui-test:pair-result',
    { creative },
  )
  assert(
    geometry.ok,
    `Два фрейма должны быть внутри ${creative} и расположены вертикально с зазором 250px`,
  )
}

/** Selects the format and completes the remaining placement fields from their dropdowns. */
async function verifyPlaceByFields(): Promise<void> {
  await choosePlacementMode('По полям')
  await choosePlacementMode('PNG')
  const fields = [
    { placeholder: 'например: 5_Context_Media', query: 'Dig', option: 'Digital' },
    { placeholder: 'например: VK, TG, Bigo', query: 'We', option: 'Web' },
    { placeholder: 'например: 1234-card', query: 'E2E Ex', option: 'E2E Export' },
  ]
  for (const { placeholder, query, option } of fields) {
    const input = await waitFor(`поле «${placeholder}»`, () =>
      findVisible<HTMLInputElement>(`.path-field-input input[placeholder="${placeholder}"]`),
    )
    typeText(input, query)
    await chooseCompletion(option)
    await waitFor(`выбранное значение «${option}»`, () => input.value === option)
  }
  const action = await waitFor('кнопку «Поместить 2 фрейма в секции»', () =>
    enabledButton('Поместить 2 фрейма в секции'),
  )
  await placePair(action, 'E2E Export')
  await waitFor('видимое подтверждение размещения по полям', () =>
    findVisible('div', '2 фрейма помещено в PNG / Digital / Web / E2E Export'),
  )
}

/** Uses the Sections search and the specific table row's add button. */
async function verifyPlaceFromSections(): Promise<void> {
  await choosePlacementMode('Секции')
  const search = await waitFor('поиск в режиме «Секции»', () =>
    findVisible<HTMLInputElement>(SEARCH_FIELD),
  )
  const table = Array.from(
    document.querySelectorAll<HTMLInputElement>(`${UI_ROOT} input[type="radio"][value="table"]`),
  ).find((input) => input.labels?.[0]?.getClientRects().length)
  assert(table?.labels?.[0], 'Не найден видимый переключатель таблицы «Секции»')
  table.labels[0].click()
  typeText(search, 'E2E Placement')
  const add = await waitFor(
    'кнопку добавления в найденную строку E2E Placement',
    () =>
      findVisible('span', 'E2E Placement')?.parentElement?.querySelector<HTMLButtonElement>(
        'button[aria-label="Добавить выделенные фреймы"]',
      ) ?? undefined,
  )
  assert(!findVisible('span', 'E2E Export'), 'Поиск не скрыл другую секцию')
  await placePair(add, 'E2E Placement')
}

/** Starts alignment through the visible UI and validates the resulting native section geometry. */
async function verifyAlignment(): Promise<void> {
  const align = await waitFor('действие «Выровнять секции»', () =>
    findVisible('span', 'Выровнять секции'),
  )
  await waitForMessage('align-done', () => align.click())
  const result = await requestHost<{ ok: boolean }>(
    'figma-ui-test:verify-align',
    'figma-ui-test:align-result',
  )
  assert(result.ok, 'Четыре секции должны стоять в ряд с зазорами 5000px и быть выделены')
}

/** Drags the resize control and verifies the host changes the iframe height. */
async function verifyWindowResize(handle: HTMLElement): Promise<void> {
  const initialHeight = window.innerHeight

  /** Moves the existing handle without relying on OS-level mouse automation. */
  async function resizeBy(delta: number): Promise<void> {
    const expectedHeight = window.innerHeight + delta
    handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientY: 100 }))
    window.dispatchEvent(new MouseEvent('mousemove', { clientY: 100 + delta }))
    window.dispatchEvent(new MouseEvent('mouseup'))
    await waitFor(
      `высоту окна ${expectedHeight}px`,
      () => Math.abs(window.innerHeight - expectedHeight) <= 1,
    )
  }

  await resizeBy(-40)
  await resizeBy(initialHeight - window.innerHeight)
}

/** Runs the production UI against a test-only Figma page and reports each completed stage. */
async function run(): Promise<void> {
  const report = document.createElement('div')
  report.id = 'figma-ui-test-report'
  report.setAttribute('role', 'status')
  report.style.cssText =
    'position:fixed;inset:auto 8px 8px;z-index:1000;max-height:50vh;overflow:auto;' +
    'padding:10px;background:var(--figma-color-bg,#fff);color:var(--figma-color-text,#222);' +
    'border:1px solid currentColor;font:12px/1.4 system-ui;white-space:pre-wrap;user-select:text'
  const lines = ['Автотест интерфейса Export Prod']
  const coverage = createCoverage()
  report.textContent = [...lines, 'Выполняется…'].join('\n')
  document.body.append(report)

  /** Appends a selectable result and mirrors it to the Figma plugin console. */
  function record(line: string): void {
    lines.push(line)
    report.textContent = lines.join('\n')
    console.log(`[figma-ui-test] ${line}`)
  }

  let step = 'Пустая страница, руководство и пересканирование'
  let passed = false
  try {
    await verifyEmptyRescan()
    coverage.pass('rescan-empty')
    record(`PASS · ${step}`)

    step = 'Запуск и размеры интерфейса'
    await waitFor('кнопку «Экспорт · 4 файла»', () => enabledButton('Экспорт · 4 файла'))
    coverage.pass('scan-populated')
    const exportTab = enabledButton('Экспорт')
    const placeTab = enabledButton('Органайзер')
    assert(exportTab && placeTab, 'Обе вкладки должны быть видимыми')
    assert(
      getComputedStyle(exportTab).fontSize === '12px',
      'Размер шрифта вкладки должен быть 12px',
    )
    const resizeHandle = findVisible<HTMLElement>('div[style*="nwse-resize"]')
    assert(resizeHandle, 'Нет видимой ручки изменения высоты плагина')
    const resizeStyle = getComputedStyle(resizeHandle)
    assert(
      resizeStyle.width === '16px' && resizeStyle.height === '16px',
      'Размер ручки должен быть 16×16px',
    )
    await verifyWindowResize(resizeHandle)
    coverage.pass('resize-window')
    record(`PASS · ${step}`)

    if (__FIGMA_UI_TEST_DESKTOP_EXTRAS__) {
      step = 'Скриншоты и аудит доступности'
      const { waitForDesktopStage, auditAccessibility } = await import('./desktop-extras')
      await waitForDesktopStage(report, 'visual-ready')
      await auditAccessibility('Экспорт', record)
      placeTab.click()
      await waitFor('вкладку размещения', () =>
        findVisible('span', 'Заполните все поля для размещения'),
      )
      await auditAccessibility('Органайзер', record)
      exportTab.click()
    }

    step = 'Лимиты по ресайзам, поиск и табличный вид'
    await verifyResizeLimits()
    coverage.pass('search-resize-limits')
    record(`PASS · ${step}`)

    step = 'Клавиша Escape и состояние вкладок'
    placeTab.click()
    await waitFor('подсказку о незаполненных полях', () =>
      findVisible('span', 'Заполните все поля для размещения'),
    )
    await choosePlacementMode('Путь')
    const pathInput = await waitFor('поле ввода пути', () =>
      findVisible<HTMLInputElement>('.path-input-wrap input'),
    )
    step = 'Автодополнение сегментов пути'
    await verifyPathAutocomplete(pathInput)
    coverage.pass('complete-path')
    record(`PASS · ${step}`)

    step = 'Клавиша Escape и состояние вкладок'
    typeText(pathInput, PLACEMENT_PATH)
    await waitFor('доступную кнопку размещения', () => enabledButton(PLACE_BUTTON))
    assert(document.activeElement === pathInput, 'Поле пути должно получить фокус')
    pressEscape(pathInput)
    await waitFor(
      'очистку поля и отключение кнопки после Escape',
      () => pathInput.value === '' && enabledButton(PLACE_BUTTON) === undefined,
    )
    typeText(pathInput, PLACEMENT_PATH)
    await waitFor('повторный ввод пути', () => enabledButton(PLACE_BUTTON))
    exportTab.click()
    await waitFor('вкладку экспорта с четырьмя файлами', () => enabledButton('Экспорт · 4 файла'))
    assert(
      !findVisible('.path-input-wrap input'),
      'Поле пути должно быть скрыто на вкладке экспорта',
    )
    placeTab.click()
    const placeButton = await waitFor(
      'сохранённый путь и доступную кнопку размещения',
      () =>
        findVisible<HTMLInputElement>('.path-input-wrap input')?.value === PLACEMENT_PATH &&
        enabledButton(PLACE_BUTTON),
    )
    coverage.pass('retain-tab-state')
    record(`PASS · ${step}`)

    step = 'Размещение фрейма в Figma'
    placeButton.click()
    await waitFor('сообщение об успешном размещении фрейма', () =>
      findVisible('div', PLACEMENT_SUCCESS),
    )
    const placement = await requestHost<{ ok: boolean }>(
      'figma-ui-test:verify-placement',
      'figma-ui-test:placement-result',
    )
    assert(placement.ok, `Фрейм не найден внутри секции ${PLACEMENT_PATH}`)
    coverage.pass('place-by-path')
    record(`PASS · ${step}`)

    step = 'Экспорт JPG, PNG, WebP и GIF'
    exportTab.click()
    const exportButton = await waitFor('кнопку «Экспорт · 5 файлов»', () =>
      enabledButton('Экспорт · 5 файлов'),
    )
    for (const format of ['JPG', 'PNG', 'WEBP', 'GIF']) {
      assert(
        exportCheckbox(format)?.checked && exportCheckbox(`${format} / Web`)?.checked,
        `Чекбоксы формата «${format}» и площадки Web должны быть выбраны`,
      )
    }
    exportButton.click()
    const downloadButton = await waitFor(
      'кнопку «Скачать ZIP» с пятью файлами',
      () => enabledButton(/^Скачать ZIP · [\d.]+ КБ · 5 файлов$/),
      EXPORT_TIMEOUT_MS,
    )
    await verifyZip(captureDownload(downloadButton, 'export-prod.zip'), EXPECTED_IMAGES)
    coverage.pass('export-all-formats')
    record(`PASS · ${step}`)

    step = 'Повторная выгрузка и экспорт только JPG'
    const restart = findVisible<HTMLButtonElement>('button[aria-label="Запустить заново"]')
    assert(restart && !restart.disabled, 'Нет действия «Запустить заново»')
    restart.click()
    await waitFor('начало повторной выгрузки', () => !enabledButton(/^Скачать ZIP/))
    const repeatedDownload = await waitFor(
      'ZIP повторной выгрузки',
      () => enabledButton(/^Скачать ZIP · [\d.]+ КБ · 5 файлов$/),
      EXPORT_TIMEOUT_MS,
    )
    await verifyZip(captureDownload(repeatedDownload, 'export-prod.zip'), EXPECTED_IMAGES)
    await selectExportPlatforms([])
    await waitFor(
      'недоступную кнопку экспорта без выбранных файлов',
      () => findVisible<HTMLButtonElement>('button', 'Экспорт · 0 файлов')?.disabled === true,
    )
    const jpgCheckbox = exportCheckbox('JPG')
    assert(jpgCheckbox && !jpgCheckbox.disabled, 'Нет доступного чекбокса JPG')
    jpgCheckbox.click()
    const jpgButton = await waitFor('кнопку «Экспорт · 1 файл»', () =>
      enabledButton('Экспорт · 1 файл'),
    )
    assert(exportCheckbox('JPG / Digital / Web')?.checked, 'Выбор JPG должен выбрать площадку Web')
    jpgButton.click()
    const jpgDownload = await waitFor(
      'кнопку «Скачать ZIP JPG» с одним файлом',
      () => enabledButton(/^Скачать ZIP JPG · [\d.]+ КБ · 1 файл$/),
      EXPORT_TIMEOUT_MS,
    )
    await verifyZip(
      captureDownload(jpgDownload, 'export-prod-jpg.zip'),
      EXPECTED_IMAGES.filter(({ format }) => format === 'jpeg'),
    )
    coverage.pass('export-one-format')
    record(`PASS · ${step}`)

    step = 'Редактирование лимитов, экспорт площадки и задержка GIF'
    await verifyExportSettings({
      assert,
      findVisible,
      waitFor,
      enabledButton,
      exportCheckbox,
      selectExportPlatforms,
      typeText,
      captureDownload,
      verifyZip,
      expectedImages: EXPECTED_IMAGES,
      setAlternatePlatform: (enabled) =>
        requestHost<{ ok: boolean }>(
          'figma-ui-test:alternate-platform',
          'figma-ui-test:alternate-platform-result',
          enabled,
        ),
      pass: (id) => record(`PASS · ${coverage.pass(id)}`),
    })

    step = 'Отмена экспорта во время обработки'
    await verifyCancel()
    coverage.pass('cancel-export')
    record(`PASS · ${step}`)

    step = 'Пустое выделение и размещение нескольких фреймов по полям'
    placeTab.click()
    await selectFrames(0)
    await waitFor('подсказку без выделения', () =>
      findVisible('span', 'Выделите фреймы или компоненты'),
    )
    assert(!enabledButton(PLACE_BUTTON), 'Кнопка размещения осталась доступна без выделения')
    await selectFrames(2)
    await verifyPlaceByFields()
    coverage.pass('place-by-fields')
    coverage.pass('selection-and-layout')
    record(`PASS · ${step}`)

    step = 'Поиск секции и размещение через строку таблицы'
    await selectFrames(2)
    await verifyPlaceFromSections()
    coverage.pass('place-from-sections')
    record(`PASS · ${step}`)

    step = 'Выравнивание секций на холсте'
    await verifyAlignment()
    coverage.pass('align-sections')
    record(`PASS · ${step}`)

    step = 'Нагрузка на файле из 128 фреймов'
    exportTab.click()
    await verifyPerformance({ requestHost, waitFor, enabledButton, captureDownload }, record)
    record(`PASS · ${step}`)

    if (__FIGMA_UI_TEST_DESKTOP_EXTRAS__) {
      step = 'Системное скачивание ZIP'
      const { waitForDesktopStage } = await import('./desktop-extras')
      await waitForDesktopStage(report, 'download-ready')
      record(`PASS · ${step}`)
    }

    passed = coverage.allPassed()
  } catch (error) {
    record(`FAIL · ${step}\n${error instanceof Error ? error.message : String(error)}`)
  } finally {
    try {
      const cleanup = await requestHost<{ error?: string }>(
        'figma-ui-test:finish',
        'figma-ui-test:finished',
      )
      assert(!cleanup.error, cleanup.error ?? 'Ошибка очистки')
      record('PASS · Временная страница удалена')
    } catch (error) {
      passed = false
      record(
        `FAIL · Очистка временной страницы\n${error instanceof Error ? error.message : String(error)}`,
      )
    }
    record(coverage.summary())
    const outstanding = coverage.outstanding()
    if (outstanding.length > 0) record(`Без подтверждения: ${outstanding.join(', ')}`)
    report.dataset.result = passed ? 'pass' : 'fail'
    record(passed ? 'Итог: PASS' : 'Итог: FAIL')
    if (__FIGMA_UI_TEST_REPORT_URL__) {
      try {
        const response = await fetch(__FIGMA_UI_TEST_REPORT_URL__, {
          method: 'POST',
          body: JSON.stringify({ status: report.dataset.result, lines }),
          signal: AbortSignal.timeout(5_000),
        })
        assert(response.ok, `HTTP ${response.status}`)
      } catch (error) {
        record(`Не удалось передать отчёт в терминал: ${String(error)}`)
      }
    }
  }
}

void run()
