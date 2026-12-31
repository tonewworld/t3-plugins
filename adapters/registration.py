"""Build a local allowlist. Only copy explicitly supported editor preferences."""
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import secrets
from urllib.parse import urlsplit

# Preserve settings and local credentials from sidebar preview installs.
LEGACY_STORE = Path.home() / '.t3/my-t3code'
DEFAULT_STORE = Path.home() / '.t3/t3-plugins-data'
STORE = LEGACY_STORE if LEGACY_STORE.is_dir() and not DEFAULT_STORE.exists() else DEFAULT_STORE
USER_SETTINGS = Path.home() / 'Library/Application Support/Code/User/settings.json'
VSCODE_RG = Path('/Applications/Visual Studio Code.app/Contents/Resources/app/node_modules.asar.unpacked/@vscode/ripgrep-universal/bin/darwin-arm64/rg')
MODEL_KEYS = {'model', 'provider', 'effort', 'magpieModel', 'externalModel', 'cache', 'cacheDays',
              'confidenceThreshold', 'timeoutMs'}
PROJECT_KEYS = {'projectSemantics', 'projectSemanticsEnabled', 'exclude', 'sourceRoots'}


def read_config(path):
    # JSONC in a VS Code settings file. Preserve comment-like text inside strings.
    raw = path.read_text(encoding='utf-8-sig')
    raw = re.sub(r'"(?:\\.|[^"\\])*"|//[^\n]*|/\*.*?\*/',
                 lambda m: m[0] if m[0].startswith('"') else ' ', raw, flags=re.S)
    raw = re.sub(r'"(?:\\.|[^"\\])*"|,(?=\s*[}\]])',
                 lambda m: m[0] if m[0].startswith('"') else '', raw)
    value = json.loads(raw)
    if not isinstance(value, dict):
        raise ValueError('Expected a JSON object')
    return value


def prefs(data, keys):
    return {k: data['luaPinpoint.' + k] for k in keys if 'luaPinpoint.' + k in data}


def endpoint(url):
    p = urlsplit(url)
    if (not p.hostname or p.username or p.password or p.query or p.fragment or
        not (p.scheme == 'https' or (p.scheme == 'http' and p.hostname in ('localhost', '127.0.0.1', '::1')))):
        raise ValueError('Use HTTPS or loopback HTTP for the model endpoint. Do not include keys.')
    return url.rstrip('/')


def register(path):
    if path.is_symlink() or not path.is_dir() or not (path / '.git').exists():
        return None
    args = ['/usr/bin/git', '-C', str(path), 'rev-parse', '--path-format=absolute',
            '--show-toplevel', '--git-dir', '--git-common-dir']
    found = subprocess.run(args, env={**os.environ, 'GIT_OPTIONAL_LOCKS':'0'},
                           capture_output=True, text=True, timeout=10)
    if found.returncode != 0:
        return None
    top, private, common = found.stdout.strip().splitlines()
    if top != str(path) or Path(private).resolve() != Path(private) or Path(common).resolve() != Path(common):
        raise ValueError('Resolve worktree symlinks before registration')
    return {'path': top, 'gitDir': private, 'common': common}


def within(root, relative):
    if not isinstance(relative, str) or Path(relative).is_absolute() or '..' in Path(relative).parts:
        raise ValueError('Expected a project-relative directory')
    full = root / relative
    if full.resolve() != full or '.git' in Path(relative).parts:
        raise ValueError('A registered directory must not use symlinks or .git')
    return full


def discover(root, user, project=None, extra=()):
    root = root.expanduser().resolve(strict=True)
    if not root.is_dir() or root == Path('/') or root == Path.home().resolve():
        raise ValueError('Register a specific project directory')
    dirs = []
    settings = prefs(user, MODEL_KEYS | PROJECT_KEYS)
    if project:
        raw = read_config(project)
        settings.update(prefs(raw.get('settings', {}), PROJECT_KEYS))
        dirs = [within(root, row.get('path')) for row in raw.get('folders', [])]
        if any(not folder.is_dir() for folder in dirs):
            raise ValueError('A workspace folder is missing')
    main = register(root)
    candidates = list(dict.fromkeys(dirs + list(extra) +
                                    ([] if main else sorted(d for d in root.iterdir() if not d.name.startswith('.')))))
    repos = [repo for folder in candidates if folder != root for repo in [register(folder)] if repo]
    if main:
        repos.append(main)
    roots = []
    config = settings.pop('sourceRoots', {})
    exclude = settings.pop('exclude', [])
    if not isinstance(config, dict) or not isinstance(exclude, list):
        raise ValueError('Invalid Lua search scope')
    for folder in (dirs or [root]):
        values = config.get(folder.name, []) or ['.']
        if not isinstance(values, list):
            raise ValueError('Expected an array of Lua source roots')
        for rel in values:
            target = within(folder, rel)
            if not target.is_dir():
                raise ValueError('A configured Lua source root is missing')
            roots.append(target)
    return {'root': str(root), 'repos': repos, 'luaRoots': [str(p) for p in dict.fromkeys(roots)],
            'exclude': [str(within(r,d)) for r in roots for d in exclude], 'initial': settings}


def runtime(name, *paths):
    for possible in paths:
        if possible and Path(possible).is_file() and os.access(possible, os.X_OK):
            return str(Path(possible).absolute())
    raise ValueError('Cannot find ' + name + '. Specify its path explicitly.')


def create(args):
    if not args.workspace or not args.environment_id:
        raise ValueError('Pass --workspace and --environment-id to register the local machine')
    folders = list(dict.fromkeys(w.expanduser().resolve(strict=True) for w in args.workspace))
    projects = {p.expanduser().resolve(strict=True).parent:p.expanduser().resolve() for p in args.project_file}
    if any(root not in folders for root in projects):
        raise ValueError('Project files must be in a registered workspace')
    editor = read_config(USER_SETTINGS) if args.import_vscode else {}
    additional = [p.expanduser().resolve(strict=True) for p in args.repo]
    if any(not any(root in folder.parents for root in folders) or not register(folder) for folder in additional):
        raise ValueError('Additional repositories must be working trees in a registered workspace')
    workspaces = [discover(root, editor, projects.get(root), [p for p in additional if root in p.parents])
                  for root in folders]
    node = runtime('node', args.node, Path.home()/'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node',
                   shutil.which('node'))
    version = subprocess.check_output([node, '-p', 'process.versions.node'],text=True).strip()
    if int(version.split('.')[0]) < 22:
        raise ValueError('Node.js 22 or later is required')
    rg = runtime('rg', args.rg, '/opt/homebrew/bin/rg', '/usr/local/bin/rg',
                 Path.home()/'.codex/packages/standalone/current/codex-path/rg',shutil.which('rg'),VSCODE_RG)
    return renew({'environmentId': args.environment_id, 'workspaces': workspaces,
            'magpieBaseUrl':endpoint(args.magpie_url or editor.get('luaPinpoint.magpieBaseUrl') or 'http://127.0.0.1:3425/v1'),
            'externalBaseUrl':endpoint(args.external_url) if args.external_url else '',
            'rg':rg, 'codex':shutil.which('codex') or '', 'node':node,
            'dataDir':str(STORE/'data')})


def renew(config):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(('127.0.0.1',0))
        port = sock.getsockname()[1]
    return {**config, 'token':secrets.token_urlsafe(32), 'port':port}


def frontend(config):
    return {'environmentId':config['environmentId'], 'token':config['token'], 'port':config['port'],
            'workspaces':[{'root':w['root'],'repos':[r['path'] for r in w['repos']]} for w in config['workspaces']]}
