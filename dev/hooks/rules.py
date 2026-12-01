"""Validate commit messages, branches and push references using config.json."""
import json
import re
import subprocess
import sys
from pathlib import Path

CONFIG_PATH = Path(__file__).resolve().parent / "config.json"
# Git creates autosquash markers locally and removes them during rebase.
AUTOSQUASH_RE = re.compile(r"^(?:fixup|squash|amend)! ")
SCISSORS = "# ------------------------ >8 ------------------------"
# Common Unicode blocks containing emoji and pictographs.
EMOJI_RE = re.compile("[\U0001F000-\U0001FAFF☀-➿⬀-⯿️]")
CYRILLIC_RE = re.compile("[\u0410-\u044f\u0401\u0451]")
BANNED_PHRASES = ("this commit", "as requested")
URL_RE = re.compile(r"https?://")
AI_MARKER_RE = re.compile(
    r"^ai-(?:model|reasoning-effort):",
    re.IGNORECASE | re.MULTILINE,
)
ZERO_SHA = "0" * 40
# Draft prefixes are review metadata and do not form part of the commit subject.
DRAFT_RE = re.compile(r"^(?:Draft|WIP):\s*", re.IGNORECASE)


def load_config(path=CONFIG_PATH):
    """Load the hook configuration or exit with a diagnostic."""
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise SystemExit(f"Cannot read {path}: {error}")


CONFIG = load_config()
COMMIT_TYPES = tuple(CONFIG["commit_types"])
TYPES_PATTERN = "|".join(COMMIT_TYPES)
HEADER_RE = re.compile(rf"^(?:{TYPES_PATTERN})(?:\([a-z0-9]+(?:-[a-z0-9]+)*\))?!?: \S")
BRANCH_RE = re.compile(rf"^(?:{TYPES_PATTERN})/[a-z0-9]+(?:-[a-z0-9]+)*$")
PROTECTED_BRANCHES = tuple(CONFIG["protected_branches"])
ALLOWED_DOMAINS = tuple(domain.lower() for domain in CONFIG["allowed_email_domains"])
HEADER_SOFT_LIMIT = CONFIG["header_soft_limit"]
LINE_LIMIT = CONFIG["line_limit"]


def clean_message(raw):
    """Strip Git comments and content below the scissors line."""
    lines = []
    for line in raw.splitlines():
        if line.startswith(SCISSORS):
            break
        if not line.startswith("#"):
            lines.append(line.rstrip())
    return "\n".join(lines).strip("\n")


def check_header(header):
    """Check the commit subject against the configured format and limits."""
    if not HEADER_RE.match(header):
        return [f"Use <type>(<scope>): <subject> with one of these types: {', '.join(COMMIT_TYPES)}."]
    errors = []
    if EMOJI_RE.search(header):
        errors.append("Remove emoji from the commit message.")
    if len(header) > LINE_LIMIT:
        errors.append(f"The subject exceeds {LINE_LIMIT} characters ({len(header)}).")
    if header.endswith("."):
        errors.append("Remove the trailing period from the subject.")
    if CONFIG["require_english_header"] and CYRILLIC_RE.search(header):
        errors.append("Write the subject in English.")
    lowered = header.lower()
    errors.extend(f"Avoid '{phrase}'." for phrase in BANNED_PHRASES if phrase in lowered)
    if re.search(r"\bnow\b", lowered):
        errors.append("Avoid 'now' in the subject.")
    return errors


def check_body(lines):
    """Check body separation, line lengths and prohibited phrases."""
    errors = []
    if lines and lines[0]:
        errors.append("Add a blank line after the subject.")
    for number, line in enumerate(lines, start=2):
        # Keep long URLs intact.
        if len(line) > LINE_LIMIT and not URL_RE.search(line):
            errors.append(f"Line {number} exceeds {LINE_LIMIT} characters ({len(line)}).")
    lowered = "\n".join(lines).lower()
    errors.extend(f"Avoid '{phrase}'." for phrase in BANNED_PHRASES if phrase in lowered)
    return errors


def check_ai_trailers(message):
    """Validate optional AI metadata in the final trailer block recognized by Git."""
    if not AI_MARKER_RE.search(message):
        return []
    parsed = subprocess.run(
        ["git", "-c", "trailer.separators=:", "interpret-trailers", "--parse", "--no-divider"], input=message, text=True,
        capture_output=True, check=True,
    ).stdout
    fields = {}
    for line in parsed.splitlines():
        key, _, value = line.partition(":")
        fields.setdefault(key.lower(), []).append(value.strip())
    errors = []
    for key in ("AI-Model", "AI-Reasoning-Effort"):
        values = fields.get(key.lower(), [])
        if len(values) != 1 or not values[0]:
            errors.append(f"Include exactly one nonempty {key} trailer at the end of the message.")
    if not any(re.fullmatch(r"[^<>]+ <[^<>\s@]+@[^<>\s@]+>", value)
               for value in fields.get("co-authored-by", [])):
        errors.append("Add a Co-authored-by: Name <email> trailer at the end of the message.")
    return errors


def check_commit_message(raw):
    """Return errors for a commit message, or an empty list if it passes."""
    message = clean_message(raw)
    if not message:
        return ["The commit message is empty."]
    header, *body = message.split("\n")
    if AUTOSQUASH_RE.match(header):
        return []
    errors = check_header(header) + check_body(body) + check_ai_trailers(message)
    if any(EMOJI_RE.search(line) for line in body):
        errors.append("Remove emoji from the commit message.")
    return errors


def commit_message_warnings(raw):
    """Return nonblocking warnings for a commit message."""
    header = clean_message(raw).split("\n", 1)[0]
    if len(header) > HEADER_SOFT_LIMIT:
        return [f"Consider shortening the subject to {HEADER_SOFT_LIMIT} characters (currently {len(header)})."]
    return []


def check_branch_name(branch):
    """Check that a topic branch uses an allowed type and name."""
    if branch in PROTECTED_BRANCHES:
        return [f"Direct commits to {branch} are blocked. Create a <type>/<kebab-case> branch."]
    if not BRANCH_RE.match(branch):
        return [f"Name branch '{branch}' <type>/<kebab-case> using one of these types: {', '.join(COMMIT_TYPES)}."]
    return []


def check_identity(role, ident):
    """Check a Git identity against the configured email domains."""
    if not ALLOWED_DOMAINS:
        return []
    match = re.search(r"<([^>]*)>", ident)
    email = match.group(1).strip().lower() if match else ""
    local_part, _, domain = email.rpartition("@")
    if not local_part or "@" in local_part or domain not in {item.lstrip("@") for item in ALLOWED_DOMAINS}:
        domains = ", ".join(f"@{domain.lstrip('@')}" for domain in ALLOWED_DOMAINS)
        return [f"{role.capitalize()} email '{email}' must use an allowed domain ({domains}). "
                "Set it with git config --local user.email <address>."]
    return []


def check_push_refs(lines):
    """Check branch references supplied to the pre-push hook."""
    errors = []
    for line in lines:
        parts = line.split()
        if len(parts) != 4:
            continue
        _, local_sha, remote_ref, _ = parts
        # Allow branch deletion so obsolete branch names can be removed.
        if local_sha == ZERO_SHA or not remote_ref.startswith("refs/heads/"):
            continue
        branch = remote_ref.removeprefix("refs/heads/")
        if branch in PROTECTED_BRANCHES:
            errors.append(f"Direct pushes to {branch} are blocked. Open a merge or pull request.")
        elif not BRANCH_RE.match(branch):
            errors.append(f"Name branch '{branch}' <type>/<kebab-case>.")
    return errors


def check_merged_commit(commit):
    """Validate a commit selected for merge into the target branch."""
    errors = []
    if commit["parents"] > 1:
        errors.append("Merge commit found. Rebase onto the target branch to keep history linear.")
    if AUTOSQUASH_RE.match(commit["message"]):
        errors.append("Fold autosquash commits with git rebase -i --autosquash origin/<target-branch>.")
    else:
        errors += check_commit_message(commit["message"])
    errors += check_identity("author", f"<{commit['author']}>")
    errors += check_identity("committer", f"<{commit['committer']}>")
    return errors


def check_merge_request(branch, commits, title=None):
    """Check the source branch, review title and each commit in the range."""
    if not commits:
        return ["The review contains no commits relative to its base."]
    errors = check_branch_name(branch)
    if title is not None:
        errors += [f"Review title: {error}" for error in check_header(DRAFT_RE.sub("", title.strip()))]
    for commit in commits:
        short_sha = commit["sha"][:7]
        errors += [f"{short_sha}: {error}" for error in check_merged_commit(commit)]
    return errors


def report(errors, warnings=()):
    """Print diagnostics and return the hook exit status."""
    for warning in warnings:
        print(f"warning: {warning}", file=sys.stderr)
    if not errors:
        return 0
    for error in errors:
        print(f"error: {error}", file=sys.stderr)
    print("See Branches and Commits in CONTRIBUTING.md.", file=sys.stderr)
    return 1
