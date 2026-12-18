#!/usr/bin/env python3
"""Prepare editable release files without staging, committing, tagging or pushing."""
import argparse
import importlib.util
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
FILES = ("VERSION", "metadata.json", "packaging/rpm/gnome-shell-extension-drivesync.spec")
SPEC = importlib.util.spec_from_file_location("release_metadata", ROOT / "scripts/release-metadata.py")
validator = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(validator)


def git(root, *args):
    # Read-only queries must not refresh the index stat cache.
    return subprocess.check_output(["git", "--no-optional-locks", *args], cwd=root, text=True).strip()


def version_key(version):
    validator.parse_version(version)
    match = validator.SEMVER.fullmatch(version)
    # Build metadata does not change SemVer precedence.
    pre = match[4]
    identifiers = tuple((0, int(p)) if p.isdigit() else (1, p) for p in pre.split(".")) if pre else ()
    return (*map(int, match.group(1, 2, 3)), pre is None, identifiers)


def replace_once(text, pattern, replacement):
    result, count = re.subn(pattern, replacement, text, flags=re.M)
    if count != 1:
        raise ValueError(f"Expected exactly one match for {pattern!r}, found {count}")
    return result


def prepare(root, version):
    key = version_key(version)
    if git(root, "branch", "--show-current") != "main":
        raise ValueError("Switch to main before preparing a release")
    if git(root, "status", "--porcelain", "--untracked-files=all"):
        raise ValueError("The repository must be clean, including untracked files")
    tag = "v" + version
    if git(root, "tag", "--list", tag):
        raise ValueError(f"Local tag {tag} already exists; no references were changed")
    old = (root / "VERSION").read_text().strip()
    validator.validate("v" + old, root)
    reset_to_stable = old == "0.1.3-alpha" and version == "0.1.0"
    if key <= version_key(old) and not reset_to_stable:
        raise ValueError(f"Version must be newer than {old}")
    original = {name: (root / name).read_bytes() for name in FILES}
    try:
        (root / "VERSION").write_text(version + "\n")
        path = root / "metadata.json"
        info = json.loads(path.read_text())
        info["version-name"] = version
        info["version"] += 1
        path.write_text(json.dumps(info, indent=2, ensure_ascii=False) + "\n")
        path = root / FILES[2]
        text = replace_once(path.read_text(), r"^Version:.*$", lambda _: "Version: " + validator.parse_version(version)["rpm_version"])
        text = replace_once(text, r"^Release:.*$", lambda _: "Release: 1%{?dist}")
        path.write_text(text)
        validator.validate(tag, root)
        git(root, "diff", "--check")
        changed = set(git(root, "diff", "--name-only").splitlines())
        if not changed or not changed <= set(FILES):
            raise ValueError(f"Unexpected release changes: {sorted(changed)}")
    except Exception:
        for name, contents in original.items():
            (root / name).write_bytes(contents)
        raise
    return tag


def publish(root, version):
    validator.parse_version(version)
    tag = "v" + version
    if git(root, "branch", "--show-current") != "main" or git(root, "status", "--porcelain"):
        raise ValueError("Publishing requires a clean main")
    git(root, "fetch", "origin", "--tags")
    if (root / "VERSION").read_text().strip() != version:
        prepare(root, version)
        try:
            subprocess.run(["make", "test"], cwd=root, check=True)
        except (OSError, subprocess.CalledProcessError, KeyboardInterrupt):
            git(root, "restore", "--", *FILES)
            raise
        git(root, "commit", "-m", f"chore(release): prepare {version}", "--", *FILES)
    else:
        validator.validate(tag, root)
        subprocess.run(["make", "test"], cwd=root, check=True)
    if git(root, "tag", "--list", tag):
        if git(root, "rev-parse", f"refs/tags/{tag}^{{commit}}") != git(root, "rev-parse", "HEAD"):
            raise ValueError(f"{tag} already points to another commit")
    else:
        git(root, "tag", "-a", tag, "-m", f"DriveSync GNOME Shell {version}")
    git(root, "push", "--atomic", "origin", "refs/heads/main", f"refs/tags/{tag}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version", help="For example: 0.1.0-alpha.2")
    parser.add_argument("--publish", action="store_true", help="Test, commit, tag and push the release")
    args = parser.parse_args()
    try:
        if args.publish:
            publish(ROOT, args.version)
            return
        tag = prepare(ROOT, args.version)
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Release preparation failed: {error}\n")
    print(f"Prepared editable release files for {tag}.\n"
          "Review the changes. No files were staged; no commit, tag or push was created.\n"
          "After reviewing, run manually:\n"
          f"  python3 scripts/release-metadata.py {tag}\n"
          "  make test\n"
          f"  git add -- {' '.join(FILES)}\n"
          f'  git commit -m "chore(release): prepare {args.version}"\n'
          f'  git tag -a {tag} -m "DriveSync GNOME Shell {args.version}"\n'
          f"  git push --atomic origin main {tag}")


if __name__ == "__main__":
    sys.dont_write_bytecode = True
    main()
