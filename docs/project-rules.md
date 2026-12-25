# Project rules

## Toolchain

Use Node.js 24 LTS (24.15.0 or later) and npm for the Figma plugin. Install
dependencies from `package-lock.json` with `npm ci`. Repository scripts use
Bash, Git and Python 3.9 or newer. The lint-staged hook requires Git 2.32 or
newer. See the [testing guide](testing.md) for project and hook checks.

## Coding conventions

- Use descriptive names. In JavaScript and TypeScript, use `camelCase`
  for functions and variables, `PascalCase` for Preact components and
  `UPPER_SNAKE_CASE` for constants.
- In Python, use `snake_case` for functions and variables, `PascalCase`
  for classes, `UPPER_SNAKE_CASE` for constants and a leading underscore
  for private names.
- Use ESLint and Prettier with the repository configuration. Write commit
  messages in English. Keep interface copy in `src/shared/i18n` with
  corresponding Russian and English entries. Use typed parameters and plural
  forms for dynamic messages.

## UI components and tokens

- Use the public `@create-figma-plugin/ui` imports for Figma-native controls and
  the existing components in [`src/shared/ui`](../src/shared/ui) for plugin-wide
  behavior. For example, `SearchInput` is used by `SectionTreePanel` and
  `ResizeLimitsHeader`; reuse it for filtering instead of rebuilding its markup.
- Use Figma's `--figma-color-*` theme tokens and the UI library's spacing scale
  (`--space-*`, `VerticalSpace`). See the shell styles in
  [`src/app/index.tsx`](../src/app/index.tsx) and the configured window sizes in
  [`src/shared/config/index.ts`](../src/shared/config/index.ts). Follow
  [UI reuse and verification](ui-quality.md) for changed interfaces.

## Required code documentation

Document every new named function, method, class, and interface or equivalent
protocol. This includes private helpers, hooks, components, and test utilities.
Update existing documentation when its contract changes; do not backfill
unrelated code. Describe purpose and any non-obvious inputs, results, errors,
or side effects. Do not restate the signature.

| Language | Format |
| --- | --- |
| JavaScript and TypeScript (including JSX/TSX) | JSDoc (`/** … */`); use `@param`, `@returns`, and `@throws` where applicable. |
| Python | Docstrings for modules, classes, functions, and methods. |
| Swift | `///` documentation comments; use `- Parameters:`, `- Returns:`, and `- Throws:` where applicable. |
| Bash and shell scripts | `#` comments above each function; document arguments, output, and meaningful exit codes. |
| CSS and CI/configuration | Document new reusable components, jobs, or settings when their purpose or constraints are not obvious. Use comments where the format allows them; otherwise use the nearest guide. |

In a PR, the `checks` CI job rejects new undocumented declarations and
removed documentation in supported code. It compares committed changes against
the PR merge base and does not require backfilling old declarations. Run locally
with `node dev/check-docs.cjs <target-ref> [head]` after committing your changes.
The check verifies presence, not accuracy or completeness. Swift and shell checks
cover the declaration forms used in this repository. Reviewers still verify
contracts, doc quality, and CSS/CI/configuration comments.

## Boundaries

Follow the dependency direction in [architecture](architecture.md).
Use shared config for values used by both Figma threads. Preserve Figma
message contracts, naming conventions and ZIP paths when making compatible
changes. Keep credentials, local environment overrides and generated
artifacts out of Git.
