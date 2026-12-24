import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock


SCRIPT_PATH = Path(__file__).with_name("r2-image-archive.py")
SPEC = importlib.util.spec_from_file_location("r2_image_archive", SCRIPT_PATH)
MOD = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(MOD)


class R2ImageArchiveTest(unittest.TestCase):
    def test_object_key_accepts_all_five_services_and_two_slots(self):
        for slot in ("a", "b"):
            for svc in ("data-api", "realtime", "business-api", "notification", "backoffice"):
                self.assertEqual(MOD.object_key(slot, svc), f"images/{slot}/{svc}.tar.gz")
        with self.assertRaises(ValueError):
            MOD.object_key("c", "data-api")
        with self.assertRaises(ValueError):
            MOD.object_key("a", "unknown")

    def test_endpoint_and_bucket_validation(self):
        valid = "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/"
        self.assertEqual(MOD.validate_endpoint(valid), valid.rstrip("/"))
        for bad in (
            "http://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
            "https://s3.ap-northeast-2.amazonaws.com",
            "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/extra",
            "https://short.r2.cloudflarestorage.com",
        ):
            with self.assertRaises(ValueError):
                MOD.validate_endpoint(bad)
        self.assertEqual(MOD.validate_bucket("cattus-releases"), "cattus-releases")
        with self.assertRaises(ValueError):
            MOD.validate_bucket("INVALID_BUCKET")

    def test_fetch_and_verify_detects_checksum_mismatch(self):
        with tempfile.TemporaryDirectory() as td:
            dest = Path(td) / "img.tar.gz"
            payload = b"fake-tar-gz-bytes"
            good_sha = hashlib.sha256(payload).hexdigest()
            bad_sha = "0" * 64
            endpoint = "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com"
            manifest = {
                "service": "data-api",
                "slot": "a",
                "key": "images/a/data-api.tar.gz",
                "sha256": good_sha,
            }

            def fake_transfer(direction, ep, bkt, key, local_path, env):
                local_path.write_bytes(payload)

            with mock.patch.object(MOD, "s3_transfer", side_effect=fake_transfer):
                MOD.fetch_and_verify(manifest, dest, endpoint, "cattus-releases", {})
                manifest["sha256"] = bad_sha
                with self.assertRaises(ValueError):
                    MOD.fetch_and_verify(manifest, dest, endpoint, "cattus-releases", {})


class MergeManifestsTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.revision = "a" * 40
        self.version = "catus-iwinv-v1.0.0"
        self.release_id = f"{self.revision}-123-2"
        self.paths = []
        for service in ("data-api", "realtime", "business-api", "notification", "backoffice"):
            path = Path(folder.name) / f"{service}-manifest.json"
            path.write_text(json.dumps({
                "service": service, "slot": "b", "key": f"images/b/{service}.tar.gz",
                "revision": self.revision, "image": f"cattus-iwinv/{service}:{self.version}-123",
                "platform": "linux/amd64", "sha256": "b" * 64, "bytes": 100,
            }), encoding="utf-8")
            self.paths.append(path)

    def merge(self):
        return MOD.merge_manifests(self.paths, self.version, self.release_id, "b", self.revision)

    def test_merge_manifests_builds_deploy_compatible_schema_on_retry(self):
        combined = self.merge()
        self.assertEqual(combined["platform"], "linux/amd64")
        self.assertEqual(combined["release_id"], self.release_id)
        self.assertEqual(set(combined["archives"]), set(MOD.SERVICES))
        self.assertEqual(combined["archives"]["backoffice"], {
            "key": "images/b/backoffice.tar.gz",
            "image": "cattus-iwinv/backoffice:catus-iwinv-v1.0.0-123",
            "sha256": "b" * 64, "bytes": 100,
        })

    def test_incomplete_release_never_writes_or_uploads_manifest(self):
        output = self.paths[0].parent / "release-iwinv.json"
        args = ["script", "merge-manifest", "--inputs", *map(str, self.paths[:-1]),
                "--version", self.version, "--release-id", self.release_id, "--slot", "b",
                "--revision", self.revision, "--output", str(output), "--upload"]
        with mock.patch("sys.argv", args), mock.patch.object(MOD, "r2_env") as env, \
                mock.patch.object(MOD, "s3_transfer") as transfer:
            with self.assertRaisesRegex(ValueError, "backoffice"):
                MOD.main()
            env.assert_not_called()
            transfer.assert_not_called()
            self.assertFalse(output.exists())

    def test_duplicate_even_with_all_services(self):
        self.paths.append(self.paths[0])
        with self.assertRaisesRegex(ValueError, "data-api"):
            self.merge()

    def test_invalid_release_identity(self):
        for bad in ("rel-1", "c" * 40 + "-123-2", self.revision + "-0-2", self.revision + "-123-0"):
            with self.subTest(release_id=bad), self.assertRaises(ValueError):
                self.release_id = bad
                self.merge()

    def test_rejects_mismatched_or_invalid_archive(self):
        path = self.paths[0]
        original = json.loads(path.read_text(encoding="utf-8"))
        for field, value in [
            ("slot", "a"), ("revision", "c" * 40), ("platform", "linux/arm64"),
            ("key", "images/a/data-api.tar.gz"), ("image", original["image"].replace("123", "456")),
            ("image", original["image"].replace("data-api", "realtime")),
            ("image", original["image"].replace("1.0.0", "2.0.0")),
            ("sha256", "invalid"), ("sha256", None), ("bytes", True),
            ("bytes", 0), ("bytes", MOD.MAX_ARCHIVE_BYTES + 1),
        ]:
            with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                path.write_text(json.dumps({**original, field: value}), encoding="utf-8")
                self.merge()


if __name__ == "__main__":
    unittest.main()
