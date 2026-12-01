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
- Document each function. Use JSDoc for public functions, hooks and
  utilities. Explain non-obvious logic near the code.
- In Python, use `snake_case` for functions and variables, `PascalCase`
  for classes, `UPPER_SNAKE_CASE` for constants and a leading underscore
  for private names. Use docstrings for public modules, classes and functions.
- Use ESLint and Prettier with the repository configuration. Write commit
  messages in English and keep user-facing plugin labels in Russian.

## Boundaries

Follow the dependency direction in [architecture](architecture.md).
Use shared config for values used by both Figma threads. Preserve Figma
message contracts, naming conventions and ZIP paths when making compatible
changes. Keep credentials, local environment overrides and generated
artifacts out of Git.
