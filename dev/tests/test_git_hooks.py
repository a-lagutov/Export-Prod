"""Verify the commit, branch and push rules described in CONTRIBUTING.md."""
import importlib.util
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

HOOKS_DIR = Path(__file__).resolve().parents[1] / "hooks"
ZERO_SHA = "0" * 40
SOME_SHA = "a" * 40
AI_TRAILERS = (
    "AI-Model: example-model\n"
    "AI-Reasoning-Effort: high\n"
    "Co-authored-by: Contributor <contributor@example.org>"
)
HOOKS_CONFIG = {
    "protected_branches": ["main", "master"],
    "commit_types": ["feat", "fix", "refactor", "perf", "docs", "test", "chore", "build", "ci", "style", "revert"],
    "allowed_email_domains": [],
    "require_english_header": True,
    "header_soft_limit": 50,
    "line_limit": 72,
}
rules = None
test_hooks_dir = None


def copy_hooks(destination):
    """Copy executable hooks with a known configuration independent of the project."""
    shutil.copytree(HOOKS_DIR, destination, ignore=shutil.ignore_patterns("__pycache__"))
    (destination / "config.json").write_text(json.dumps(HOOKS_CONFIG), encoding="utf-8")


def load_rules(hooks_directory):
    """Load the hook rules from a standalone module."""
    spec = importlib.util.spec_from_file_location("hook_rules", hooks_directory / "rules.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def setUpModule():
    """Load isolated settings for the current test run."""
    global rules, test_hooks_dir
    temp_dir = tempfile.TemporaryDirectory()
    unittest.addModuleCleanup(temp_dir.cleanup)
    test_hooks_dir = Path(temp_dir.name) / "dev/hooks"
    copy_hooks(test_hooks_dir)
    rules = load_rules(test_hooks_dir)


class CommitMessageTest(unittest.TestCase):
    """Check message format and optional metadata."""

    def test_complete_ai_trailers_are_allowed(self):
        """Accept complete final trailers, unknown values and mixed-case keys."""
        for trailers in (AI_TRAILERS, AI_TRAILERS.replace("high", "unknown").replace(
            "Co-authored-by", "Co-Authored-By"
        )):
            with self.subTest(trailers=trailers):
                self.assertEqual(rules.check_commit_message(f"fix: reject input\n\n{trailers}"), [])

    def test_partial_or_misplaced_ai_trailers_are_rejected(self):
        """Reject incomplete, interrupted or misplaced trailer blocks."""
        for trailers in (
            "AI-Model: example-model",
            "AI-Reasoning-Effort: high",
            AI_TRAILERS.replace("high", ""),
            AI_TRAILERS.replace("Contributor <contributor@example.org>", "Contributor"),
            AI_TRAILERS.rsplit("\n", 1)[0],
            AI_TRAILERS.replace("\nCo-authored-by", "\n\nCo-authored-by"),
            AI_TRAILERS + "\n\nTrailing body paragraph",
        ):
            with self.subTest(trailers=trailers):
                self.assertTrue(rules.check_commit_message(f"fix: reject input\n\n{trailers}"))

    def test_coauthor_alone_requires_no_metadata(self):
        """Treat every co-author identity as ordinary attribution."""
        self.assertEqual(rules.check_commit_message(
            "docs: update setup\n\nCo-authored-by: Contributor <contributor@example.org>"
        ), [])

    def test_accepts_valid_headers(self):
        """Allow supported commit types, scopes and fixups."""
        for message in [
            "feat(api): add pagination",
            "fix: reject empty list",
            "refactor(core)!: split module",
            "fixup! feat(api): add pagination",
            "docs: describe setup\n\nWhy it matters.\n\nCo-Authored-By: Collaborator <collaborator@example.org>",
        ]:
            with self.subTest(message=message):
                self.assertEqual(rules.check_commit_message(message), [])

    def test_rejects_invalid_messages(self):
        """Reject invalid message format and prohibited content."""
        for message in [
            "",
            "update stuff",
            "feat: Add thing.",
            "feat: \u0434\u043e\u0431\u0430\u0432\u0438\u0442\u044c",
            "fix: handle it now",
            "fix: ok \U0001f389",
            "fix: ok\nbody without blank line",
        ]:
            with self.subTest(message=message):
                self.assertTrue(rules.check_commit_message(message))

    def test_warns_on_long_header(self):
        """Allow a header above the soft limit and emit a warning."""
        header = "feat: " + "x" * 50
        self.assertTrue(rules.commit_message_warnings(header))
        self.assertEqual(rules.check_commit_message(header), [])


class BranchTest(unittest.TestCase):
    """Check protected branches and branch names."""

    def test_protected_branches_rejected(self):
        """Reject direct commits on protected branches."""
        for branch in ("main", "master"):
            self.assertTrue(rules.check_branch_name(branch))

    def test_branch_format(self):
        """Require a valid type and a kebab-case name."""
        self.assertEqual(rules.check_branch_name("fix/short-name"), [])
        for branch in ("Fix/Name", "feature/x", "fix/under_score", "fix"):
            with self.subTest(branch=branch):
                self.assertTrue(rules.check_branch_name(branch))


class PushTest(unittest.TestCase):
    """Check destination references during push."""

    def test_push_to_protected_rejected(self):
        """Reject pushes to a protected branch."""
        line = f"refs/heads/fix/a {SOME_SHA} refs/heads/main {ZERO_SHA}"
        self.assertTrue(rules.check_push_refs([line]))

    def test_branch_delete_allowed(self):
        """Allow branch cleanup through the push hook."""
        line = f"(delete) {ZERO_SHA} refs/heads/bad_name {SOME_SHA}"
        self.assertEqual(rules.check_push_refs([line]), [])

    def test_valid_branch_allowed(self):
        """Allow a well-formed topic branch."""
        line = f"refs/heads/fix/a {SOME_SHA} refs/heads/fix/a {ZERO_SHA}"
        self.assertEqual(rules.check_push_refs([line]), [])


class IdentityTest(unittest.TestCase):
    """Check configured author and committer domains."""

    def test_email_domain_requires_exact_match(self):
        """Compare the full domain and accept configuration with a leading at sign."""
        for domain in ("corp.example", "@corp.example"):
            with self.subTest(domain=domain), patch.object(rules, "ALLOWED_DOMAINS", (domain,)):
                self.assertEqual(rules.check_identity("author", "<a@CORP.EXAMPLE>"), [])
                for email in ("a@evilcorp.example", "a@sub.corp.example", "a@corp.example.test"):
                    with self.subTest(email=email):
                        self.assertTrue(rules.check_identity("author", f"<{email}>"))

    def test_no_domains_means_no_check(self):
        """Allow any email when the domain list is empty."""
        self.assertEqual(rules.check_identity("author", "A <a@other.example> 1 +0000"), [])

    def test_domain_restriction(self):
        """Restrict the email domain when configured."""
        rules.ALLOWED_DOMAINS = ("corp.example",)
        try:
            self.assertEqual(rules.check_identity("author", "A <a@corp.example> 1 +0000"), [])
            self.assertTrue(rules.check_identity("author", "A <a@other.example> 1 +0000"))
        finally:
            rules.ALLOWED_DOMAINS = ()


class MergeRequestTest(unittest.TestCase):
    """Check changes selected for review."""

    def commit(self, message, parents=1):
        """Build a commit record for merge request validation."""
        return {"sha": SOME_SHA, "parents": parents, "author": "a@x.io", "committer": "a@x.io", "message": message}

    def test_empty_mr_rejected(self):
        """Reject an empty review range."""
        self.assertTrue(rules.check_merge_request("fix/a", []))

    def test_merge_commit_and_title_checked(self):
        """Report both an invalid title and a merge commit."""
        errors = rules.check_merge_request("fix/a", [self.commit("fix: ok", parents=2)], "Draft: bad title")
        self.assertEqual(len(errors), 2)

    def test_clean_mr_passes(self):
        """Accept a valid draft with a linear history."""
        self.assertEqual(rules.check_merge_request("fix/a", [self.commit("fix: ok")], "Draft: fix: ok"), [])


class HookScriptTest(unittest.TestCase):
    """Run the commit message hook as a standalone script."""

    def test_commit_msg_hook_exit_codes(self):
        """Return distinct exit codes for valid and invalid messages."""
        for message, expected in (("fix: ok\n", 0), ("bad\n", 1)):
            with tempfile.NamedTemporaryFile("w", suffix=".txt") as handle:
                handle.write(message)
                handle.flush()
                result = subprocess.run(
                    [sys.executable, str(test_hooks_dir / "commit-msg"), handle.name], capture_output=True, text=True
                )
            self.assertEqual(result.returncode, expected, result.stderr)


if __name__ == "__main__":
    unittest.main()
