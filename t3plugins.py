#!/usr/bin/env python3
"""Build the v3cork frontend for T3 Code, or deploy it with its socket-activated workspace service."""
import argparse
import hashlib
import json
import os
import platform
import plistlib
import shutil
import struct
import subprocess
import tempfile
from pathlib import Path

from adapters import t3_0_1_18 as adapter, workspace

ROOT = Path(__file__).resolve().parent
VERSIONS = json.loads((ROOT / 'versions.json').read_text())
VERSION = VERSIONS['t3']['version']
APP = Path('/Applications/T3 Code (Beta).app')
HOME = Path.home() / '.t3'
INSTALLS = HOME / 't3-plugins'
SETTINGS = HOME / 'userdata/desktop-settings.json'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def app_version(app):
    with (app / 'Contents/Info.plist').open('rb') as src:
        return plistlib.load(src)['CFBundleShortVersionString']


def children(tree, prefix=Path()):
    for name, node in tree['files'].items():
        if name in ('', '.', '..') or '/' in name or 'link' in node:
            raise ValueError('Unexpected ASAR entry')
        path = prefix / name
        if 'files' in node:
            yield from children(node, path)
        else:
            yield path, node


def extract(app, stage):
    if VERSION != '0.1.18' or app_version(app) != VERSION or platform.machine() != 'arm64':
        raise ValueError('Unsupported desktop. Only macOS arm64 T3 v0.1.18 is supported.')
    archive = app / 'Contents/Resources/app.asar'
    client = 'apps/server/dist/client'
    matched = set()
    with archive.open('rb') as src:
        _, header_size, _, length = struct.unpack('<4I', src.read(16))
        if not 0 < length < header_size < 32 * 1024 * 1024:
            raise ValueError('Unexpected ASAR header')
        tree = json.loads(src.read(length))
        for part in client.split('/'):
            tree = tree['files'][part]
        for path, node in children(tree):
            if node.get('unpacked'):
                data = (archive.with_suffix('.asar.unpacked') / client / path).read_bytes()
            else:
                src.seek(8 + header_size + int(node['offset']))
                data = src.read(node['size'])
            if len(data) != node['size'] or digest(data) != node['integrity']['hash']:
                raise ValueError('Damaged desktop asset: ' + str(path))
            if str(path) in adapter.HASHES:
                matched.add(str(path))
            target = stage / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(adapter.transform(str(path), data))
    if matched != set(adapter.HASHES):
        raise ValueError('Missing desktop assets. No changes installed.')
    shutil.copytree(ROOT / 'plugins', stage / 'plugins')
    work = stage / 'plugins' / 'workspace'
    (work / 'lua-local.js').write_text(workspace.local_parser(ROOT))
    shutil.copyfile(ROOT / 'service' / 'symbols.js', work / 'symbols.js')
    shutil.copyfile(ROOT / 'adapters/T3-LICENSE', stage / 'T3-LICENSE')
    (stage / 'plugins/start.js').write_text(
        'import {allowBoot} from "./compatibility.js";\n'
        f'if (await allowBoot(window.desktopBridge, "{VERSION}")) {{\n'
        '  await import("./workspace/launcher.js");\n'
        f'  await import("../assets/{adapter.INDEX}");\n'
        '}\n')
    if app_version(app) != VERSION:
        raise ValueError('Desktop changed during extraction')


def fingerprint(folder):
    h = hashlib.sha256()
    for path in sorted(folder.rglob('*')):
        if path.is_symlink():
            raise ValueError('Unexpected symlink')
        if path.is_file() and path.name not in ('t3-plugins.json', '.DS_Store'):
            h.update(str(path.relative_to(folder)).encode() + b'\0')
            h.update(hashlib.sha256(path.read_bytes()).digest())
    return h.hexdigest()


def build(app, parent, connection=None):
    parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tempfile.TemporaryDirectory(dir=parent) as tmp:
        stage = Path(tmp) / 'frontend'
        stage.mkdir()
        extract(app, stage)
        if connection:
            private = stage/'plugins/workspace/connection.js'
            private.write_text('export default Object.freeze(' + json.dumps(connection, separators=(',',':')) + ')\n')
            private.chmod(0o600)
            stage.chmod(0o700)
        sha = fingerprint(stage)
        (stage / 't3-plugins.json').write_text(json.dumps({**VERSIONS, 'sha256': sha}, indent=2) + '\n')
        dest = parent / f"v{VERSIONS['version']}-t3-{VERSION}-{sha[:12]}"
        if dest.exists():
            if dest.is_symlink() or fingerprint(dest) != sha:
                raise ValueError('Existing build modified. Refusing to overwrite it.')
        else:
            stage.rename(dest)
        return dest.resolve()


def preference():
    return json.loads(SETTINGS.read_bytes()).get('customFrontend') if SETTINGS.exists() else None


def owned(frontend):
    if not isinstance(frontend, dict) or not isinstance(frontend.get('directory'), str):
        return False
    folder = Path(frontend['directory'])
    return folder.parent == INSTALLS.resolve() and (folder / 't3-plugins.json').is_file()


def configure(folder):
    if SETTINGS.is_symlink():
        raise ValueError('Settings symlink not supported')
    before = SETTINGS.read_bytes() if SETTINGS.exists() else b'{}'
    doc = json.loads(before)
    current = doc.get('customFrontend')
    if current and not owned(current):
        raise ValueError('Another custom frontend is selected. No changes made.')
    if folder is None:
        if not current:
            return
        del doc['customFrontend']
    else:
        selected = {'directory': str(folder)}
        if current == selected:
            return
        doc['customFrontend'] = selected
    INSTALLS.mkdir(parents=True, exist_ok=True, mode=0o700)
    backup = INSTALLS / ('desktop-settings-' + digest(before)[:12] + '.bak')
    if not backup.exists():
        with backup.open('xb') as out:
            out.write(before)
    SETTINGS.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=SETTINGS.parent) as tmp:
        pending = Path(tmp) / SETTINGS.name
        pending.write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')) + '\n')
        pending.chmod(0o600)
        if (SETTINGS.read_bytes() if SETTINGS.exists() else b'{}') != before:
            raise ValueError('Settings changed. Retry with T3 closed.')
        os.replace(pending, SETTINGS)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    from adapters import deployment
    import sys
    tool = sys.modules[__name__]
    parser.add_argument('command', choices=('build', 'install', 'refresh', 'status', 'check', 'restore', 'key'))
    parser.add_argument('--loaded-frontend', type=Path, help='installed custom frontend currently loaded by T3')
    parser.add_argument('--workspace', type=Path, action='append', default=[], help='approved local T3 project root')
    parser.add_argument('--repo', type=Path, action='append', default=[], help='additional worktree below an approved root')
    parser.add_argument('--project-file', type=Path, action='append', default=[], help='Lua settings in a .code-workspace file')
    parser.add_argument('--environment-id', help='local T3 environment ID')
    parser.add_argument('--import-vscode', action='store_true', help='read Lua Pinpoint preferences only')
    parser.add_argument('--node', type=Path)
    parser.add_argument('--rg', type=Path)
    parser.add_argument('--magpie-url')
    parser.add_argument('--external-url')
    parser.add_argument('--provider', choices=('magpie','compatible','deepseek'))
    parser.add_argument('--app', type=Path, default=APP)
    args = parser.parse_args()
    if args.command == 'restore':
        return deployment.restore(tool)
    if args.command == 'key':
        return deployment.set_key(args.provider)
    if args.command == 'install':
        return deployment.install(tool,args)
    if args.command == 'refresh':
        from adapters import live
        return live.publish(tool, deployment, args.loaded_frontend, args.app)
    if args.command in ('status','check'):
        current = preference()
        print('Installed desktop:', app_version(args.app), ' / compatible:', VERSION)
        if owned(current):
            path = Path(current['directory'])
            meta = json.loads((path / 't3-plugins.json').read_bytes())
            print('Selected on disk:', path)
            if meta['sha256'] != fingerprint(path):
                raise ValueError('Selected frontend has changed')
            print('Verified:', meta['version'], 'for T3', meta['t3']['version'])
        else:
            print('Other custom frontend selected.' if current else 'Bundled frontend selected.')
        deployment.status(tool, args.command == 'check')
        return
    print(build(args.app, ROOT / 'dist'))


if __name__ == '__main__':
    try:
        main()
    except (OSError, KeyError, ValueError, struct.error, subprocess.SubprocessError) as error:
        raise SystemExit(str(error))
