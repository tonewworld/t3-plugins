"""On-demand bridge test. Uses a unique, temporary launchd listener, never selects a frontend."""
import json
from pathlib import Path
import secrets
from types import SimpleNamespace
import sys
import tempfile
import time
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import t3plugins as tool
from adapters import deployment as launch, registration

with tempfile.TemporaryDirectory(prefix='my-t3-socket-') as temp:
    root=Path(temp).resolve()
    options=SimpleNamespace(workspace=[root],environment_id='test',project_file=[],repo=[],
        import_vscode=False,node=None,rg=None,magpie_url=None,external_url=None)
    config=registration.create(options)
    config['dataDir']=str(root/'data')
    label=launch.PREFIX+'test-'+secrets.token_hex(6)
    folder=root/'private'
    launch.private_runtime(tool,config,folder)
    # Reduce *only* this temporary build's idle delay for the cold-restart check.
    script=folder/'service/server.js'
    script.write_text(script.read_text().replace('idleMs:120_000','idleMs:3400'))
    launch.activate(config,label,folder)
    try:
        for i in range(2):
            start=time.monotonic()
            launch.probe(config)
            print('cold',i,round((time.monotonic()-start)*1000),'ms',flush=True)
            if not i:
                time.sleep(5)
                state=launch.launch('print',launch.DOMAIN+'/'+label).stdout
                assert 'state = not running' in state or 'state = waiting' in state, 'listener did not go idle'
    except Exception:
        status=launch.launch('print',launch.DOMAIN+'/'+label,check=False).stdout.splitlines()
        print([s.strip() for s in status if 'state =' in s or 'exit code' in s or 'runs =' in s])
        raise
    finally:
        launch.uninstall_agent(label)
