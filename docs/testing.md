# Testing

Run from the repository root after `npm ci`:

```bash
dev/check.sh          # Hook and sync tests, ESLint, UI reuse, Vitest and both plugin builds
dev/check.sh --hooks  # Hook and sync tests only
npm test              # Headless plugin tests
npm run test:ui       # Required shared-search contract for both UI callers
npm run test:coverage # Unit/DOM tests plus four 90% code coverage gates
npm run test:watch    # Run Vitest in watch mode
npm run build         # Write the importable plugin to dist/
npm run test:figma    # Build the UI-test plugin into dist-figma-test/
```

The full command checks for ECC and Honey updates. The active revisions are
recorded in `.local/workflow-sync/current/revisions.json`, with successful
refreshes cached for 24 hours. Run `python3 dev/ecc-sync.py --force` to refresh
immediately. For an offline run, use `WORKFLOW_SYNC_OFFLINE=1 dev/check.sh`.
See [AGENTS.md](../AGENTS.md#honey-and-ecc) for the bundled workflow links.
Hook and sync tests use disposable Git repositories and local fixture remotes.
The project commands are tracked in [dev/project.conf](../dev/project.conf).

## Plugin checks

Vitest covers page scanning, frame placement, export messages, compression
decisions and utility functions. Tests use
[a mock Figma runtime](../tests/support/mock-figma.ts) and
[a fake canvas](../tests/support/fake-canvas.ts). DOM tests also render the
production Preact interface and exercise both tabs. Coverage includes every
TypeScript and TSX file in `src`. Statements, branches, functions and lines
each have a 90% minimum. The HTML report is at
`.local/coverage/index.html`.

## UI checks

Follow [UI reuse and verification](ui-quality.md) for UI changes.

- **Reuse:** `npm run test:ui` runs the [shared search contract](../tests/unit/ui/search-reuse.test.ts)
  on Export → Resizes and Organizer → Sections. It checks component identity,
  one rendered search per screen, and propagation of the typed query. The
  command targets this suite explicitly so Vitest fails if it disappears.
- **UX:** `npm run test:coverage` runs the DOM flows for Export (scan, limits,
  search and export), Organizer (search, selection and placement), and Settings
  (appearance, locale and section mode). Use the Desktop suite for native APIs.
- **Layout:** the plugin has a fixed 500 px width; mobile breakpoints do not
  apply. Check changed screens in Figma at the default 450 px and minimum 200 px
  heights. Verify spacing, alignment, consistent control sizes, usable vertical
  scrolling and no horizontal overflow. The CDP `--extras` run below compares
  the Export screen against light and dark baselines; inspect other changed
  screens in Figma rather than treating DOM tests as visual proof.

## UI tests in Figma Desktop

1. Run `npm run test:figma`.
2. Open a new, empty Figma Design file. Under **Plugins → Development →
   Import plugin from manifest**, select `dist-figma-test/manifest.json`.
3. Run **Export Prod UI Tests** from **Plugins → Development**. The tests
   start automatically. Keep the plugin open until it displays the result.

The runner starts the real Export Prod UI and code thread on a temporary
page. All 17 scenarios must pass. The report lists scenarios without a
passing result. The inventory lives in
[`scenarios.ts`](../tests/figma/scenarios.ts).

The checks drive the plugin controls, verify changes to the Figma page
and inspect ZIP downloads for file paths, preview links, image formats
and GIF timing. They exercise numeric limit editing, including rejection
of a negative value. A load check measures a scan and export of 128
frames, with 10-second and 120-second budgets respectively. The runner
restores the original page and removes its temporary page before reporting.

The test build writes to its own output directory. It permits only the
local report endpoint during development. If you close the plugin mid-run,
use a new empty file on the next run.

### Launch through CDP on macOS

After the test manifest is registered, run:

```bash
npm run test:figma:cdp -- --restart --extras 'https://www.figma.com/design/<file-key>/<file-name>'
```

The command starts Figma Desktop with a private CDP pipe, verifies the
file key and opens the test plugin through Quick Actions. `--restart`
requests a normal Figma quit if it is already running. The command uses
macOS Launch Services in background mode and emulates focus in the test
renderer. It requires no Accessibility grant. Use `--foreground` only when
you want the runner to activate the Figma window.

`--extras` compares PNG screenshots of the Export tab against checked-in
light and dark references. The test applies fixed theme palettes inside its
own iframe. It runs an axe WCAG A/AA audit on both tabs and reports findings.
It also uses CDP to click the real download control and opens the resulting
ZIP from a temporary download directory. Use `--update-snapshots` explicitly
when approving a visual change. Captures and diffs go to
`.local/figma-screenshots/`.

### Alternative launcher through macOS Accessibility

Register the test manifest once using the steps above. Install Apple's
Command Line Tools with Swift 6 and grant Accessibility to the app you use to run
terminal commands. Check the grant without opening Figma:

```bash
npm run test:figma:desktop -- --check
```

Run against the link to an empty Figma Design file:

```bash
npm run test:figma:desktop -- 'https://www.figma.com/design/<file-key>/<file-name>'
```

The command builds the test plugin, opens the target file and selects
**Export Prod UI Tests** through the macOS Accessibility API. The plugin
drives its visible controls with DOM clicks and keyboard events, then
sends the outcome to the terminal over localhost. Figma's native export
and page-editing APIs run inside the desktop app. The command exits with
a nonzero status if a scenario fails or Figma sends no report.

The launcher requires Accessibility to report the requested file key in the
active window. It stops if Figma does not expose the key or if the file does
not match.

## CI

The [CI workflow](../.github/workflows/ci.yml) validates branch name, title
and source commits for pull requests. It runs `dev/check.sh` with Node.js
24 for pull requests and pushes to the default branch. The `checks` job
runs the required reuse suite, DOM flows and coverage thresholds, and
compiles the UI-test plugin. Figma Desktop runs separately; compiling the
test plugin does not run its scenarios. The repository owner can require
the `checks` status in GitHub branch protection. The release workflow
handles version tags.
