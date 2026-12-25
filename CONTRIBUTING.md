# Contributing

Read the [README](README.md) for setup and the [project rules](docs/project-rules.md) for conventions. Run `dev/check.sh` before committing.

## Getting started

```bash
git clone https://github.com/a-lagutov/export-prod.git
cd export-prod
npm ci
npm run watch
```

Use Node.js 24 LTS (24.15.0 or later) and Python 3.9 or newer. In Figma, import the manifest at
`dist/manifest.json`. See the [testing guide](docs/testing.md) for checks.

## Hooks

The `npm ci` prepare step installs Husky. Run `npm run prepare` to reinstall it.
Husky dispatches the shared checks in [dev/hooks](dev/hooks). A successful
pre-commit check then runs ESLint and Prettier on applicable staged files
under `src/`. Running `dev/check.sh` leaves the hook configuration alone.

| Hook | What it checks |
| --- | --- |
| `pre-commit` | Branch name, protected branches and the author's and committer's email domains when configured |
| `commit-msg` | Conventional Commit header, length limits, message style and optional attribution fields |
| `pre-push` | Branch names and pushes to protected branches; the hook skips deletion records |

Branch names, commit types, allowed email domains and length limits are configurable in [dev/hooks/config.json](dev/hooks/config.json). Fix failures at their source. Do not bypass hooks with `--no-verify`. The CI review check also validates the request title, branch and individual commits.

## Branches

Use one branch per task. Start from the current default branch unless your change depends on another open branch. Use `<type>/<kebab-case>` names such as `fix/menu-focus` or `docs/testing-guide`. For an initialized remote with its default branch available locally:

```bash
git fetch --prune
git switch -c fix/menu-focus origin/HEAD
```

For initial publication of a new local repository, agree on the bootstrap process with the owner. Once published, keep the default branch protected and merge reviewed work with a linear history. Rebase dependent work before merging it. After a confirmed merge, remove the local task branch with `git branch -d` when appropriate.

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org/). Choose an English imperative subject and a scope when it helps identify the affected component:

```text
fix(parser): reject an empty header
```

Default types are `feat`, `fix`, `refactor`, `perf`, `docs`, `test`, `chore`, `build`, `ci`, `style` and `revert`. Aim for 50 characters in the header; the default maximum is 72. Omit the trailing period, emoji and filler such as “this commit,” “now” or “as requested.” Separate the body from the header with a blank line. Explain the reason, compatibility impact or issue reference when useful. Wrap ordinary body lines at 72 characters.

Preserve the configured author and committer. A standard `Co-authored-by: Name <email>` trailer can stand alone. Model and reasoning metadata are optional. If you choose to provide either field, put `AI-Model`, `AI-Reasoning-Effort` and a valid `Co-authored-by` trailer together in the final trailer block. Use the actual contributor's details and `unknown` for an unavailable metadata value.

Fold review fixes into the relevant commit when appropriate. Local `fixup!` commits are supported; autosquash them before submitting. Coordinate history changes with other contributors. Use `--force-with-lease` only on your own branch and only with authorization.

## Pull requests

Open a pull request against `main` using the [GitHub template](.github/PULL_REQUEST_TEMPLATE.md). Format the title like a commit header. A draft title may use the `Draft:` prefix. Explain what changed for the user, why, how you checked it and any migration steps. Include the commands a reviewer can repeat. Remove unused template prompts.

Missing [required code documentation](docs/project-rules.md#required-code-documentation) blocks approval. Review new declarations and changed contracts; require fixes in the same pull request.

Obtain authorization before pushing or opening the request. Wait for checks, address review comments and obtain the owner's decision before merging. Never commit secrets, private keys, credentials or local environment files.

## Reporting Bugs

Open a GitHub issue using the **Bug report** template.

## Suggesting Features

Open a GitHub issue using the **Feature request** template.
