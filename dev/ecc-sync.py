"""Synchronize selected ECC and Honey Markdown into a project-local snapshot."""
import argparse
from contextlib import contextmanager
from functools import lru_cache
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".local/workflow-sync"
SOURCES = {
    "ecc": "https://github.com/affaan-m/ECC.git",
    "honey": "https://github.com/Green-PT/honey-for-devs.git",
}
HONEY_ITEMS = ("skills/honey", "skills/honey-review")
DAY = 86400
ECC_SYNC_SHA256 = "5b7566946e5ad165d80c319f6d7c0e6096c8f330fbb10e1faa947580efea71cb"


def ecc_manifest():
    """Locate the configured ecc-sync checkout or use the bundled project selection."""
    sibling = ROOT.parent / "ecc-sync/items.txt"
    default = sibling if sibling.is_file() else ROOT / "dev/ecc-sync.items"
    return Path(os.environ.get("ECC_SYNC_ITEMS") or default).resolve()


def ecc_items(manifest):
    """Read only upstream source paths; global install targets belong to the personal runner."""
    items = []
    for line in manifest.read_text(encoding="utf-8").splitlines():
        source = line.partition("|")[0].strip()
        if not source or source.startswith("#"):
            continue
        if not re.fullmatch(r"(agents|skills|rules)/[a-zA-Z0-9_.-]+(?:/[a-zA-Z0-9_.-]+)*", source) or any(
            part in (".", "..") for part in source.split("/")
        ):
            raise ValueError(f"Invalid ECC source path: {source}")
        items.append(source)
    if not {"skills/tdd-workflow", "skills/verification-loop"}.issubset(items):
        raise ValueError("ECC manifest must include tdd-workflow and verification-loop.")
    return items


@lru_cache(maxsize=1)
def isolated_environment():
    """Keep global transport settings and discard a caller's repository-specific Git context."""
    variables = subprocess.check_output(["git", "rev-parse", "--local-env-vars"], text=True).splitlines()
    return {key: value for key, value in {**os.environ, "GIT_TERMINAL_PROMPT": "0"}.items()
            if key not in variables}


def git(*args, directory=None, output=subprocess.PIPE):
    """Run Git noninteractively with bounded transport time and no checkout hooks."""
    result = subprocess.run(
        ["git", "-c", f"core.hooksPath={os.devnull}", *args], cwd=directory,
        env=isolated_environment(), stdout=output,
        stderr=subprocess.PIPE, timeout=120,
    )
    if result.returncode:
        raise RuntimeError(result.stderr.decode(errors="replace").strip() or "Git operation failed.")
    return result.stdout


def native_ecc_runner(manifest):
    """Select the reviewed ecc-sync executable when its checkout and rsync are available."""
    script = manifest.with_name("sync.sh")
    if script.is_file() and shutil.which("rsync"):
        data = script.read_bytes()
        if hashlib.sha256(data).hexdigest() == ECC_SYNC_SHA256:
            return data
    return None


def import_with_ecc_sync(script, checkout, paths, destination):
    """Run the original sync.sh with only a project-local manifest in an isolated tool directory."""
    tool = checkout.parent
    (tool / "sync.sh").write_bytes(script)
    # Never import the user's packages.txt, snippets, home destinations or global install settings.
    local_target = Path(os.path.relpath(destination, tool))
    entries = [f"{path}|{local_target / PurePosixPath(path).parent}" for path in paths]
    (tool / "items.txt").write_text("\n".join(entries) + "\n")
    git("config", "core.hooksPath", os.devnull, directory=checkout)
    git("config", "core.symlinks", "false", directory=checkout)
    git("sparse-checkout", "set", "--no-cone", "--", *("/" + path for path in paths), directory=checkout)
    git("checkout", "--quiet", "HEAD", directory=checkout)
    result = subprocess.run(["bash", str(tool / "sync.sh")], cwd=tool, capture_output=True,
                            env=isolated_environment(), timeout=120)
    if result.returncode:
        raise RuntimeError(result.stderr.decode(errors="replace").strip() or "ecc-sync failed.")
    for item in destination.rglob("*"):
        if item.is_file() and item.suffix.lower() != ".md" and item.name not in paths:
            item.unlink()
    return (tool / ".last-synced").read_text().strip()


def stage_source(name, items, work, snapshot, native=None):
    """Read the selected documentation from one immutable upstream Git revision."""
    checkout = work / name
    if native:
        checkout.mkdir()
        checkout /= ".upstream"
    git("clone", "--quiet", "--depth=1", "--filter=blob:none", "--no-checkout", SOURCES[name], str(checkout))
    revision = git("rev-parse", "HEAD", directory=checkout).decode().strip()
    license_files = [path for path in git("ls-tree", "--name-only", revision, directory=checkout).decode().splitlines()
                     if path.upper() in {"LICENSE", "LICENSE.MD", "LICENSE.TXT", "COPYING"}]
    target = snapshot / name
    if native:
        revision = import_with_ecc_sync(native, checkout, [*items, *license_files], target)
    else:
        archive = work / f"{name}.tar"
        with archive.open("wb") as stream:
            git("archive", "--format=tar", revision, "--", *items, *license_files, directory=checkout, output=stream)
        extract_markdown(archive, target, license_files)

    for item in items:
        expected = target / item
        if item.startswith("skills/") and expected.suffix != ".md":
            expected /= "SKILL.md"
        if not expected.exists() or (expected.is_dir() and not any(expected.rglob("*.md"))):
            raise ValueError(f"Missing required {name} documentation: {item}")
    return revision


def extract_markdown(archive, target, license_files):
    """Extract regular documentation files and their licenses from a Git archive."""
    with tarfile.open(archive) as contents:
        for member in contents:
            path = PurePosixPath(member.name)
            if not member.isfile() or (path.suffix.lower() != ".md" and member.name not in license_files):
                continue
            if path.is_absolute() or ".." in path.parts:
                raise ValueError(f"Invalid archive path: {path}")
            destination = target / path
            destination.parent.mkdir(parents=True, exist_ok=True)
            with contents.extractfile(member) as source, destination.open("wb") as output:
                shutil.copyfileobj(source, output)

@contextmanager
def refresh_lock(cache):
    """Allow one process to refresh a cache; the operating system releases the lock on exit."""
    with (cache / "refresh.lock").open("a+b") as guard:
        if os.name == "nt":
            import msvcrt
            guard.seek(0)
            msvcrt.locking(guard.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(guard.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def refresh(force):
    """Publish a complete snapshot only after both sources have passed validation."""
    manifest = ecc_manifest()
    items = ecc_items(manifest)
    native = native_ecc_runner(manifest)
    engine = "osmawx/ecc-sync" if native else "project-adapter"
    signature = hashlib.sha256("\n".join([engine, *items]).encode()).hexdigest()
    current = CACHE / "current"
    state = current / "revisions.json"
    if not force and state.is_file() and 0 <= time.time() - state.stat().st_mtime < DAY:
        try:
            revisions = json.loads(state.read_text())
            # A fresh Caveman snapshot can have the same ECC selection after migration.
            if revisions.get("honey") and revisions.get("selection") == signature:
                return
        except (ValueError, AttributeError):
            pass

    with tempfile.TemporaryDirectory(dir=CACHE) as temporary:
        work = Path(temporary)
        snapshot = work / "snapshot"
        revisions = {"ecc": stage_source("ecc", items, work, snapshot, native),
                     "honey": stage_source("honey", HONEY_ITEMS, work, snapshot),
                     "ecc_engine": engine}
        revisions["selection"] = signature
        content = json.dumps(revisions, indent=2, sort_keys=True) + "\n"
        if not force and state.is_file() and state.read_text() == content:
            os.utime(state, None)
            print("ECC and Honey are current.")
            return
        (snapshot / "revisions.json").write_text(content, encoding="utf-8")
        # A single relative link switches both upstreams together and survives project relocation.
        published = CACHE / ("snapshot-" + work.name)
        previous = current.resolve() if current.is_symlink() else None
        link = work / "current"
        link.symlink_to(published.name, target_is_directory=True)
        snapshot.rename(published)
        try:
            os.replace(link, current)
        except OSError:
            shutil.rmtree(published)
            raise
        # Keep one prior generation for readers that already resolved the old link.
        for old in CACHE.glob("snapshot-tmp*"):
            if old not in (published, previous) and not old.is_symlink() and (old / "revisions.json").is_file():
                shutil.rmtree(old)
        print(f"Updated ECC {revisions['ecc'][:12]} and Honey {revisions['honey'][:12]}.")


def main():
    """Refresh on demand, or use bundled workflows when an automatic refresh is unavailable."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--auto", action="store_true", help="Refresh on use; permit offline fallback.")
    parser.add_argument("--force", action="store_true", help="Ignore the 24-hour freshness window.")
    args = parser.parse_args()
    if args.auto and (os.environ.get("CI") or os.environ.get("WORKFLOW_SYNC_OFFLINE") == "1"):
        return 0
    try:
        CACHE.mkdir(parents=True, exist_ok=True)
        with refresh_lock(CACHE):
            refresh(args.force)
    except (OSError, ValueError, KeyError, RuntimeError, subprocess.TimeoutExpired, tarfile.TarError) as error:
        print(f"Workflow sync failed: {error}", file=sys.stderr)
        if args.auto:
            print("Using the last complete snapshot or the bundled Markdown.", file=sys.stderr)
            return 0
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
