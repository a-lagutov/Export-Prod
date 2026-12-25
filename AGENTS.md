# Instructions for development agents

Read the [README](README.md), [contributing guide](CONTRIBUTING.md) and [project rules](docs/project-rules.md). Check for additional instructions near the files you will change. Use the project's documented commands and conventions.

See the [architecture guide](docs/architecture.md) for the Figma threads, UI and release workflow.

## Honey and ECC

At session start run `python3 dev/ecc-sync.py --auto` from the repository root. Read the refreshed Markdown from `.local/workflow-sync/current/honey/skills/<skill>/SKILL.md` or `.local/workflow-sync/current/ecc/skills/<skill>/SKILL.md`. Use the bundled link for any skill missing from the snapshot. The snapshot also contains the selected ECC agents and common rules. Use the instructions relevant to the task. Project permissions, attribution and tool choices take precedence over upstream examples.

Apply [Honey](.agents/skills/honey/SKILL.md) by default. Honor the user's choice of intensity or request to turn Honey off. Keep normal project English in persistent artifacts and follow the project's documentation, safety, and delegation rules. The bundled Markdown supports mode changes within the conversation. Use Honey's persistence hooks only when the corresponding native plugin is installed. Treat optional Honey tools and agents as opt-in. Follow the [commit rules](CONTRIBUTING.md#commits) for commit messages. Review correctness and regressions first. Use [Honey Review](.agents/skills/honey-review/SKILL.md) for a focused pass on unnecessary code and prose.

Use the Everything Claude Code (ECC) [TDD workflow](.agents/skills/tdd-workflow/SKILL.md) for behavior changes, the [migration skill](.agents/skills/migration/SKILL.md) for compatibility-sensitive transitions, and the [verification loop](.agents/skills/verification-loop/SKILL.md) before delivery. These are local Markdown instructions that any agent can follow directly.

Use [Creative banner delivery](.agents/skills/creative-banner-delivery/SKILL.md) for banner exports and GIF compression. The plugin embeds the quantizer and GIF encoder; do not require a separate service.

## Subagent delegation

- Delegate independent tasks with distinct questions or file ownership. Pass known entry points directly to avoid duplicate discovery.
- Start subagents without inherited chat history when the platform supports it. Inherit history only at the user's explicit request. Give each subagent a self-contained brief with the goal, necessary context, known files, and the completion criterion.
- Bound the search by path or component and state when to stop. Ask for concise findings, file and line references, and checks run.
- Use lightweight model and reasoning settings for routine work when configurable. Increase reasoning only for tasks that need deeper analysis.

## Before editing

Inspect the working tree, implementation, tests and dependencies. Reuse an existing solution when it meets the requirement. Preserve unrelated changes.

In a Git repository, check `git status --short --branch`, `git branch --show-current` and the commits since the intended base. Stay on the current branch when continuing the same task. For a separate task, propose a branch name and its base in one line. Obtain the owner's agreement before creating a branch, switching a dirty worktree or making a local commit. In a directory without Git, edit the requested files and initialize a repository only when the task calls for it.

## UI: reuse before redesign

For UI work, follow [UI quality checks](docs/ui-quality.md). Before editing, identify the existing component, a real caller, the applicable tokens, and the props or variants you will use. Reuse the public component when only its inputs differ; extend it compatibly if needed. Do not copy its markup or styles into a page. Use `frontend-design` only for decisions not covered by the project's components, tokens, or approved designs. Do not mark changed UI as verified without running the applicable checks; report any checks you could not run.

## Implement and verify

1. For complex work, write a short plan with observable acceptance criteria. Identify affected components in [architecture](docs/architecture.md). Record significant decisions in an [architecture decision record](docs/decisions/0000-template.md).
2. Start a behavior change with a failing test. Make the smallest change that passes, then refactor. Cover existing callers, stored data and public interfaces that could be affected.
3. Follow the [required code documentation rules](docs/project-rules.md#required-code-documentation) for every new named function, method, class, and interface or protocol. Update documentation when a contract changes.
4. Review the diff. Run `dev/check.sh` and the checks relevant to the change. Report the commands, results and any checks that still need a different environment. See [testing](docs/testing.md).
5. Follow the project's [commit rules](CONTRIBUTING.md#commits). Keep the configured Git author and committer. Fix hook failures before committing.

Use the private channel in [SECURITY.md](SECURITY.md) for vulnerability reports. Obtain explicit owner authorization before pushing, opening a pull or merge request, merging, deleting a remote branch or changing hosting settings.
