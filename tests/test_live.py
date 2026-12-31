import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import t3plugins as tool
from adapters import deployment as deploy, live


@unittest.skipUnless(sys.platform=='darwin', 'T3 desktop macOS directory exchange')
class LiveUpdate(unittest.TestCase):
    def setUp(self):
        stage=tempfile.TemporaryDirectory()
        self.addCleanup(stage.cleanup)
        self.base=Path(stage.name).resolve()
        settings=self.base/'settings.json'
        for change in (patch.multiple(tool,INSTALLS=self.base,SETTINGS=settings),
                       patch.multiple(deploy,STATE=self.base/'record.json'),
                       patch.object(deploy,'loaded',return_value=True),
                       patch.object(deploy,'ensure_free'),
                       patch.object(tool,'app_version',return_value=tool.VERSION)):
            change.start()
            self.addCleanup(change.stop)
        self.old=self.snapshot('old')
        self.new=self.snapshot('new version')
        tool.configure(self.new)
        deploy.store(deploy.STATE,{'frontend':tool.preference(),'previous':None,'label':deploy.PREFIX+'test'})

    def snapshot(self,name,env='local'):
        folder=self.base/name
        folder.mkdir(mode=0o700)
        connection=folder/'plugins/workspace/connection.js'
        connection.parent.mkdir(parents=True)
        connection.write_text('export default Object.freeze('+json.dumps({'environmentId':env,'workspaces':[]})+')')
        connection.chmod(0o600)
        (folder/'index.html').write_text(name)
        deploy.store(folder/'t3-plugins.json',{**tool.VERSIONS,'sha256':tool.fingerprint(folder)})
        return folder

    def publish(self):
        live.publish(tool,deploy,self.old,tool.APP)

    def read(self):
        return (self.old/'index.html').read_text()

    def test_watched_directory_and_original_selection(self):
        watcher="""
const fs=require('node:fs'),path=require('node:path'),dir=process.argv[1]
const index=path.join(dir,'index.html')
const version=()=>{const s=fs.statSync(index);return [s.mtimeMs,s.size].join(':')}
const old=version()
function notice(){
  if (version()!==old) {
    console.log(fs.readFileSync(index,'utf8'))
    process.exit(0)
  }
}
fs.watch(path.dirname(dir),(event,file)=>{if(file===path.basename(dir))notice()})
fs.watch(dir,{recursive:true},notice)
console.log('watching')
setTimeout(()=>process.exit(2),5000)
"""
        with subprocess.Popen(['node','-e',watcher,str(self.old)],stdout=subprocess.PIPE,text=True) as proc:
            self.assertEqual(proc.stdout.readline().strip(),'watching')
            self.publish()
            self.assertEqual(proc.communicate(timeout=7)[0].strip(),'new version')
            self.assertEqual(proc.returncode,0)
        selected=tool.preference()
        record=deploy.active()
        self.assertEqual(self.read(),'new version')
        self.assertEqual((Path(record['backup'])/'index.html').read_text(),'old')
        self.assertEqual(record['frontend'],selected)
        self.publish()
        self.assertEqual(deploy.active(),record)
        tool.configure(self.old)
        self.assertTrue(deploy.is_active(tool,record,tool.preference()))
        with patch.object(deploy,'uninstall_agent'):
            deploy.restore(tool)
        self.assertIsNone(tool.preference())

    def test_rollback_on_failed_state_write(self):
        original=deploy.active()
        with patch.object(deploy,'store',side_effect=OSError('write failure')):
            with self.assertRaises(OSError):
                self.publish()
        self.assertEqual(self.read(),'old')
        self.assertEqual(deploy.active(),original)

    def test_reject_changed_unrelated_and_untrusted_builds(self):
        other=self.snapshot('other','remote')
        with self.assertRaisesRegex(ValueError,'registration'):
            live.publish(tool,deploy,other,tool.APP)
        link=self.base/'linked'
        link.symlink_to(self.old)
        with self.assertRaises(ValueError):
            live.publish(tool,deploy,link,tool.APP)
        (self.old/'index.html').write_text('user edit')
        with self.assertRaisesRegex(ValueError,'modified'):
            self.publish()
        self.assertEqual(self.read(),'user edit')
