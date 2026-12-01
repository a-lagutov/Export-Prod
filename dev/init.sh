#!/usr/bin/env bash
# Initialize a fresh starter copy. Preserve settings when the relevant option is omitted.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

name=""
lang=""
domain=""
branch=""
set_domain=false

while [[ $# -gt 0 ]]; do
  if [[ $# -lt 2 || "$2" == --* ]]; then
    echo "Missing value for $1." >&2
    exit 2
  fi
  case "$1" in
    --name) name="$2" ;;
    --lang) lang="$2" ;;
    --domain) domain="$2"; set_domain=true ;;
    --branch) branch="$2" ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
  shift 2
done

if [[ -z "$name" ]]; then
  echo "Pass --name to set the project name." >&2
  exit 2
fi
if [[ -n "$lang" && ! "$lang" =~ ^[a-zA-Z0-9][a-zA-Z0-9._+#-]*$ ]]; then
  echo "--lang must be a single language directory name." >&2
  exit 2
fi
if [[ -n "$branch" ]]; then
  git check-ref-format --branch "$branch" >/dev/null
fi

# Linked worktrees use a .git file. Avoid initializing inside a parent repository.
if [[ ! -e .git ]]; then
  if git rev-parse --git-dir >/dev/null 2>&1; then
    echo "Run initialization at the project root, outside any parent repository." >&2
    exit 1
  fi
  git init -q -b "${branch:-main}"
fi

# Preserve the effective hook manager, including executable hooks in the default directory.
hooks_path="$(git config --get core.hooksPath || true)"
if [[ -z "$hooks_path" ]]; then
  hooks_directory="$(git rev-parse --git-path hooks)"
  for hook_file in "$hooks_directory"/*; do
    if [[ -f "$hook_file" && -x "$hook_file" && "$hook_file" != *.sample ]]; then
      hooks_path="$hooks_directory"
      break
    fi
  done
fi
if [[ -z "$hooks_path" ]]; then
  git config --local core.hooksPath dev/hooks
elif [[ "$hooks_path" != dev/hooks ]]; then
  echo "Kept hooks path $hooks_path. Chain dev/hooks through the existing hook manager."
fi
chmod +x dev/hooks/pre-commit dev/hooks/commit-msg dev/hooks/pre-push dev/check.sh dev/check-mr-rules.py

python3 - "$name" "$branch" "$domain" "$set_domain" "$lang" "${PROJECT_RULES_DIR:-}" <<'PYTHON'
"""Fill in explicit settings while preserving existing project configuration."""
import json
import shutil
import sys
from pathlib import Path

name, branch, domain, set_domain, language, rules_root = sys.argv[1:]
path = Path("dev/hooks/config.json")
config = json.loads(path.read_text(encoding="utf-8"))
if branch and branch not in config["protected_branches"]:
    config["protected_branches"].append(branch)
if set_domain == "true":
    config["allowed_email_domains"] = [domain] if domain else []
if branch or set_domain == "true":
    path.write_text(json.dumps(config, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

for document in (Path("README.md"), Path("SECURITY.md")):
    if document.is_file():
        content = document.read_text(encoding="utf-8")
        if "{{PROJECT_NAME}}" in content:
            document.write_text(content.replace("{{PROJECT_NAME}}", name), encoding="utf-8")

if language:
    source_dir = Path(rules_root) / language
    target_dir = Path("docs/rules") / language
    target_dir.mkdir(parents=True, exist_ok=True)
    if rules_root and source_dir.is_dir():
        for source in source_dir.rglob("*"):
            target = target_dir / source.relative_to(source_dir)
            # Keep rules customized in this project on subsequent runs.
            if source.is_file() and not target.exists():
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, target)
    else:
        print(f"Add language-specific rules in {target_dir}.")
PYTHON

if [[ -f dev/ecc-sync.py ]]; then
  python3 dev/ecc-sync.py --auto
fi

echo "Local setup complete. Fill in project details and SECURITY.md, then run dev/check.sh."
