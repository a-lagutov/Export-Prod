---
tracker:
  kind: github
  provider:
    repo: a-lagutov/export-prod
    token: $EXPORT_PROD_GITHUB_TOKEN
  required_labels: [codex]
  active_states: [open]
  terminal_states: [closed]
polling:
  interval_ms: 10000
observability:
  dashboard_enabled: false
workspace:
  root: .local/symphony/github-workspaces
hooks:
  after_create: |
    env -u EXPORT_PROD_GITHUB_TOKEN GIT_TERMINAL_PROMPT=0 git clone --branch chore/update-dependencies https://github.com/a-lagutov/export-prod.git .
agent:
  max_concurrent_agents: 1
  max_turns: 2
codex:
  command: env -u EXPORT_PROD_GITHUB_TOKEN codex app-server
  thread_sandbox: workspace-write
  approval_policy: never
  read_timeout_ms: 30000
---

Work on GitHub issue a-lagutov/export-prod#{{ issue.id }} in this
isolated checkout. Read the repository's `AGENTS.md` before working.
Write all issue comments in English, regardless of the issue's language.

Title: {{ issue.title }}

{{ issue.description }}

Use the issue description for task requirements. Keep Git changes in the
issue checkout for review. Obtain explicit owner authorization before
committing, pushing, opening a pull request, or merging.

For a new task that changes repository files, propose one branch name and
its base. Use the default branch for independent tasks and the approved
dependency branch for dependent tasks. Use the repository's
`<type>/<kebab-case>` format with a type from
`dev/hooks/config.json` and a short English slug, for example
`fix/exp-12-png-limit`. Obtain owner agreement before creating the branch.
Keep the approved branch for work already in progress. For read-only issues,
use the existing checkout. Record the starting base commit before editing.

Use `github_api` to read `/repos/a-lagutov/export-prod/issues/{{ issue.id }}`
and its `/comments` before working. Use the same issue for all tracker actions.
Stop if it is closed or lacks the `codex` label. Recognize existing result
and approval-request comments only when the author is
`export-prod-symphony[bot]` and the corresponding marker is present.
If a result already exists, skip work and remove only the `codex` label.

If branch approval is missing, post a comment with the proposed name and base
and marker `<!-- symphony-branch-approval -->`. Ask the repository owner to
approve in the issue and reapply the `codex` label. On relaunch, read the
owner's reply. Reuse an existing matching request while approval is pending.
Confirm the request is visible, remove only the `codex` label, and end the
run without editing files or posting a result.

When finished, reread the issue and comments. If the issue is still open and
has the `codex` label, post one comment headed `Symphony result` with marker
`<!-- symphony-result -->`, the outcome, checks and recorded base commit.
Keep private information, secrets and local paths out of the public issue.
If posting times out, check the author and marker before retrying. Once confirmed,
remove only the `codex` label to hand the open issue back for manual review.
