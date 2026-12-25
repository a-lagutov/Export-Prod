# UI reuse and verification

Use this workflow for new or changed frontend UI. The template does not choose a UI framework or install test dependencies.

## Before editing

1. Read the component and token sources in [project rules](project-rules.md). If they are not documented, inspect the project and record their real paths, public imports, and representative callers or stories. In a monorepo, use the rules for the affected app.
2. In the plan, name the existing component, a caller, the props or variants needed, and the relevant tokens. Read the component API and caller before writing new markup. Keep variations in the existing API when they differ only in data, text, state, or actions. If the API needs an extension, preserve existing defaults and test an existing caller. Document why a genuinely new component cannot use an existing one.
3. Follow approved designs and use project tokens for spacing, sizing, and color. Use `frontend-design` for choices left open by those constraints, not to replace the design system.

## Verify component reuse

Use a render or integration test in the project's existing stack. Pick a shared component with multiple callers. Where the runner supports it, substitute the shared public component with a test double that renders a distinct marker and captures the inputs. Render the real pages or feature wrappers, not the shared component in isolation.

| Example caller | Contract to assert |
| --- | --- |
| Catalog | The shared `ProductCard` renders once per fixture item with its item ID and `catalog` variant. |
| Favorites | The same `ProductCard` renders once per fixture item with its item ID and `favorite` variant. |

Assert the exact item IDs and meaningful props or observable variant behavior. If the page could render both the shared instance and a local copy, also assert the total item count in the relevant container, including items without the marker. An import check, an isolated component test, or a screenshot alone does not establish reuse. When a render test cannot observe component identity, use a targeted framework-aware static check for the canonical component at the named call sites and a separate rendering test for its behavior.

**Prove the check fails:** in a disposable copy or temporary edit, replace a covered shared instance with equivalent local markup and confirm the reuse test fails for the missing shared instance. Restore the code and confirm it passes. If checking for double rendering, also verify that adding an extra item fails the count assertion.

## Verify layout and UX separately

- **Layout:** render the changed UI at the project's mobile and desktop widths with stable fixtures. Compare against an approved reference or screenshot baseline. For rules that must hold, assert measured token gaps, consistent button heights within a variant, common alignment edges, and no unintended horizontal overflow. Do not accept a new visual baseline without reviewing it.
- **UX:** exercise the primary user action and relevant alternate states (empty, loading, error, retry, keyboard interaction). Verify what the user sees and can do, not just CSS or markup. Keep unchanged states or callers covered when extending a component.

## Enforce in CI

Add the actual UI test command and covered routes to [testing](testing.md). Run the checks via `dev/check.sh` (using `CHECK_CMD` when needed) or a dedicated CI job. Make the job fail on test failures and confirm it also fails if the required suite is missing or not executed. Keep it mandatory for frontend changes using required checks on GitHub or merge checks on GitLab; the repository owner must configure that enforcement on the host. A passing starter-only job does not verify UI.
