"""Versioned frontend and socket-activated service installation for one macOS user."""
import getpass
import hashlib
import http.client
import json
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import tempfile
from . import registration

BASE = registration.STORE
STATE = BASE / 'active.json'
AGENTS = Path.home() / 'Library/LaunchAgents'
PREFIX = 'org.tonewworld.t3-plugins.'
LEGACY_PREFIX = 'org.tonewworld.my-t3code.'
DOMAIN = 'gui/' + str(os.getuid())


def atomic(file, data):
    file.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    if file.is_symlink():
        raise ValueError('Refusing to overwrite a symlink')
    with tempfile.TemporaryDirectory(dir=file.parent) as temp:
        dest = Path(temp)/file.name
        dest.write_bytes(data)
        dest.chmod(0o600)
        os.replace(dest,file)


def store(file, data):
    atomic(file,json.dumps(data,ensure_ascii=False,indent=2).encode())


def active():
    if not STATE.exists():
        return None
    doc=json.loads(STATE.read_bytes())
    if not doc['label'].startswith((PREFIX, LEGACY_PREFIX)) or Path(doc['label']).name != doc['label']:
        raise ValueError('Unrecognized local installation')
    return doc


def launch(*args, check=True):
    proc = subprocess.run(['/bin/launchctl',*args],capture_output=True,text=True,timeout=20)
    if check and proc.returncode:
        raise ValueError('launchctl failed: ' + proc.stderr.strip()[:240])
    return proc


def loaded(label):
    return launch('print',DOMAIN+'/'+label,check=False).returncode == 0


def agent_path(label):
    return AGENTS / (label + '.plist')


def activate(config, label, folder):
    service = folder/'service'
    executable = ['/usr/bin/python3','-I','-B',str(service/'activate.py'),config['node'],
                  str(service/'server.js'),str(folder/'config.json')]
    doc = {'Label':label,'ProgramArguments':executable,'WorkingDirectory':str(folder),
           'EnvironmentVariables':{'PATH':os.pathsep.join(dict.fromkeys([
               str(Path(config['node']).parent),str(Path.home()/'.local/bin'),
               '/opt/homebrew/bin','/usr/local/bin','/usr/bin','/bin','/usr/sbin','/sbin']))},
           'ProcessType':'Interactive','ThrottleInterval':3,'ExitTimeOut':120,
           'Sockets':{'Workspace':{'SockType':'stream','SockFamily':'IPv4','SockPassive':True,
                                    'SockNodeName':'127.0.0.1','SockServiceName':str(config['port'])}}}
    file=agent_path(label)
    if file.exists() or loaded(label):
        raise ValueError('A service with this label is already registered')
    atomic(file,plistlib.dumps(doc))
    try:
        launch('bootstrap',DOMAIN,str(file))
    except Exception:
        file.unlink(missing_ok=True)
        raise


def request(config, action, workspace, **params):
    client=http.client.HTTPConnection('127.0.0.1',config['port'],timeout=15)
    try:
        body=json.dumps({'environmentId':config['environmentId'],'root':workspace['root'],**params})
        headers={'X-My-T3-Client':'desktop-v1','Content-Type':'application/json','Authorization':'Bearer '+config['token']}
        # An upgrade must still be able to check 0.7.0 for in-flight writes.
        if action=='busy':
            headers['Origin']='t3code://app'
        client.request('POST','/v1/'+action,body=body,headers=headers)
        result=client.getresponse()
        if result.status != 200:
            raise ValueError('Local check failed for ' + action + ' (HTTP ' + str(result.status) + ')')
        parsed=json.loads(result.read())
        if parsed.get('v') != 1:
            raise ValueError('Incompatible local service')
        return parsed['data']
    finally:
        client.close()


def probe(config):
    # Mirror T3's production Electron header policy, including its preflight.
    client=http.client.HTTPConnection('127.0.0.1',config['port'],timeout=15)
    try:
        client.request('OPTIONS','/v1/repos',headers={'Access-Control-Request-Method':'POST',
            'Access-Control-Request-Headers':'authorization,content-type,x-my-t3-client'})
        response=client.getresponse()
        if (response.status != 204 or response.getheader('Access-Control-Allow-Origin') != 't3code://app' or
                'x-my-t3-client' not in response.getheader('Access-Control-Allow-Headers','').lower()):
            raise ValueError('Desktop preflight rejected by local service')
        response.read()
    finally:
        client.close()
    for entry in config['workspaces']:
        registered=request(config,'repos',entry)
        if registered != [r['path'] for r in entry['repos']]:
            raise ValueError('Local registration mismatch')
        request(config,'lua/settings',entry)
        for repo in registered:
            if request(config,'state',entry,repo=repo)['path'] != repo:
                raise ValueError('Local repository mismatch')


def uninstall_agent(label):
    if loaded(label):
        launch('bootout',DOMAIN+'/'+label)
    agent_path(label).unlink(missing_ok=True)


def private_runtime(tool,config,folder):
    folder.mkdir(mode=0o700,parents=True)
    service=folder/'service'
    shutil.copytree(tool.ROOT/'service',service,ignore=shutil.ignore_patterns('__pycache__','.DS_Store'))
    store(service/'package.json',{'private':True,'type':'module'})
    store(folder/'config.json',config)
    subprocess.run([config['node'],'--check',str(service/'server.js')],check=True,timeout=10)
    return tool.fingerprint(service)


def ensure_free(record):
    if not record or not loaded(record['label']):
        return
    # Never stop an in-progress confirmed Git operation during a reinstall.
    config=registration.read_config(BASE/record['label']/'config.json')
    if request(config,'busy',config['workspaces'][0]):
        raise ValueError('A confirmed Git operation is running. Retry after it finishes.')


def install(tool,args):
    os.umask(0o077)
    before=tool.preference()
    if before and not tool.owned(before):
        raise ValueError('Another custom frontend is selected. No changes made.')
    prior=active()
    register=any(getattr(args,key,None) for key in (
        'workspace','environment_id','repo','project_file','import_vscode','node','rg','magpie_url','external_url'))
    if not register and not prior:
        # Keep the original chat-only install usable without Node, Git,
        # workspace registration or a listener.
        target=tool.build(args.app,tool.INSTALLS)
        tool.configure(target)
        print('Selected chat plugins only:',target)
        print('For the code sidebar, pass --workspace and --environment-id.')
        return
    BASE.mkdir(parents=True,mode=0o700,exist_ok=True)
    if BASE.is_symlink() or BASE.stat().st_uid!=os.getuid() or BASE.stat().st_mode & 0o077:
        raise ValueError('Local runtime directory must be private to your account')
    if register:
        config=registration.create(args)
    else:
        # An upgrade does not rediscover repositories or import new editor
        # preferences. Only the loopback port and private token are renewed.
        path=BASE/prior['label']/'config.json'
        if path.resolve()!=path or path.stat().st_uid!=os.getuid() or path.stat().st_mode & 0o077:
            raise ValueError('Expected a private, local workspace configuration')
        config=registration.renew(registration.read_config(path))
    label=PREFIX + hashlib.sha256(config['token'].encode()).hexdigest()[:12]
    folder=BASE/label
    ensure_free(prior)
    made=False
    selected=False
    target=None
    try:
        sha=private_runtime(tool,config,folder)
        target=tool.build(args.app,tool.INSTALLS,registration.frontend(config))
        activate(config,label,folder)
        made=True
        probe(config)
        # A running desktop can persist its old snapshot again (e.g. on a
        # resize). Its listener is retired, so restoring such a snapshot
        # would leave a dead workspace. Preserve the original restore point.
        bound=before and (Path(before['directory'])/'plugins/workspace/connection.js').is_file()
        previous=prior.get('previous') if prior and (before==prior['frontend'] or bound) else before
        state={'frontend':{'directory':str(target)},'previous':previous,'label':label,'sha256':sha}
        if tool.preference()!=before or tool.app_version(args.app)!=tool.VERSION:
            raise ValueError('Desktop or selected frontend changed during installation')
        tool.configure(target)
        selected=True
        if tool.preference()!=state['frontend']:
            raise ValueError('Could not verify desktop selection')
        store(STATE,state)
    except Exception:
        if selected and tool.preference()=={'directory':str(target)}:
            tool.configure(Path(before['directory']) if before else None)
        if made:
            uninstall_agent(label)
        if folder.is_dir():
            shutil.rmtree(folder)
        if target and target.parent==tool.INSTALLS and target!=Path((before or {}).get('directory','.')):
            shutil.rmtree(target)
        raise
    if prior:
        uninstall_agent(prior['label'])
    print('Verified local installation:',target)
    print('Registered workspaces:',len(config['workspaces']),' / repositories:',sum(len(w['repos']) for w in config['workspaces']))
    print('Selected on disk. In a running desktop choose this directory via View → Use Custom Frontend.')


def is_active(tool,record,selection):
    if selection==record['frontend']:
        return True
    if not selection or selection!=record.get('live'):
        return False
    return tool.fingerprint(Path(selection['directory']))==tool.fingerprint(Path(record['frontend']['directory']))


def restore(tool):
    record=active()
    if not record:
        if tool.owned(tool.preference()):
            tool.configure(None)
            print('Bundled frontend selected for next launch.')
        else:
            print('No T3 Plugins installation to restore.')
        return
    current=tool.preference()
    previous=record.get('previous')
    ours=is_active(tool,record,current)
    if current and not ours and current!=previous:
        raise ValueError('Another frontend has since been selected. Refusing to replace it.')
    ensure_free(record)
    if ours:
        if previous:
            if not tool.owned(previous):
                raise ValueError('Previous frontend is unavailable')
            directory=Path(previous['directory'])
            metadata=json.loads((directory/'t3-plugins.json').read_bytes())
            if tool.fingerprint(directory)!=metadata['sha256']:
                raise ValueError('Previous frontend changed')
            tool.configure(directory)
        else:
            tool.configure(None)
    uninstall_agent(record['label'])
    STATE.unlink()
    print('Restored previous selection and unloaded local listener. Reopen T3 Code to use the change.')


def status(tool,run_probe=False):
    rec=active()
    if not rec:
        if run_probe:
            raise ValueError('No local installation')
        return
    folder=BASE/rec['label']
    if tool.fingerprint(folder/'service')!=rec['sha256']:
        raise ValueError('Local service files have changed')
    registered=loaded(rec['label'])
    print('Workspace listener registered:',registered,' / active frontend selected:',is_active(tool,rec,tool.preference()))
    if run_probe:
        if not registered:
            raise ValueError('Local listener is unavailable')
        config=registration.read_config(folder/'config.json')
        probe(config)
        print('Loopback, model settings and repository access verified.')


def set_key(provider):
    record=active()
    if not record:
        raise ValueError('Install a local workspace first')
    config=registration.read_config(BASE/record['label']/'config.json')
    url={'magpie':config['magpieBaseUrl'],'deepseek':'https://api.deepseek.com',
         'compatible':config['externalBaseUrl']}.get(provider)
    if not url:
        raise ValueError('Please register this endpoint first')
    url=registration.endpoint(url)
    url=url.removesuffix('/chat/completions')+'/chat/completions'
    ident='apiKey.'+hashlib.sha256(json.dumps(url,ensure_ascii=False).encode()).hexdigest()
    path=BASE/'data/credentials.json'
    values=registration.read_config(path) if path.exists() else {}
    value=getpass.getpass('API key for '+provider+' (leave blank to remove): ')
    if value:
        values[ident]=value.strip()
    else:
        values.pop(ident,None)
    store(path,values)
    print('Updated private local credential.')
