import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import t3plugins as tool


class LocalInstall(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name).resolve()
        self.path = self.base / 'settings.json'
        self.build = self.base / 'plugins' / 'local'
        self.build.mkdir(parents=True)
        (self.build / 't3-plugins.json').write_text('{}')
        overrides = patch.multiple(tool, SETTINGS=self.path, INSTALLS=self.base / 'plugins')
        overrides.start()
        self.addCleanup(overrides.stop)

    def test_install_restore(self):
        previous = {'mainWindowBounds': {'x': 20}, 'updateChannel': 'beta', 'futureKey': 123}
        self.path.write_text(json.dumps(previous))
        tool.configure(self.build)
        tool.configure(self.build)
        self.assertEqual(tool.preference(), {'directory': str(self.build)})
        updated = {**json.loads(self.path.read_text()), 'futureKey': 456}
        self.path.write_text(json.dumps(updated))
        tool.configure(None)
        self.assertEqual(json.loads(self.path.read_text()), {**previous, 'futureKey': 456})

    def test_other_frontend_and_invalid_config(self):
        for data in ['{"customFrontend":{"server":"other"}}', 'oops']:
            self.path.write_text(data)
            with self.assertRaises(ValueError):
                tool.configure(self.build)
            self.assertEqual(self.path.read_text(), data)

    def test_unknown_release_and_changed_chunks(self):
        with patch.object(tool, 'app_version', return_value='0.1.19'):
            with self.assertRaises(ValueError):
                tool.extract(self.base, self.build)
        for name in tool.adapter.HASHES:
            with self.assertRaises(ValueError):
                tool.adapter.transform(name, b'changed')
        with self.assertRaises(ValueError):
            tool.adapter.once('aa', 'a', 'b')
        self.assertFalse(self.path.exists())


if __name__ == '__main__':
    unittest.main()
