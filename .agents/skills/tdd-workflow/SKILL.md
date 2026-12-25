---
name: tdd-workflow
description: Apply the ECC test-driven development workflow to a feature, bug fix, or behavior-preserving refactor in any language.
---

# ECC test-driven development

After the session refresh, read `.local/workflow-sync/current/ecc/skills/tdd-workflow/SKILL.md` from the project root when available. Apply the project conventions in AGENTS.md and CONTRIBUTING.md. The instructions below also work offline.

This is a portable adaptation of the Everything Claude Code (ECC) workflow. Use the project's existing test runner.

1. Translate the requirement into an observable outcome. For a bug, capture the triggering input and the expected behavior through the entry point callers use.
2. Run the smallest test that exercises it. Confirm it fails for the intended reason. For a behavior-preserving refactor, first establish passing characterization tests for existing behavior.
3. Make the smallest change that satisfies the test. Rerun it and the related suite.
4. Refactor with the suite passing. Add integration or end-to-end coverage where the behavior crosses a real boundary. Measure the project's coverage target as described in the [testing guide](../../../docs/testing.md).
