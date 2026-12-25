// Keep the inventory independent of the checks that happen to pass in a run.
const SCENARIOS = {
  'scan-populated': 'Сканирование заполненной страницы и счётчик файлов',
  'rescan-empty': 'Подсказка на пустой странице и пересканирование',
  'resize-window': 'Отображение вкладок и изменение высоты окна',
  'retain-tab-state': 'Сохранение ввода между вкладками и сброс по Escape',
  'search-resize-limits': 'Поиск ресайзов, дерево, таблица и пустой результат',
  'place-by-path': 'Размещение по введённому пути',
  'place-by-fields': 'Размещение по полям с автодополнением',
  'place-from-sections': 'Поиск секций и размещение через строку',
  'selection-and-layout': 'Пустое выделение и раскладка нескольких фреймов',
  'complete-path': 'Автодополнение сегментов пути',
  'align-sections': 'Выравнивание секций на холсте',
  'export-all-formats': 'Экспорт четырёх форматов, ZIP и галерея',
  'export-one-format': 'Сброс результата и экспорт по формату',
  'export-one-platform': 'Экспорт по площадке',
  'edit-size-limits': 'Редактирование лимитов площадки и ресайза',
  'configure-gif-delay': 'Настройка задержки и проверка кадров GIF',
  'cancel-export': 'Отмена во время обработки',
} as const

/** Identifier from the fixed Figma scenario inventory. */
export type ScenarioId = keyof typeof SCENARIOS

const SCENARIO_IDS = Object.keys(SCENARIOS) as ScenarioId[]

/** Counts each passed user scenario once and reports gaps against the fixed inventory. */
export function createCoverage() {
  const passed = new Set<ScenarioId>()
  return {
    /** Records a passed scenario and returns its readable label. */
    pass(id: ScenarioId): string {
      passed.add(id)
      return SCENARIOS[id]
    },
    /** Reports completed desktop scenarios separately from source-code coverage. */
    summary(): string {
      return `Пройдено сценариев: ${passed.size}/${SCENARIO_IDS.length}`
    },
    /** Requires every scenario for a passing desktop run. */
    allPassed(): boolean {
      return passed.size === SCENARIO_IDS.length
    },
    /** Lists scenarios that lacked a passing result. */
    outstanding(): string[] {
      return SCENARIO_IDS.filter((id) => !passed.has(id)).map((id) => SCENARIOS[id])
    },
  }
}
