#!/usr/bin/env bash
# Run the same checks locally and in CI. Use --hooks for the infrastructure tests only.
# CHECK_CMD in dev/project.conf overrides project-root stack detection.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

hooks_only=false
case "${1:-}" in
  "") ;;
  --hooks) hooks_only=true ;;
  *) echo "Usage: dev/check.sh [--hooks]" >&2; exit 2 ;;
esac

if [[ "$hooks_only" == false && -f dev/ecc-sync.py ]]; then
  python3 dev/ecc-sync.py --auto
fi

echo "== Git hook tests =="
python3 -m unittest discover -s dev/tests -q

if [[ "$hooks_only" == true ]]; then
  exit 0
fi

# Run generator tests only in the template distribution.
if [[ -f dev/new_project.py && -f tests/test_new_project.py ]]; then
  python3 -m unittest discover -s tests -p test_new_project.py -q
fi

CHECK_CMD=""
# shellcheck disable=SC1091
[[ -f dev/project.conf ]] && source dev/project.conf

# Select the default command for the first recognized root manifest.
detect_check_command() {
  if [[ -f Makefile ]] && grep -qE '^check:' Makefile; then echo "make check"
  elif [[ -f pyproject.toml || -f requirements.txt || -f setup.py ]]; then echo "python3 -m pytest -q"
  elif [[ -f package.json ]]; then echo "npm test --silent"
  elif [[ -f go.mod ]]; then echo "go vet ./... && go test ./..."
  elif [[ -f Cargo.toml ]]; then echo "cargo test"
  elif [[ -f gradlew ]]; then echo "./gradlew check"
  elif [[ -f pom.xml ]]; then echo "mvn -q verify"
  elif [[ -f Package.swift ]]; then echo "swift test"
  elif compgen -G "*.csproj" >/dev/null || compgen -G "*.sln" >/dev/null; then echo "dotnet test"
  elif [[ -f mix.exs ]]; then echo "mix test"
  elif [[ -f Gemfile ]]; then echo "bundle exec rake test"
  elif [[ -f composer.json ]]; then echo "composer test"
  else echo ""
  fi
}

if [[ -z "$CHECK_CMD" ]]; then
  CHECK_CMD="$(detect_check_command)"
fi

if [[ -z "$CHECK_CMD" ]]; then
  echo "Starter checks passed. No project check was detected. Set CHECK_CMD in dev/project.conf."
  exit 0
fi

echo "== Project check: $CHECK_CMD =="
bash -c "$CHECK_CMD"
