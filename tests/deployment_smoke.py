"""Exercise the whole snapshot install / check / restore path under a temporary home."""
import json
from pathlib import Path
import sys
import subprocess
from types import SimpleNamespace
import tempfile
import time
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import t3plugins as tool
from adapters import deployment as deploy, registration as reg


def check_retired(label):
    # launchd may report a job as stopping after bootout has returned.
    deadline=time.monotonic()+4
    while deploy.loaded(label):
        assert time.monotonic()<deadline, 'launchd did not retire the old job'
        time.sleep(.05)
    assert not deploy.agent_path(label).exists()


with tempfile.TemporaryDirectory(prefix='my-t3-deploy-') as temp:
    root=Path(temp).resolve()
    deploy.BASE=reg.STORE=root/'runtime'
    deploy.STATE=deploy.BASE/'active.json'
    deploy.AGENTS=root/'agents'
    tool.SETTINGS=root/'settings.json'
    tool.INSTALLS=root/'snapshots'
    stock=tool.INSTALLS/'original-local'
    stock.mkdir(parents=True)
    deploy.store(stock/'t3-plugins.json',{'sha256':tool.fingerprint(stock)})
    original={'customFrontend':{'directory':str(stock)},'theme':'user'}
    deploy.store(tool.SETTINGS,original)
    repo=root/'project'
    subprocess.run(['/usr/bin/git','init','-q',str(repo)],check=True)
    args=SimpleNamespace(workspace=[repo],environment_id='test',project_file=[],repo=[],app=tool.APP,
                         import_vscode=False,node=None,rg=None,magpie_url=None,external_url=None)
    plain=SimpleNamespace(**{**vars(args),'workspace':[],'environment_id':None})
    try:
        deploy.install(tool,plain)
        assert not deploy.active()
        assert tool.owned(tool.preference())
        assert not deploy.AGENTS.exists()
        deploy.restore(tool)
        assert tool.preference() is None
        tool.configure(stock)
        deploy.install(tool,args)
        record=deploy.active()
        assert record['previous']==original['customFrontend']
        snapshot=Path(record['frontend']['directory'])
        assert tool.preference()==record['frontend']
        assert (snapshot/'plugins/workspace/connection.js').stat().st_mode & 0o777 == 0o600
        assert tool.fingerprint(snapshot)==json.loads((snapshot/'t3-plugins.json').read_bytes())['sha256']
        deploy.status(tool,True)
        # The live desktop may persist an older, no longer connected frontend.
        stale=tool.INSTALLS/'older-install'
        (stale/'plugins/workspace').mkdir(parents=True)
        (stale/'plugins/workspace/connection.js').write_text('export default {}')
        deploy.store(stale/'t3-plugins.json',{'sha256':tool.fingerprint(stale)})
        tool.configure(stale)
        old=reg.read_config(deploy.BASE/record['label']/'config.json')
        deploy.install(tool,plain)
        check_retired(record['label'])
        record=deploy.active()
        new=reg.read_config(deploy.BASE/record['label']/'config.json')
        assert old['token']!=new['token']
        assert {**old,'token':new['token'],'port':new['port']}==new
        assert record['previous']==original['customFrontend']
        deploy.store(tool.SETTINGS,{**json.loads(tool.SETTINGS.read_bytes()),'theme':'new'})
        deploy.restore(tool)
        assert json.loads(tool.SETTINGS.read_bytes())=={**original,'theme':'new'}
        check_retired(record['label'])
        print('Verified original frontend, unrelated settings and listener cleanup.')
    finally:
        if deploy.active():
            deploy.uninstall_agent(deploy.active()['label'])
