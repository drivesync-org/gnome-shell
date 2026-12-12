import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("release", Path(__file__).resolve().parents[1] / "scripts/release-metadata.py")
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)

class ReleaseTests(unittest.TestCase):
    def parse(self, version, tag=None):
        with patch.object(Path, "read_text", return_value=version):
            return release.metadata(tag or "v" + version)

    def test_versions(self):
        self.assertEqual(self.parse("1.2.3")["prerelease"], "false")
        self.assertEqual(self.parse("0.1.0-alpha.1")["rpm_version"], "0.1.0~alpha.1")
        self.assertEqual(self.parse("1.2.3-rc.1+build.9")["rpm_version"], "1.2.3~rc.1+build.9")

    def test_reject_invalid_identity(self):
        for version in ["01.2.3", "1.2", "1.2.3-alpha.01", "1.2.3-", "1.2.3;echo bad"]:
            with self.subTest(version=version), self.assertRaises(ValueError):
                self.parse(version)
        with self.assertRaises(ValueError):
            self.parse("1.2.3", "v1.2.4")




class PrepareReleaseTests(unittest.TestCase):
    def setUp(self):
        import tempfile
        import shutil
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        source = Path(__file__).resolve().parents[1]
        spec = importlib.util.spec_from_file_location("prepare_release", source / "scripts/release/prepare-release.py")
        self.tool = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.tool)
        for name in self.tool.FILES:
            target = self.root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source / name, target)
        (self.root / "VERSION").write_text("0.1.0-alpha.1\n")
        import json
        path = self.root / "metadata.json"
        info = json.loads(path.read_text())
        info.update({"version": 1, "version-name": "0.1.0-alpha.1"})
        path.write_text(json.dumps(info, indent=2) + "\n")
        path = self.root / self.tool.FILES[2]
        path.write_text(self.tool.replace_once(path.read_text(), r"^Version:.*$", "Version: 0.1.0~alpha.1"))
        self.git("init", "-b", "main")
        self.git("config", "user.name", "Release test")
        self.git("config", "user.email", "release@example.invalid")
        self.git("config", "commit.gpgsign", "false")
        self.git("add", ".")
        self.git("commit", "-m", "Fixture")
        self.head = self.git("rev-parse", "HEAD")
        # Force stale stat-cache entries without changing tracked contents.
        # Ordinary git status may refresh the index in this situation.
        import os
        for name in self.tool.FILES:
            path = self.root / name
            stat = path.stat()
            os.utime(path, ns=(stat.st_atime_ns, stat.st_mtime_ns - 2_000_000_000))
        self.index = (self.root / ".git/index").read_bytes()

    def git(self, *args):
        return self.tool.git(self.root, *args)

    def test_prepares_versions_without_git_mutations(self):
        import json
        self.assertEqual(self.tool.prepare(self.root, "0.1.0-alpha.2"), "v0.1.0-alpha.2")
        self.assertEqual(json.loads((self.root / "metadata.json").read_text())["version"], 2)
        self.tool.validator.validate("v0.1.0-alpha.2", self.root)
        self.assertEqual(self.git("rev-parse", "HEAD"), self.head)
        self.assertEqual(self.git("tag", "--list"), "")
        self.assertEqual((self.root / ".git/index").read_bytes(), self.index)
        self.assertEqual(set(self.git("diff", "--name-only").splitlines()), set(self.tool.FILES))

    def test_rejects_non_increasing_or_invalid_versions(self):
        for version in ["v0.1.0-alpha.2", "0.1.0-alpha.1", "0.1.0-alpha.1+build.2", "0.0.9", "0.1.0-alpha.02"]:
            with self.subTest(version=version), self.assertRaises(ValueError):
                self.tool.prepare(self.root, version)
        self.assertEqual(self.git("status", "--porcelain"), "")

    def test_stable_release_resets_rpm_release(self):
        path = self.root / self.tool.FILES[2]
        path.write_text(self.tool.replace_once(path.read_text(), r"^Release:.*$", "Release: 7%{?dist}"))
        self.git("add", ".")
        self.git("commit", "-m", "RPM rebuild fixture")
        self.tool.prepare(self.root, "0.1.0")
        self.assertIn("Version: 0.1.0\n", path.read_text())
        self.assertIn("Release: 1%{?dist}\n", path.read_text())
        self.assertEqual(self.tool.validator.validate("v0.1.0", self.root)["prerelease"], "false")

    def test_semver_order(self):
        versions = ["1.0.0-alpha.2", "1.0.0-alpha.10", "1.0.0-beta.1", "1.0.0-rc.1", "1.0.0", "1.0.1"]
        self.assertEqual(sorted(reversed(versions), key=self.tool.version_key), versions)

    def test_rejects_dirty_tree_existing_tag_and_other_branch(self):
        path = self.root / "untracked.txt"
        path.write_text("keep")
        with self.assertRaisesRegex(ValueError, "clean"):
            self.tool.prepare(self.root, "0.1.0-alpha.2")
        self.git("add", "untracked.txt")
        self.git("commit", "-m", "Tracked fixture")
        self.git("tag", "v0.1.0-alpha.2")
        with self.assertRaisesRegex(ValueError, "already exists"):
            self.tool.prepare(self.root, "0.1.0-alpha.2")
        self.git("checkout", "-b", "other")
        with self.assertRaisesRegex(ValueError, "main"):
            self.tool.prepare(self.root, "0.1.0-alpha.3")

    def test_restores_files_on_validation_failure(self):
        original = {name: (self.root / name).read_bytes() for name in self.tool.FILES}
        real = self.tool.validator.validate
        def validate(tag, root):
            if tag == "v0.1.0-alpha.2":
                raise ValueError("Injected validation failure")
            return real(tag, root)
        with patch.object(self.tool.validator, "validate", side_effect=validate):
            with self.assertRaisesRegex(ValueError, "Injected"):
                self.tool.prepare(self.root, "0.1.0-alpha.2")
        for name, content in original.items():
            self.assertEqual((self.root / name).read_bytes(), content)
        self.assertEqual(self.git("status", "--porcelain"), "")
        self.assertEqual((self.root / ".git/index").read_bytes(), self.index)


if __name__ == "__main__":
    unittest.main()
