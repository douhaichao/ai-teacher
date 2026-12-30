"""Exercise the cold import without opening the user's live data directory."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class OfflineImport(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name) / "new"
        self.old = Path(temp.name) / "old"
        self.service = self.old / "storage/service"
        self.pg = self.service / "pg"
        (self.pg / "pg_twophase").mkdir(parents=True)
        (self.pg / "PG_VERSION").write_bytes(b"18")
        (self.service / "bos.json").write_bytes(b"{}")
        (self.service / "secrets").mkdir()
        (self.service / "secrets/bridge").write_bytes(b"never-copy")

    def run_import(self):
        return subprocess.run(
            [sys.executable, "-I", "-B", str(Path(__file__).resolve().parents[1] / "start.py"),
             "--import-from", str(self.old), "--old-port", "0"],
            env={**os.environ, "TEACHER_HOME": str(self.home)},
            capture_output=True,
        )

    def test_snapshot_is_independent_and_does_not_copy_payment_material(self):
        result = self.run_import()
        self.assertEqual(result.returncode, 0, result.stderr)
        target = self.home / "service"
        self.assertTrue((target / "pg/pg_twophase").is_dir())
        self.assertEqual((target / "bos.json").read_bytes(), b"{}")
        self.assertFalse((target / "secrets/bridge").exists())
        (target / "pg/PG_VERSION").write_bytes(b"changed")
        self.assertEqual((self.pg / "PG_VERSION").read_bytes(), b"18")
        self.assertNotEqual(self.run_import().returncode, 0)
        self.assertEqual((target / "pg/PG_VERSION").read_bytes(), b"changed")

    def test_restore_journal_is_kept_with_its_database(self):
        journal = self.service / "privacy-journal"
        journal.mkdir()
        (journal / "anchor").write_bytes(b"deeptutor-privacy-v1")
        (journal / "example.done").write_bytes(b"test-only")
        result = self.run_import()
        self.assertEqual(result.returncode, 0, result.stderr)
        saved = self.home / "service/privacy-journal"
        self.assertEqual((saved / "anchor").read_bytes(), b"deeptutor-privacy-v1")
        self.assertEqual((saved / "example.done").read_bytes(), b"test-only")

    def test_refuse_database_with_running_marker(self):
        (self.pg / "postmaster.pid").touch()
        self.assertNotEqual(self.run_import().returncode, 0)
        self.assertFalse((self.home / "service").exists())


if __name__ == "__main__":
    unittest.main()
