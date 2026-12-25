# Export Prod

[RU](#ru) | [EN](#en)

---

## EN

A Figma plugin for batch exporting frames as JPG, PNG, WebP, or GIF with file size limits. Results are packaged into a ZIP archive.

### Installation

Download the latest release from [Releases](https://github.com/a-lagutov/export-prod/releases) and unzip it.

In Figma: **Plugins → Development → Import plugin from manifest** → select the `manifest.json` file from the `ADV-Export-Prod` folder.

### Development

Use Node.js 24 LTS (24.15.0 or later), npm and Python 3.9 or newer for the repository tools.

```bash
npm ci          # Install dependencies and activate Husky
npm run watch   # Watch mode: rebuilds app/figma.ts + app/index.tsx on changes (NODE_ENV=development)
npm run build   # Full build (app/figma.ts + app/index.tsx → dist/, NODE_ENV=production)
dev/check.sh    # Run repository tests, ESLint, Vitest and the production build
```

Import `dist/manifest.json` in Figma for local testing. See [contributing](CONTRIBUTING.md), [project rules](docs/project-rules.md), [architecture](docs/architecture.md), [testing](docs/testing.md), [UI quality checks](docs/ui-quality.md) and the [pull request template](.github/PULL_REQUEST_TEMPLATE.md).

#### Environment variables

Env files follow CRA priority order and are injected at build time.

| Variable       | File                                  | Purpose                                                                                                    |
| -------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `POSTHOG_KEY`  | `.env.production.local` (gitignored)  | Analytics key for production                                                                               |
| `POSTHOG_KEY`  | `.env.development.local` (gitignored) | Analytics key for development (events marked `is_test_user: true`)                                         |
| `POSTHOG_HOST` | `.env`                                | Analytics host; also sets `networkAccess.allowedDomains` in `dist/manifest.json`                           |
| `PLUGIN_NAME`  | `.env`                                | Plugin display name in Figma; sets `name` in `dist/manifest.json`                                          |
| `PLUGIN_ID`    | `.env`                                | Figma plugin ID; sets `id` in `dist/manifest.json`                                                         |
| `LOG_SERVER`   | `.env.development`                    | Dev log server URL (`http://localhost:3001`); added to `manifest.json` → `networkAccess.devAllowedDomains` |

Create `.env.production.local` (and optionally `.env.development.local`) with your PostHog key:

```
POSTHOG_KEY=phc_...
```

#### Dev logging

`npm run watch` automatically starts a local HTTP log server (port 3001) when `LOG_SERVER` is set. Logs are written to:

- `logs/ui.log` — structured logs from the plugin UI and main threads
- `logs/figma.log` — captured `console.warn` / `console.error` from the Figma iframe

Changes to `scripts/log-server.js` are applied immediately without restarting `npm run watch`.

### Figma Page Structure

The plugin scans the current page and looks for 4 levels of nested sections:

```
Format (JPG / PNG / WEBP / GIF)
  └─ Channel (e.g., 5_Context_Media)
       └─ Platform (e.g., VK, TG, Bigo)
            └─ Creative (e.g., 1234-card)
                 └─ Frames / Components / Instances
```

Format section names must exactly match the format name (case-insensitive).

#### Creative Naming

```
xxxx-yyy
```

- `xxxx` — task number in Jira
- `yyy` — creative identifier

Multiple words in a name are separated by dots:

```
1234-card
1234-yellow.card
1234-black.friday
```

#### GIF

Frames within a creative are grouped into animations by Y-position (frames on the same horizontal line = one GIF animation). Frames are sorted left-to-right by X.

### Placing Frames (Organizer Tab)

The **Organizer** tab lets you organize frames into the 4-level section hierarchy. Three input modes are available via a segmented control:

- **По полям** — separate fields for Format / Channel / Platform / Creative with autocomplete.
- **Путь** — single slash-separated path input (`Format/Channel/Platform/Creative`) with segment-aware autocomplete and a breadcrumb hint.
- **Секции** — browse existing sections on the page in a searchable tree or table view; click **+** next to any creative to place the selected frames there directly.

In "По полям" and "Путь" modes:

1. Select frames, components, or instances. Layers selected inside a component, variant set, or instance are copied so the original stays in place.
2. Fill in Format / Channel / Platform / Creative.
3. Click **"Поместить в секции"** — the plugin creates missing sections, places the frames inside the creative section, and resizes all parent sections to fit.

Layout rules:

- Frames within a creative are stacked **vertically** (GIF slides — horizontally).
- New creative sections are placed to the **right** of existing ones within a platform.
- New platform / channel sections are placed **below** existing ones.
- All sections are resized bottom-up (creative → platform → channel → format) to tightly wrap their content with configurable padding (see `src/shared/config/index.ts`).

### Export

Use the checkboxes in **Platform limits** to choose formats and platforms for one ZIP. A format checkbox controls all its platforms. All platforms are selected by default.

When clicking "Export":

1. Frames in the selected platforms are automatically renamed to `{width}x{height}` (e.g., `1080x1920`); dimensions are rounded to integers to avoid Figma float precision artefacts. The same renaming also happens when running **"Выровнять секции"** (Align sections).
2. Frames are exported one at a time (PNG → target format).
3. Compression is applied to meet file size limits.
4. Results are packaged into ZIP.

The Export button is always visible at the bottom of the window. After export completes, it is replaced by the **Download ZIP** button which shows the ZIP size and file count (e.g. `Скачать ZIP · 2340 КБ · 42 файла`). If only a specific format or platform was exported, the label includes that filter (e.g. `Скачать ZIP JPG` or `Скачать ZIP VK`). A **preview.html** file is also included in the ZIP — open it in a browser to review all exported images as a gallery.

#### File Size Limits

Limits are set in the plugin interface — globally per platform or individually per frame (in KB). Per-frame limits are accessed via the **Resizes** button, which opens a dedicated screen. The button shows the total frame count.

The screen has a search field and two view modes toggled by icons in the header:

- **Tree** — collapsible hierarchy (Format → Channel → Platform → Creative → frames), all nodes expanded by default.
- **Table** — flat list with a sticky header (Format / Channel / Platform / Creative / Size / Limit columns). Each row includes the frame name and, for GIF, the frame count in the Size column.

#### Compression Algorithm

JPG and PNG use embedded codecs. GIF uses the fixed [banner delivery method](.agents/skills/creative-banner-delivery/references/media.md#gif).

| Format | Method |
| ------ | ------ |
| JPG | MozJPEG with fixed 4:4:4 sampling; search quality without pre-dithering. |
| PNG | Keep a fitting original, try lossless OxiPNG, then an adaptive libimagequant palette. |
| WebP | Canvas quality search with the configured dithering. |
| GIF | 2× sRGB PNG renders averaged down to the requested size before libimagequant. |

GIF runs offline in the plugin, without a companion service. It compares Floyd–Steinberg strengths 1.0 and 0.7 using shared and per-frame palettes, with fixed 256-entry color tables at `speed=1`. It tries no dithering only if neither dithered level fits. Among fitting variants, it minimizes mean per-channel RMS error plus penalties for coherent color bias on smooth gradients, distorted local contrast on edges and in flat areas, and flicker in unchanged pixels, including the loop boundary. If all variants exceed the cap, it first reuses unchanged source pixels via transparent frame updates. If necessary, it then matches similar sequences of palette indices in the GIF LZW dictionary, using the original pixels to limit color error. This lossy step may add grain. It keeps every used palette entry and never shrinks the palette to meet the cap. It writes changed regions where possible and verifies the decoded frames, loop and delays (10 ms precision). Limits use decimal kilobytes (1 KB = 1,000 bytes). A GIF that cannot fit at native dimensions and timing is reported and excluded from the ZIP and preview. No empty ZIP is offered if every GIF fails.

Distribution note: the WebAssembly wrapper is MIT; [libimagequant](https://pngquant.org/lib/) itself is GPL-3.0-or-later or commercially licensed. Review distribution terms before publishing a build.

#### ZIP Path Mode

A segmented control allows choosing the folder structure in the ZIP:

- **Format/Channel/Platform/Creative** — includes the format folder at the top level
- **Channel/Platform/Creative** — without the format folder

### Architecture

Two-thread Figma plugin model with Feature-Sliced Design:

| File                                            | Thread                     | Role                                                                                           |
| ----------------------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------- |
| `src/app/figma.ts`                              | Main thread (sandbox)      | Entry point: `showUI`, registers feature handlers, page-level Figma events                     |
| `src/features/export-frames/api/`               | Main thread                | Export handlers: scan, rename, export pipeline, documentchange debounce                        |
| `src/features/place-sections/api/`              | Main thread                | Place/align handlers: create sections, position frames                                         |
| `src/entities/frame/api/`                       | Main thread                | `scanPage()`, `getSectionsHierarchy()`, shared `exportItems` state                             |
| `src/shared/lib/figma.ts`                       | Main thread                | `isSection`, `isFrame`, `isExportableNode`, `fitSectionToChildren`, `resizeSectionOnly`, `setSectionFill` |
| `src/app/index.tsx`                             | UI thread (iframe, Preact) | Entry point — mounts `Root`, contains global CSS                                               |
| `src/pages/export/ui/ExportPage.tsx`            | —                          | Export tab — screen state, calls `useExport()`                                                 |
| `src/pages/organize/ui/OrganizePage.tsx`        | —                          | Organizer tab component                                                                            |
| `src/widgets/resize-limits/ui/`                 | —                          | Per-frame size limits sub-screen (tree/table) + components                                     |
| `src/widgets/platform-limits/ui/`               | —                          | Per-format/platform limits section + `FormatRow`, `PlatformRow`, `GifDelayRow`                 |
| `src/widgets/section-tree/ui/`                  | —                          | Section tree panel (tree/table view) + node components                                         |
| `src/features/export-frames/model/useExport.ts` | —                          | Custom hook: all export state, effects, and handlers                                           |
| `src/features/export-frames/ui/SetupGuide.tsx`  | —                          | Empty-state setup instructions                                                                 |
| `src/features/place-sections/ui/components/`    | —                          | `SelectionIndicator`, `PlaceResultMessage`, `PathField`, `PathInput`                           |
| `src/entities/frame/model/`                     | —                          | Frame/tree types and tree filtering utilities                                                  |
| `src/shared/ui/`                                | —                          | Shared UI: `TagBadge`, `NumInput`, `ProgressBar`, `TabBar`, `ResizeHandle`, `ComboboxDropdown`, `FlatTableHeader`, `FlatTableRow`, `SearchInput` |
| `src/shared/i18n/`                  | —                          | Locale catalogs, message templates, and plural forms |
| `src/shared/lib/`                               | —                          | Pure utilities: compression, GIF assembly, HTML preview, declension, Figma helpers             |
| `src/shared/config/index.ts`                    | —                          | Central config: window size, layout constants, compression parameters, `FORMATS`               |
| `src/shared/analytics/index.ts`                 | —                          | PostHog analytics                                                                              |
| `src/shared/logger/index.ts`                    | —                          | Dev-only log forwarder                                                                         |

Communication between threads via `emit` / `on` from `@create-figma-plugin/utilities`.

#### Build Process (`scripts/build.js`)

1. Cleans `dist/` before building to avoid stale artifacts.
2. esbuild: `src/app/figma.ts` → `dist/code.js` (fully minified).
3. esbuild: `src/app/index.tsx` bundled in memory (`write: false`) with whitespace + syntax minification (identifiers are not mangled to prevent CSS module class-name collisions). JSX via `preact/jsx-runtime`.
5. JS and CSS are read from `result.outputFiles`, assembled into an HTML wrapper, minified by `@minify-html/node`, and written to `dist/ui.html`. No intermediate `ui.js`/`ui.css` files are written to disk.
6. Calls `manifest.js(env)` and writes result to `dist/manifest.json` (env vars injected into `name`, `networkAccess.allowedDomains`, and `networkAccess.devAllowedDomains`)

`manifest.js` at the root is the source of truth for the manifest. Do not edit `dist/manifest.json` directly.

### Dependencies

| Package                   | Purpose                               |
| ------------------------- | ------------------------------------- |
| `jszip`                   | ZIP assembly in the browser           |
| `libimagequant-wasm` / `omggif` | Offline palette quantization and GIF encoding |
| `modern-gif` | Independent GIF decoder for tests |
| `preact`                  | UI framework                          |
| `@create-figma-plugin/ui` | Figma-styled UI components            |
| `@figma/plugin-typings`   | TypeScript types for Figma Plugin API |
| `esbuild`                 | Bundler                               |
| `@minify-html/node`       | HTML wrapper minification (dev)       |

---

## RU

Figma-плагин для пакетного экспорта фреймов в JPG, PNG, WebP или GIF с ограничением размера файла. Результат упаковывается в ZIP-архив.

### Установка

Скачайте последний релиз с [Releases](https://github.com/a-lagutov/export-prod/releases) и распакуйте архив.

В Figma: **Plugins → Development → Import plugin from manifest** → выберите файл `manifest.json` из папки `ADV-Export-Prod`.

### Разработка

Используйте Node.js 24 LTS (от версии 24.15.0), npm и Python 3.9 или новее для инструментов репозитория.

```bash
npm ci          # Установка зависимостей и активация Husky
npm run watch   # Watch-режим: пересборка app/figma.ts + app/index.tsx при изменениях (NODE_ENV=development)
npm run build   # Полная сборка (app/figma.ts + app/index.tsx → dist/, NODE_ENV=production)
dev/check.sh    # Тесты репозитория, ESLint, Vitest и продакшен-сборка
```

Для локальной проверки импортируйте `dist/manifest.json` в Figma. См. [правила участия](CONTRIBUTING.md), [архитектуру](docs/architecture.md) и [проверки](docs/testing.md).

#### Переменные окружения

Env-файлы загружаются в порядке приоритета (как в CRA) и инжектируются при сборке.

| Переменная     | Файл                                   | Назначение                                                                                                   |
| -------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `POSTHOG_KEY`  | `.env.production.local` (в gitignore)  | Ключ аналитики для продакшна                                                                                 |
| `POSTHOG_KEY`  | `.env.development.local` (в gitignore) | Ключ аналитики для разработки (события помечаются `is_test_user: true`)                                      |
| `POSTHOG_HOST` | `.env`                                 | Хост аналитики; также задаёт `networkAccess.allowedDomains` в `dist/manifest.json`                           |
| `PLUGIN_NAME`  | `.env`                                 | Отображаемое имя плагина в Figma; задаёт `name` в `dist/manifest.json`                                       |
| `PLUGIN_ID`    | `.env`                                 | ID плагина в Figma; задаёт `id` в `dist/manifest.json`                                                       |
| `LOG_SERVER`   | `.env.development`                     | URL лог-сервера (`http://localhost:3001`); добавляется в `manifest.json` → `networkAccess.devAllowedDomains` |

Создайте `.env.production.local` (и при необходимости `.env.development.local`) с вашим ключом PostHog:

```
POSTHOG_KEY=phc_...
```

#### Логирование в режиме разработки

`npm run watch` автоматически запускает локальный HTTP лог-сервер (порт 3001), если задана переменная `LOG_SERVER`. Логи пишутся в:

- `logs/ui.log` — структурированные логи из UI-потока и main-потока плагина
- `logs/figma.log` — вызовы `console.warn` / `console.error` из Figma iframe

Изменения в `scripts/log-server.js` применяются без перезапуска `npm run watch`.

### Структура страницы в Figma

Плагин сканирует текущую страницу и ищет 4 уровня вложенных секций:

```
Формат (JPG / PNG / WEBP / GIF)
  └─ Канал (например: 5_Context_Media)
       └─ Площадка (например: VK, TG, Bigo)
            └─ Креатив (например: 1234-card)
                 └─ Фреймы / Компоненты / Инстансы
```

Имена секций формата должны точно совпадать с названием формата (регистр не важен).

#### Нейминг креативов

```
xxxx-yyy
```

- `xxxx` — номер задачи в Jira
- `yyy` — условное обозначение креатива

Несколько слов в названии разделяются точкой:

```
1234-card
1234-yellow.card
1234-black.friday
```

#### GIF

Фреймы внутри одного креатива группируются в анимацию по Y-позиции (фреймы на одной горизонтали = одна GIF-анимация). Кадры сортируются слева направо по X.

### Размещение фреймов (вкладка «Органайзер»)

Вкладка **Органайзер** позволяет раскладывать фреймы по 4-уровневой иерархии секций. Доступны три режима ввода (сегментированный контрол):

- **По полям** — отдельные поля Формат / Канал / Площадка / Креатив с автодополнением.
- **Путь** — единое поле со слэш-разделителем (`Формат/Канал/Площадка/Креатив`) и контекстным автодополнением по сегментам.
- **Секции** — просмотр существующих секций страницы в виде дерева или таблицы с поиском; нажмите **+** рядом с нужным креативом, чтобы сразу поместить туда выделенные фреймы.

В режимах «По полям» и «Путь»:

1. Выделите фреймы, компоненты или инстансы. Слои, выбранные внутри компонента, набора вариантов или инстанса, копируются без перемещения оригинала.
2. Заполните нужные поля.
3. Нажмите **«Поместить в секции»** — плагин создаст недостающие секции, поместит фреймы в секцию креатива и обновит размеры всех родительских секций.

Правила раскладки:

- Фреймы внутри креатива укладываются **вертикально** (кадры GIF — горизонтально).
- Новые секции креатива размещаются **правее** существующих внутри площадки.
- Новые секции площадки / канала размещаются **ниже** существующих.
- Все секции обновляются снизу вверх (креатив → площадка → канал → формат): плотно оборачивают содержимое с настраиваемым отступом (см. `src/shared/config/index.ts`).

### Экспорт

Чекбоксами в разделе **«Лимиты по площадкам»** выберите форматы и площадки для одного ZIP. Чекбокс формата управляет всеми его площадками. По умолчанию выбраны все площадки.

При нажатии «Экспорт»:

1. Фреймы на выбранных площадках автоматически переименовываются в `{ширина}x{высота}` (например, `1080x1920`); размеры округляются до целых, чтобы избежать артефактов float-точности Figma. То же переименование выполняется при нажатии **«Выровнять секции»**.
2. Фреймы экспортируются по одному (PNG → целевой формат).
3. Применяется сжатие для соблюдения лимитов по размеру файла.
4. Результат упаковывается в ZIP.

Кнопка «Экспорт» всегда видна внизу окна. После завершения она заменяется кнопкой **«Скачать ZIP»**, на которой отображается размер архива и количество файлов (например, `Скачать ZIP · 2340 КБ · 42 файла`). Если экспортировался только конкретный формат или площадка, это отображается в метке кнопки (например, `Скачать ZIP JPG` или `Скачать ZIP VK`). В ZIP также включается файл **preview.html** — откройте его в браузере для просмотра всех экспортированных изображений галереей.

#### Лимиты размера

Лимиты задаются в интерфейсе плагина — глобально по площадке или отдельно для каждого фрейма (в КБ). Лимиты по фреймам доступны через кнопку **Ресайзы**, которая открывает отдельный экран. На кнопке отображается общее количество файлов.

На экране есть строка поиска и два режима отображения, переключаемых иконками в заголовке:

- **Дерево** — раскрываемая иерархия (Формат → Канал → Площадка → Креатив → фреймы), все узлы раскрыты по умолчанию.
- **Таблица** — плоский список с прилипающей шапкой (Формат / Канал / Площадка / Креатив / Ресайз / Лимит). В колонке «Ресайз» отображается имя фрейма и, для GIF, количество кадров.

#### Алгоритм сжатия

JPG и PNG используют встроенные кодеки. Для GIF всегда используется [метод подготовки баннеров](.agents/skills/creative-banner-delivery/references/media.md#gif).

| Формат | Метод |
| ------ | ----- |
| JPG | MozJPEG с фиксированным 4:4:4; подбор качества без предварительного дизеринга. |
| PNG | Сохранение исходника, если он входит в лимит; затем OxiPNG без потерь или адаптивная палитра libimagequant. |
| WebP | Подбор качества через Canvas с настроенным дизерингом. |
| GIF | PNG в sRGB рендерятся в 2× и усредняются до нужного размера перед libimagequant. |

GIF собирается внутри плагина без установки утилит и запуска сервера. Плагин сравнивает интенсивности Floyd–Steinberg 1,0 и 0,7 с общей и покадровыми палитрами. Вариант без дизеринга пробуется только если ни один не укладывается в лимит. Кодировщик работает с палитрой на 256 цветов при `speed=1`. Из вариантов в пределах лимита он выбирает тот, у которого меньше средняя ошибка RMS по каналам RGB с учётом цветовых полос на градиентах, искажений локального контраста на контурах и ровных участках, а также мерцания неподвижных областей, в том числе на стыке цикла. Если все варианты превышают лимит, плагин сначала пропускает неизменившиеся пиксели с помощью прозрачных областей кадра. Если этого недостаточно, он подбирает близкие последовательности цветов в словаре LZW, сверяя их с исходными пикселями. На этом этапе может появиться зерно. Все использованные цвета и размер палитры сохраняются. По возможности сохраняются только изменённые области. После сборки проверяются кадры, цикл и задержки (с точностью до 10 мс). Для лимитов 1 КБ = 1 000 байт. Если при исходном разрешении и тайминге уложиться в лимит не удалось, плагин покажет путь к GIF и не добавит его в ZIP и превью. Если ни один GIF не готов и других файлов нет, пустой архив не предлагается.

#### Режим путей в ZIP

Сегментированный контрол позволяет выбрать структуру папок в ZIP:

- **Формат/Канал/Площадка/Креатив** — включает папку формата верхнего уровня
- **Канал/Площадка/Креатив** — без папки формата

### Архитектура

Двухпоточная модель Figma-плагинов с Feature-Sliced Design:

| Файл                                            | Поток                      | Роль                                                                                                  |
| ----------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------- |
| `src/app/figma.ts`                              | Main thread (sandbox)      | Точка входа: `showUI`, регистрация обработчиков, события страницы                                     |
| `src/features/export-frames/api/`               | Main thread                | Обработчики экспорта: scan, rename, pipeline, debounce documentchange                                 |
| `src/features/place-sections/api/`              | Main thread                | Обработчики place/align: создание секций, позиционирование фреймов                                    |
| `src/entities/frame/api/`                       | Main thread                | `scanPage()`, `getSectionsHierarchy()`, общий стейт `exportItems`                                     |
| `src/shared/lib/figma.ts`                       | Main thread                | `isSection`, `isFrame`, `fitSectionToChildren`, `resizeSectionOnly`, `setSectionFill`                 |
| `src/app/index.tsx`                             | UI thread (iframe, Preact) | Точка входа — монтирует `Root`, содержит глобальные CSS-правила                                       |
| `src/pages/export/ui/ExportPage.tsx`            | —                          | Вкладка «Экспорт» — screen-стейт, вызывает `useExport()`                                              |
| `src/pages/organize/ui/OrganizePage.tsx`        | —                          | Компонент вкладки «Органайзер»                                                                        |
| `src/widgets/resize-limits/ui/`                 | —                          | Экран лимитов по ресайзам (дерево/таблица) + компоненты                                               |
| `src/widgets/platform-limits/ui/`               | —                          | Секция лимитов по площадкам + `FormatRow`, `PlatformRow`, `GifDelayRow`                               |
| `src/widgets/section-tree/ui/`                  | —                          | Панель дерева секций (дерево/таблица) + компоненты узлов                                              |
| `src/features/export-frames/model/useExport.ts` | —                          | Кастомный хук: весь state, эффекты и обработчики экспорта                                             |
| `src/features/export-frames/ui/SetupGuide.tsx`  | —                          | Инструкции для пустого состояния                                                                      |
| `src/features/place-sections/ui/components/`    | —                          | `SelectionIndicator`, `PlaceResultMessage`, `PathField`, `PathInput`                                  |
| `src/entities/frame/model/`                     | —                          | Типы фреймов/дерева и утилиты фильтрации дерева                                                       |
| `src/shared/ui/`                                | —                          | Общие компоненты: `TagBadge`, `NumInput`, `ProgressBar`, `TabBar`, `ResizeHandle`, `ComboboxDropdown`, `FlatTableHeader`, `FlatTableRow`, `SearchInput` |
| `src/shared/i18n/`                  | —                          | Каталоги переводов, шаблоны сообщений и формы множественного числа                     |
| `src/shared/lib/`                               | —                          | Утилиты: сжатие, сборка GIF, HTML-превью, склонение, хелперы Figma                                    |
| `src/shared/config/index.ts`                    | —                          | Центральный конфиг: размер окна, константы раскладки, параметры сжатия, `FORMATS`                     |
| `src/shared/analytics/index.ts`                 | —                          | Аналитика PostHog                                                                                     |
| `src/shared/logger/index.ts`                    | —                          | Лог-форвардер для режима разработки                                                                   |

Общение между потоками через `emit` / `on` из `@create-figma-plugin/utilities`.

#### Сборка (`scripts/build.js`)

1. Очищает `dist/` перед сборкой, чтобы не оставалось устаревших артефактов.
2. esbuild: `src/app/figma.ts` → `dist/code.js` (полная минификация).
3. esbuild: `src/app/index.tsx` бандлируется в памяти (`write: false`) с минификацией пробелов и синтаксиса (имена идентификаторов не сокращаются, чтобы избежать коллизий имён классов CSS-модулей). JSX через `preact/jsx-runtime`.
5. JS и CSS читаются из `result.outputFiles`, собираются в HTML-обёртку, минифицируются через `@minify-html/node` и записываются в `dist/ui.html`. Промежуточные файлы `ui.js`/`ui.css` на диск не записываются.
6. Вызывает `manifest.js(env)` и записывает результат в `dist/manifest.json` (env-переменные подставляются в `name`, `networkAccess.allowedDomains` и `networkAccess.devAllowedDomains`)

`manifest.js` в корне — источник истины для манифеста. Не редактируйте `dist/manifest.json` напрямую.

### Зависимости

| Пакет                     | Назначение                        |
| ------------------------- | --------------------------------- |
| `jszip`                   | Сборка ZIP в браузере             |
| `libimagequant-wasm` / `omggif` | Квантование палитры и кодирование GIF без сети |
| `modern-gif` | Независимый декодер GIF для тестов |
| `preact`                  | UI-фреймворк                      |
| `@create-figma-plugin/ui` | Компоненты в стиле Figma          |
| `@figma/plugin-typings`   | TypeScript-типы Figma Plugin API  |
| `esbuild`                 | Бандлер                           |
| `@minify-html/node`       | Минификация HTML-обёртки (dev)    |
