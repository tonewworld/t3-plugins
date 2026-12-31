"""Publish an installed frontend to an already watched T3 custom-frontend directory."""
import ctypes
import json
import os
from pathlib import Path
import shutil
import tempfile


def exchange(left, right):
    # macOS renamex_np(RENAME_SWAP) is one atomic exchange, even for two
    # non-empty directories. Never leave a half-built frontend at either path.
    swap = ctypes.CDLL(None, use_errno=True).renamex_np
    swap.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]
    swap.restype = ctypes.c_int
    if swap(os.fsencode(left), os.fsencode(right), 0x00000002):
        code = ctypes.get_errno()
        raise OSError(code, os.strerror(code))


def snapshot(tool, folder):
    if (not folder.is_absolute() or folder.parent != tool.INSTALLS.resolve() or
            folder.is_symlink() or not folder.is_dir() or folder.stat().st_uid != os.getuid() or
            folder.stat().st_mode & 0o077):
        raise ValueError('Expected a private T3 Plugins installation directory')
    meta = folder/'t3-plugins.json'
    connection = folder/'plugins/workspace/connection.js'
    if meta.is_symlink() or not meta.is_file() or not (folder/'index.html').is_file():
        raise ValueError('Missing installed frontend metadata')
    info = json.loads(meta.read_text())
    if (info.get('t3') != tool.VERSIONS['t3'] or not info.get('plugins',{}).get('workspace') or
            tool.fingerprint(folder) != info.get('sha256') or not connection.is_file() or
            connection.stat().st_mode & 0o077):
        raise ValueError('Incompatible or modified frontend. No live update made.')
    prefix = 'export default Object.freeze('
    text = connection.read_text().strip()
    if not text.startswith(prefix) or not text.endswith(')'):
        raise ValueError('Expected an installed workspace connection')
    data = json.loads(text[len(prefix):-1])
    return info['sha256'], (data['environmentId'], data['workspaces'])


def publish(tool, deploy, folder, app):
    if not folder:
        raise ValueError('Pass --loaded-frontend with the directory currently shown in T3’s View menu')
    record = deploy.active()
    if not record or tool.app_version(app) != tool.VERSION:
        raise ValueError('Install a compatible frontend before publishing a live update')
    source = Path(record['frontend']['directory'])
    selected = tool.preference()
    live = {'directory': str(folder)}
    if live == record.get('previous') or selected not in (record['frontend'], live):
        raise ValueError('Refusing to change an unrelated frontend or the restore point')
    new_hash, scope = snapshot(tool, source)
    old_hash, old_scope = snapshot(tool, folder)
    if scope != old_scope:
        raise ValueError('Workspace registration changed. Select the new directory in T3’s View menu.')
    if new_hash == old_hash:
        print('Already current:', folder)
        return
    if not deploy.loaded(record['label']):
        raise ValueError('The installed workspace listener is unavailable')
    deploy.ensure_free(record)
    archive = Path(tempfile.mkdtemp(prefix='before-refresh-', dir=tool.INSTALLS))
    staged = archive/folder.name
    try:
        shutil.copytree(source, staged)
        # T3 watches the entry file's (mtime, size), including directory swaps.
        os.utime(staged/'index.html', None)
        if (tool.fingerprint(staged) != new_hash or snapshot(tool, folder)[0] != old_hash or
                deploy.active() != record or tool.preference() != selected):
            raise ValueError('Frontend changed while preparing the update')
        exchange(staged, folder)
    except Exception:
        shutil.rmtree(archive)
        raise
    try:
        deploy.store(deploy.STATE, {**record, 'live': live, 'backup': str(staged)})
    except Exception:
        exchange(staged, folder)
        raise
    print('Published to T3’s watched directory:', folder)
    print('Previous verified snapshot retained at:', staged)
