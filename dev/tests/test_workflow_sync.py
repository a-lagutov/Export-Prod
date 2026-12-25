"""Exercise workflow synchronization against local Git remotes."""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "ecc-sync.py"
UPSTREAMS = {
    "ecc": "https://github.com/affaan-m/ECC.git",
    "honey": "https://github.com/Green-PT/honey-for-devs.git",
}
SKILLS = {
    "ecc": ("tdd-workflow", "verification-loop"),
    "honey": ("honey", "honey-review"),
}


class WorkflowSyncTest(unittest.TestCase):
    """Verify the real synchronization command without reaching the network."""

    def setUp(self):
        """Set up two local upstream repositories and separate shipped fallback files."""
        self.assertTrue(SCRIPT.is_file(), "The dev/ecc-sync.py entry point is missing")
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.project = self.root / "project"
        (self.project / "dev").mkdir(parents=True)
        shutil.copy2(SCRIPT, self.project / "dev")
        shutil.copy2(SCRIPT.with_suffix(".items"), self.project / "dev")
        self.current = self.project / ".local/workflow-sync/current"
        self.fallback = self.project / ".agents/skills"
        self.env = {
            name: value for name, value in os.environ.items()
            if not name.startswith(("GIT_", "ECC_SYNC_", "WORKFLOW_SYNC_")) and name != "CI"
        }
        self.env.update(
            GIT_CONFIG_GLOBAL=str(self.root / "test.gitconfig"),
            GIT_CONFIG_NOSYSTEM="1", GIT_ALLOW_PROTOCOL="file", GIT_TERMINAL_PROMPT="0",
        )
        self.upstreams = {}
        for family, url in UPSTREAMS.items():
            repository = self.root / f"{family}-upstream"
            repository.mkdir()
            self.upstreams[family] = repository
            self.git(repository, "init", "-q", "-b", "main")
            self.git(repository, "config", "user.name", "Workflow Test")
            self.git(repository, "config", "user.email", "workflow@example.com")
            self.git(repository, "config", "--global", f"url.{repository.as_uri()}.insteadOf", url)
            for skill in SKILLS[family]:
                self.write_skill(repository / "skills", skill, "first upstream version")
                self.write_skill(self.fallback, skill, "shipped fallback")
            if family == "ecc":
                (repository / "rules/common").mkdir(parents=True)
                (repository / "rules/common/testing.md").write_text("# Common testing rules\n", encoding="utf-8")
                (repository / "agents").mkdir()
                for agent in ("planner", "code-reviewer", "tdd-guide"):
                    (repository / "agents" / f"{agent}.md").write_text(f"# {agent}\n", encoding="utf-8")
            self.commit(repository)

    def write_skill(self, skills_directory, skill, version):
        """Write a minimal valid skill with a visible version marker."""
        destination = skills_directory / skill / "SKILL.md"
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_text(f"---\nname: {skill}\ndescription: Test skill\n---\n# {skill}\n\n{version}\n", encoding="utf-8")

    def run_command(self, *arguments, cwd=None, expect_success=True):
        """Run the command with network Git transports disabled."""
        result = subprocess.run(
            arguments, cwd=cwd or self.root, env=self.env, capture_output=True,
            text=True, timeout=30,
        )
        self.assertEqual(result.returncode == 0, expect_success, result.stdout + result.stderr)

    def git(self, repository, *arguments):
        """Run Git within the requested local fixture."""
        self.run_command("git", *arguments, cwd=repository)

    def commit(self, repository):
        """Commit a version that a subsequent clone or fetch can see."""
        self.git(repository, "add", "--all")
        self.git(repository, "commit", "-qm", "test: update upstream fixtures")

    def sync(self, *arguments, **options):
        """Run the public CLI from outside the project directory."""
        self.run_command(sys.executable, str(self.project / "dev/ecc-sync.py"), *arguments, **options)

    def snapshot(self, directory):
        """Read a published tree without including filesystem timestamps."""
        return {
            path.relative_to(directory): path.read_bytes()
            for path in directory.rglob("*") if path.is_file()
        }

    def update_upstreams(self):
        """Publish new versions of a required skill in both upstreams."""
        self.write_skill(self.upstreams["ecc"] / "skills", "tdd-workflow", "second ECC version")
        self.write_skill(self.upstreams["honey"] / "skills", "honey", "second Honey version")
        for repository in self.upstreams.values():
            self.commit(repository)

    def test_force_refreshes_both_upstreams_and_preserves_shipped_fallbacks(self):
        """Publish the updated upstream content outside the project's shipped skills."""
        shipped = self.snapshot(self.fallback)
        self.sync("--force")
        self.update_upstreams()
        self.sync("--force")
        for family, skill, version in (
            ("ecc", "tdd-workflow", "second ECC version"),
            ("honey", "honey", "second Honey version"),
        ):
            local_skill = self.current / family / "skills" / skill / "SKILL.md"
            self.assertIn(version, local_skill.read_text(encoding="utf-8"))
        for agent in ("planner", "code-reviewer", "tdd-guide"):
            self.assertTrue((self.current / "ecc/agents" / f"{agent}.md").is_file())
        self.assertTrue((self.current / "ecc/rules/common/testing.md").is_file())
        self.assertEqual(self.snapshot(self.fallback), shipped)

    def test_auto_refreshes_only_a_missing_or_stale_snapshot(self):
        """Reuse a fresh snapshot and fetch the new upstream content after it expires."""
        self.sync("--auto")
        fresh = self.snapshot(self.current)
        self.assertTrue(fresh)
        self.update_upstreams()
        self.sync("--auto")
        self.assertEqual(self.snapshot(self.current), fresh)
        os.utime(self.current / "revisions.json", (0, 0))
        self.sync("--auto")
        self.assertNotEqual(self.snapshot(self.current), fresh)

    def test_auto_refresh_replaces_a_fresh_legacy_snapshot(self):
        """Refresh after upgrading from Caveman, even inside the freshness window."""
        self.sync("--force")
        state = self.current / "revisions.json"
        revisions = json.loads(state.read_text(encoding="utf-8"))
        revisions["caveman"] = revisions.pop("honey")
        (self.current / "honey").rename(self.current / "caveman")
        state.write_text(json.dumps(revisions), encoding="utf-8")

        self.sync("--auto")
        revisions = json.loads(state.read_text(encoding="utf-8"))
        self.assertIn("honey", revisions)
        self.assertNotIn("caveman", revisions)
        self.assertTrue((self.current / "honey/skills/honey/SKILL.md").is_file())

    def test_missing_upstream_skill_preserves_the_last_good_snapshot(self):
        """Reject an incomplete upstream checkout without publishing a partial refresh."""
        self.sync("--force")
        previous = self.snapshot(self.current)
        self.assertTrue(previous)
        self.update_upstreams()
        repository = self.upstreams["ecc"]
        self.git(repository, "rm", "skills/tdd-workflow/SKILL.md")
        self.commit(repository)
        self.sync("--force", expect_success=False)
        self.assertEqual(self.snapshot(self.current), previous)

    def test_force_repairs_a_missing_cached_file_at_the_same_revision(self):
        """Rebuild corrupted cache content even when both upstream revisions are unchanged."""
        self.sync("--force")
        previous = self.snapshot(self.current)
        missing_skill = self.current / "ecc/skills/tdd-workflow/SKILL.md"
        missing_skill.unlink()
        self.sync("--force")
        self.assertEqual(self.snapshot(self.current), previous)

    @unittest.skipUnless(os.name == "posix", "This fixture holds a POSIX advisory lock")
    def test_competing_sync_preserves_the_published_snapshot(self):
        """Keep the previous snapshot while another process holds the refresh lock."""
        import fcntl

        self.sync("--force")
        previous = self.snapshot(self.current)
        self.update_upstreams()
        with (self.current.parent / "refresh.lock").open("a+b") as lock:
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            self.sync("--force", expect_success=False)
            self.sync("--auto", "--force")
            self.assertEqual(self.snapshot(self.current), previous)
        self.sync("--force")
        self.assertNotEqual(self.snapshot(self.current), previous)

    def test_transport_failure_is_fatal_for_explicit_sync_only(self):
        """Keep the last good snapshot on transport failure in either mode."""
        self.sync("--force")
        previous = self.snapshot(self.current)
        self.assertTrue(previous)
        self.update_upstreams()
        self.upstreams["honey"].rename(self.root / "unavailable")
        self.sync("--force", expect_success=False)
        self.assertEqual(self.snapshot(self.current), previous)
        self.sync("--auto", "--force")
        self.assertEqual(self.snapshot(self.current), previous)

    def test_native_runner_receives_only_project_local_install_destinations(self):
        """Validate the pinned runner handoff with an offline, self-contained test double."""
        tool = self.root / "ecc-sync"
        (tool / "snippets").mkdir(parents=True)
        bundled_items = (self.project / "dev/ecc-sync.items").read_text(encoding="utf-8").splitlines()
        manifest = "\n".join(f"{line}|~/.claude" for line in bundled_items if line and not line.startswith("#"))
        (tool / "items.txt").write_text(manifest + "\n", encoding="utf-8")
        (tool / "packages.txt").write_text("do-not-install\n", encoding="utf-8")
        (tool / "snippets/fixture.md").write_text("Do not copy.\n", encoding="utf-8")
        runner = tool / "sync.sh"
        runner.write_text("""#!/usr/bin/env bash
set -euo pipefail
python3 - <<'PYTHON'
import os
from pathlib import Path
import shutil
import subprocess

tool = Path.cwd()
target = (tool.parent / "snapshot/ecc").resolve()
assert not (tool / "packages.txt").exists()
assert not (tool / "snippets").exists()
assert not {"GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"}.intersection(os.environ)
for line in (tool / "items.txt").read_text().splitlines():
    source, destination = line.split("|")
    output = (tool / destination).resolve()
    assert output.is_relative_to(target), destination
    assert output == target / Path(source).parent, destination
    input_path = tool / ".upstream" / source
    output.mkdir(parents=True, exist_ok=True)
    if input_path.is_dir():
        shutil.copytree(input_path, output / input_path.name)
    else:
        shutil.copy2(input_path, output)
revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=tool / ".upstream")
(tool / ".last-synced").write_bytes(revision)
PYTHON
""", encoding="utf-8")

        # The double does not use rsync; expose an executable for the capability check.
        binaries = self.root / "bin"
        binaries.mkdir()
        rsync = binaries / "rsync"
        rsync.write_text("#!/bin/sh\nexit 99\n", encoding="utf-8")
        rsync.chmod(0o755)
        self.env["PATH"] = str(binaries) + os.pathsep + self.env["PATH"]
        original_tool = self.snapshot(tool)

        self.sync("--force")
        revisions = self.current / "revisions.json"
        self.assertEqual(json.loads(revisions.read_text(encoding="utf-8"))["ecc_engine"], "project-adapter")
        adapter = self.project / "dev/ecc-sync.py"
        adapter_content = adapter.read_text(encoding="utf-8")
        runner_digest = hashlib.sha256(runner.read_bytes()).hexdigest()
        pin_start = adapter_content.index('ECC_SYNC_SHA256 = "') + len('ECC_SYNC_SHA256 = "')
        adapter.write_text(
            adapter_content[:pin_start] + runner_digest + adapter_content[pin_start + 64:],
            encoding="utf-8",
        )

        self.update_upstreams()
        outside = self.root / "outside-project"
        outside.mkdir()
        self.git(outside, "init", "-q", "-b", "main")
        self.git(outside, "config", "user.name", "Workflow Test")
        self.git(outside, "config", "user.email", "workflow@example.com")
        self.git(outside, "config", "core.hooksPath", "outside-hooks")
        (outside / "README.md").write_text("Outside project\n", encoding="utf-8")
        self.commit(outside)
        original_outside = self.snapshot(outside)
        self.env.update(
            GIT_DIR=str(outside / ".git"), GIT_WORK_TREE=str(outside), GIT_INDEX_FILE=str(outside / ".git/index"),
        )
        self.sync("--force")
        self.assertEqual(json.loads(revisions.read_text(encoding="utf-8"))["ecc_engine"], "osmawx/ecc-sync")
        self.assertIn("second ECC version", (self.current / "ecc/skills/tdd-workflow/SKILL.md").read_text())
        self.assertIn("second Honey version", (self.current / "honey/skills/honey/SKILL.md").read_text())
        self.assertEqual(self.snapshot(tool), original_tool)
        self.assertEqual(self.snapshot(outside), original_outside)
