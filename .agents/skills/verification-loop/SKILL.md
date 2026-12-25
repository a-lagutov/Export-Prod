---
name: verification-loop
description: Apply the ECC verification workflow before delivery using the checks appropriate to the project's stack.
---

# ECC verification loop

After the session refresh, read `.local/workflow-sync/current/ecc/skills/verification-loop/SKILL.md` from the project root when available. Apply the project conventions in AGENTS.md and CONTRIBUTING.md. The instructions below also work offline.

This is a portable adaptation of the Everything Claude Code (ECC) verification workflow. Use commands from the project and its CI.

1. Build the affected targets. Run the type checker and linter where configured.
2. Run `dev/check.sh` and the relevant unit, integration, and end-to-end checks. Confirm the project tests actually ran. Use the coverage tool for the affected code.
3. Review the diff for accidental scope changes, sensitive data, compatibility breaks, and missing error handling. Use existing security checks when relevant.
4. Fix failures and repeat the affected checks. Report actual commands and outcomes. State which checks were skipped and why.
