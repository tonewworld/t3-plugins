from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
import os
import subprocess
import json

from adapters import registration as reg, deployment as deploy
import t3plugins as tool


class Registration(TestCase):
    def setUp(self):
        temp=TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base=Path(temp.name).resolve()
        self.root=self.base/'checkout'
        self.folder=self.root/'game'
        (self.folder/'src').mkdir(parents=True)
        subprocess.run(['/usr/bin/git','init','--quiet',str(self.folder)],check=True)

    def test_explicit_source_roots_and_jsonc(self):
        project=self.root/'example.code-workspace'
        project.write_text('''{
          "folders":[{"path":"game"}], // selected project
          /* fake */
          "settings":{
            "luaPinpoint.apiKey":"test secret",
            "luaPinpoint.provider":"codex",
            "luaPinpoint.projectSemantics":[{"line":["obj:"],"prompt":"Keep // and /*text*/."}],
            "luaPinpoint.sourceRoots":{"game":["src"]},
          },
        }''')
        user={'luaPinpoint.provider':'magpie','luaPinpoint.magpieBaseUrl':'http://127.0.0.1:3425/v1','other':'ignore'}
        entry=reg.discover(self.root,user,project)
        self.assertEqual(entry['initial']['provider'],'magpie')
        self.assertEqual(entry['initial']['projectSemantics'][0]['prompt'],'Keep // and /*text*/.')
        self.assertEqual(entry['luaRoots'],[str(self.folder/'src')])
        self.assertEqual(entry['repos'][0]['path'],str(self.folder))
        self.assertNotIn('secret',json.dumps(entry))
        data=reg.frontend({'environmentId':'example','token':'ephemeral','port':42,'workspaces':[entry]})
        self.assertNotIn('projectSemantics',json.dumps(data))
        self.assertNotIn('initial',json.dumps(data))

    def test_rejects_symlinks_foreign_roots_and_non_loopback_http(self):
        (self.root/'escape').symlink_to(self.base)
        for value in ('escape','../.env','/tmp','.git/private'):
            with self.assertRaises(ValueError):
                reg.within(self.root,value)
        for url in ('http://bad.invalid','ssh://localhost/', 'https://bad.invalid/?key=1','https://name:pass@bad.invalid'):
            with self.assertRaises(ValueError):
                reg.endpoint(url)
        self.assertEqual(reg.endpoint('http://127.0.0.1:1234/v1/'),'http://127.0.0.1:1234/v1')
        with self.assertRaises(ValueError):
            reg.discover(Path('/'),{})

    def test_no_partial_selection_if_probe_fails(self):
        folder=self.base/'runtime'
        f=self.base/'settings.json'
        original={'mainWindowBounds':{'x':2}}
        f.write_text(json.dumps(original))
        config={'token':'temporary','node':'node','environmentId':'test','port':1234,'workspaces':[]}
        from types import SimpleNamespace
        target=self.base/'plugins'/'snapshot'
        target.mkdir(parents=True)
        prior_umask=os.umask(0o077)
        self.addCleanup(os.umask,prior_umask)
        with patch.multiple(tool,SETTINGS=f,INSTALLS=target.parent),\
                patch.multiple(deploy,BASE=folder,STATE=folder/'active.json'),\
                patch.object(deploy.registration,'create',return_value=config),\
                patch.object(deploy,'private_runtime',return_value='hash'),\
                patch.object(tool,'build',return_value=target),\
                patch.object(deploy,'activate'),patch.object(deploy,'uninstall_agent') as removed,\
                patch.object(deploy,'probe',side_effect=ValueError('unavailable')):
            with self.assertRaisesRegex(ValueError,'unavailable'):
                deploy.install(tool,SimpleNamespace(app='test',workspace=[self.root],environment_id='test'))
            removed.assert_called_once()
            self.assertEqual(json.loads(f.read_bytes()),original)
            self.assertFalse(deploy.STATE.exists())

    def test_atomic_private_settings(self):
        private=self.base/'private'/'config.json'
        deploy.store(private,{'key':'first'})
        deploy.store(private,{'key':'second'})
        self.assertEqual(reg.read_config(private),{'key':'second'})
        self.assertEqual(private.stat().st_mode & 0o777,0o600)
        link=self.base/'symlink'
        link.symlink_to(private)
        with self.assertRaises(ValueError):
            deploy.store(link,{})
