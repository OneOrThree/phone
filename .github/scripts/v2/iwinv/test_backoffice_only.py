"""백오피스 배포가 데이터 서비스를 교체하지 않는지 검사한다."""
import hashlib
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import call, patch

SPEC = importlib.util.spec_from_file_location('bo', Path(__file__).with_name('backoffice-only.py'))
bo = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(bo)


class BackofficeTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        scope = patch.object(bo, 'RUNTIME', self.root)
        scope.start()
        self.addCleanup(scope.stop)
        self.app = self.root / 'old.env'
        self.app.write_text("BACKOFFICE_MODE='connected'\nDISCORD_AD_WEBHOOK_URL='old'\n")
        self.old = self.root / 'compose.env'
        self.old.write_text(f"BACKOFFICE_IMAGE='old'\nBACKOFFICE_ENV_FILE='{self.app}'\nSHARED_ACL_FILE='unchanged'\n")

    def test_only_backoffice_is_changed(self):
        original = self.old.read_bytes()
        new = bo.prepare(self.old, 'new', 'https://discord.com/api/webhooks/123/test')
        self.assertEqual(self.old.read_bytes(), original)
        self.assertIn("SHARED_ACL_FILE='unchanged'", new.read_text())
        env = Path(bo.setting(new.read_text(), 'BACKOFFICE_ENV_FILE')).read_text()
        self.assertEqual(env.count('DISCORD_AD_WEBHOOK_URL='), 1)
        self.assertIn('BACKOFFICE_MODE=', env)
        self.assertIn("DISCORD_AD_WEBHOOK_URL='old'", self.app.read_text())
        with patch.object(bo, 'compose') as compose, patch.object(bo, 'inspect', side_effect=['healthy', 'new']):
            bo.activate(new)
        compose.assert_called_once_with(new, 'up', '-d', '--no-deps', '--no-build', '--pull', 'never',
                                        '--wait', '--wait-timeout', '180', 'backoffice-app')

    def test_missing_webhook_keeps_existing_setting(self):
        new = bo.prepare(self.old, 'new', '')
        self.assertEqual(self.app.read_bytes(), Path(bo.setting(new.read_text(), 'BACKOFFICE_ENV_FILE')).read_bytes())
        with self.assertRaises(ValueError):
            bo.prepare(self.old, 'new', 'invalid')

    def test_bad_slot_or_archive_rejected(self):
        image = 'cattus-iwinv/backoffice:v1'
        archive = self.root / 'image'
        archive.write_bytes(b'test')
        item = dict(key='images/b/backoffice.tar.gz', image=image, bytes=4,
                    sha256=hashlib.sha256(b'test').hexdigest())
        manifest = dict(slot='b', platform='linux/amd64', archives=dict(backoffice=item))
        self.assertEqual(bo.check_image(manifest, 'b', archive), image)
        with self.assertRaises(ValueError):
            bo.check_image(manifest, 'a', archive)
        archive.write_bytes(b'fail')
        with self.assertRaises(ValueError):
            bo.check_image(manifest, 'b', archive)

    def test_restore_previous_compose_only_when_activation_failed(self):
        new = self.root / 'new.env'
        with (patch.object(bo, 'current', return_value=(self.old, 'old')),
              patch.object(Path, 'read_text', return_value='{}'),
              patch.object(bo, 'prepare', return_value=new),
              patch.object(bo, 'check_image', return_value='new'),
              patch.object(bo, 'docker', side_effect=['', 'Loaded image: new', 'linux/amd64']),
              patch.object(bo, 'activate', side_effect=[ValueError('unhealthy'), None]) as activate):
            with self.assertRaisesRegex(ValueError, 'unhealthy'):
                bo.deploy('b')
            self.assertEqual(activate.call_args_list, [call(new), call(self.old)])


if __name__ == '__main__':
    unittest.main()
