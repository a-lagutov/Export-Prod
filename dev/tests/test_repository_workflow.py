"""Exercise development scripts in isolated temporary Git repositories."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from test_git_hooks import AI_TRAILERS, copy_hooks

TEMPLATE = Path(__file__).resolve().parents[2]
CONFIG_PATH = Path("dev/hooks/config.json")


class RepositoryWorkflowTest(unittest.TestCase):
    """Verify initialization, commits and CI using real Git history."""

    def setUp(self):
        """Create an isolated repository and configure a test author."""
        temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(temp_dir.cleanup)
        self.root = Path(temp_dir.name)
        self.repo = self.root / "repo"
        self.repo.mkdir()
        self.env = {key: value for key, value in os.environ.items() if not key.startswith(("GIT_", "MR_"))}
        self.env.update(GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull)
        self.copy_template(self.repo)
        self.git("init", "-q", "-b", "main")
        self.git("config", "user.name", "Test Author")
        self.git("config", "user.email", "author@corp.example")

    def copy_template(self, destination):
        """Copy just the files used by entry points to avoid recursive test runs."""
        (destination / "README.md").write_text("# {{PROJECT_NAME}}\n", encoding="utf-8")
        (destination / "dev/tests").mkdir(parents=True)
        shutil.copy2(TEMPLATE / "dev/tests/test_git_hooks.py", destination / "dev/tests")
        copy_hooks(destination / "dev/hooks")
        for filename in ("init.sh", "check.sh", "check-mr-rules.py"):
            shutil.copy2(TEMPLATE / "dev" / filename, destination / "dev" / filename)

    def run_command(self, *arguments, cwd=None, expected=0, **extra_env):
        """Run a command in the fixture and report diagnostics when it fails."""
        result = subprocess.run(
            arguments, cwd=cwd or self.repo, env={**self.env, **extra_env},
            capture_output=True, text=True, timeout=15,
        )
        self.assertEqual(result.returncode, expected, result.stdout + result.stderr)
        return result.stdout.strip()

    def git(self, *arguments, **options):
        """Run Git inside the temporary repository."""
        return self.run_command("git", *arguments, **options)

    def test_init_replaces_name_literally(self):
        """Preserve literal slashes, backslashes and ampersands in project names."""
        name = r"Tools / Design & Motion \ Lab"
        self.run_command("bash", "dev/init.sh", "--name", name)
        self.assertEqual((self.repo / "README.md").read_text(encoding="utf-8"), f"# {name}\n")

    def test_init_preserves_configuration_and_language_rules_on_repeat(self):
        """Keep custom protection settings and avoid duplicating language rules."""
        rules_source = self.root / "language-rules"
        (rules_source / "python").mkdir(parents=True)
        (rules_source / "python/coding.md").write_text("Rules\n", encoding="utf-8")
        self.run_command(
            "bash", "dev/init.sh", "--name", "Test", "--branch", "trunk",
            "--domain", "corp.example", "--lang", "python", PROJECT_RULES_DIR=str(rules_source),
        )
        config_file = self.repo / CONFIG_PATH
        expected_config = json.loads(config_file.read_text(encoding="utf-8"))
        expected_config["protected_branches"].append("release")
        expected_config["allowed_email_domains"].append("other.example")
        config_file.write_text(json.dumps(expected_config), encoding="utf-8")
        self.run_command(
            "bash", "dev/init.sh", "--name", "Test", "--lang", "python", PROJECT_RULES_DIR=str(rules_source),
        )
        self.assertEqual(json.loads(config_file.read_text(encoding="utf-8")), expected_config)
        rules_dir = self.repo / "docs/rules/python"
        self.assertEqual([file.relative_to(rules_dir) for file in rules_dir.rglob("*.md")], [Path("coding.md")])

    def test_init_does_not_replace_existing_hooks_path(self):
        """Preserve an existing hook manager during setup."""
        self.git("config", "core.hooksPath", "custom/hooks")
        self.run_command("bash", "dev/init.sh", "--name", "Test")
        self.assertEqual(self.git("config", "core.hooksPath"), "custom/hooks")

    def test_init_preserves_inherited_hook_manager(self):
        """Keep the user's global hooks active without writing a local override."""
        global_config = self.root / "user.gitconfig"
        self.env["GIT_CONFIG_GLOBAL"] = str(global_config)
        self.git("config", "--global", "core.hooksPath", "user/hooks")
        original = global_config.read_bytes()
        self.run_command("bash", "dev/init.sh", "--name", "Test")
        self.assertEqual(global_config.read_bytes(), original)
        self.git("config", "--local", "--get", "core.hooksPath", expected=1)
        self.assertEqual(self.git("config", "--get", "core.hooksPath"), "user/hooks")

    def test_check_does_not_install_hooks(self):
        """Run checks without modifying Git configuration."""
        self.run_command("bash", "dev/check.sh", "--hooks")
        self.git("config", "--get", "core.hooksPath", expected=1)

    def test_init_works_in_linked_worktree(self):
        """Recognize the .git file in a linked worktree."""
        self.git("commit", "--allow-empty", "-qm", "chore: bootstrap repository")
        worktree = self.root / "worktree"
        self.git("worktree", "add", "-qb", "fix/setup", str(worktree))
        self.copy_template(worktree)
        git_trace = self.root / "git.trace"
        self.run_command("bash", "dev/init.sh", "--name", "Test", cwd=worktree, GIT_TRACE=str(git_trace))
        self.assertTrue((worktree / ".git").is_file())
        self.assertEqual(self.git("config", "core.hooksPath", cwd=worktree), "dev/hooks")
        self.assertNotIn("built-in: git init", git_trace.read_text(encoding="utf-8"))

    def test_commit_hooks_enforce_branch_identity_and_trailers(self):
        """Run both commit hooks through the configured hook path."""
        self.git("commit", "--allow-empty", "-qm", "chore: bootstrap repository")
        self.run_command("bash", "dev/init.sh", "--name", "Test", "--domain", "corp.example")
        self.git("commit", "--allow-empty", "-qm", "fix: protect main", expected=1)
        self.git("switch", "-qc", "fix/setup")
        self.git("config", "user.email", "author@evilcorp.example")
        self.git("commit", "--allow-empty", "-qm", "fix: enforce domain", expected=1)
        self.git("config", "user.email", "author@corp.example")
        self.git("commit", "--allow-empty", "-qm", "fix: reject partial AI\n\nAI-Model: test", expected=1)
        self.git("commit", "--allow-empty", "-qm", f"fix: record AI assistance\n\n{AI_TRAILERS}")

    def test_push_hook_checks_the_destination_branch(self):
        """Permit a push to a local bare repository only for a valid branch."""
        self.git("commit", "--allow-empty", "-qm", "chore: bootstrap repository")
        self.git("switch", "-qc", "fix/setup")
        self.run_command("bash", "dev/init.sh", "--name", "Test")
        remote = str(self.root / "origin.git")
        self.git("init", "--bare", "-q", remote)
        self.git("push", "-q", remote, "HEAD:refs/heads/main", expected=1)
        self.git("push", "-q", remote, "HEAD:refs/heads/fix/setup")

    def test_ci_checks_source_commits_without_the_synthetic_merge(self):
        """Check source commits and exclude the synthetic merge commit."""
        self.git("commit", "--allow-empty", "-qm", "chore: bootstrap repository")
        self.git("switch", "-qc", "fix/setup")
        self.git("commit", "--allow-empty", "-qm", f"fix: record AI assistance\n\n{AI_TRAILERS}")
        source_sha = self.git("rev-parse", "HEAD")
        self.git("commit", "--allow-empty", "-qm", "fix: reject partial AI\n\nAI-Model: test")
        invalid_source_sha = self.git("rev-parse", "HEAD")
        self.git("switch", "-q", "main")
        self.git("commit", "--allow-empty", "-qm", "docs: update main")
        base_sha = self.git("rev-parse", "HEAD")
        self.git("merge", "--no-ff", "-q", "-m", "merge synthetic result", "fix/setup")

        ci_env = {"MR_SOURCE_BRANCH": "fix/setup", "MR_BASE_SHA": base_sha, "MR_TITLE": "Draft: fix: record AI"}
        command = (sys.executable, "dev/check-mr-rules.py")
        self.run_command(*command, **ci_env, MR_HEAD_SHA=source_sha)
        self.run_command(*command, **ci_env, MR_HEAD_SHA=invalid_source_sha, expected=1)
