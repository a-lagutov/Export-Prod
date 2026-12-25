#!/usr/bin/env python3
"""Check a merge or pull request in CI using the repository's Git rules.

Fetch the full history. Set MR_SOURCE_BRANCH and MR_BASE_SHA. MR_HEAD_SHA
defaults to HEAD and MR_TITLE is optional. The supplied workflows map these
fields to the hosting provider's event data.
"""
import os
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "hooks"))
import rules  # noqa: E402

FIELD_SEPARATOR = "\x00"
RECORD_SEPARATOR = "\x1e"
# Git expands these delimiters because command arguments cannot contain NUL bytes.
LOG_FORMAT = "%x00".join(["%H", "%P", "%ae", "%ce", "%B"]) + "%x1e"
USAGE_ERROR = 2


def read_commits(base_sha, head_sha):
    """Read source commits from oldest to newest using the fields required by rules."""
    output = subprocess.run(
        ["git", "log", "--reverse", f"--format={LOG_FORMAT}", f"{base_sha}..{head_sha}"],
        check=True, text=True, capture_output=True,
    ).stdout
    commits = []
    for record in output.split(RECORD_SEPARATOR):
        record = record.strip("\n")
        if not record:
            continue
        sha, parents, author, committer, message = record.split(FIELD_SEPARATOR, 4)
        commits.append({
            "sha": sha, "parents": len(parents.split()),
            "author": author, "committer": committer, "message": message,
        })
    return commits


def main():
    """Return 0 for success, 1 for policy violations and 2 for missing inputs."""
    branch = os.environ.get("MR_SOURCE_BRANCH")
    base_sha = os.environ.get("MR_BASE_SHA")
    if not branch or not base_sha:
        print("Set MR_SOURCE_BRANCH and MR_BASE_SHA.", file=sys.stderr)
        return USAGE_ERROR
    commits = read_commits(base_sha, os.environ.get("MR_HEAD_SHA") or "HEAD")
    title = os.environ.get("MR_TITLE") or None
    print(f"Checking {len(commits)} commit(s) on {branch}.")
    return rules.report(rules.check_merge_request(branch, commits, title))


if __name__ == "__main__":
    sys.exit(main())
