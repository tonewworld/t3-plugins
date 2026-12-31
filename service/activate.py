"""Hand launchd's loopback listening socket to Node. No polling or keepalive."""
import ctypes
import os
import sys

node, entry, config = sys.argv[1:]
libc = ctypes.CDLL(None)
activate = libc.launch_activate_socket
fds = ctypes.POINTER(ctypes.c_int)()
count = ctypes.c_size_t(0)
activate.argtypes = (ctypes.c_char_p, ctypes.POINTER(type(fds)), ctypes.POINTER(ctypes.c_size_t))
activate.restype = ctypes.c_int
code = activate(b'Workspace', ctypes.byref(fds), ctypes.byref(count))
if code or count.value != 1:
    raise SystemExit('No local workspace socket available')
fd = fds[0]
os.set_inheritable(fd, True)
# Only pass through the user session variables required by local Git / model clients.
allowed = ('HOME', 'USER', 'LOGNAME', 'TMPDIR', 'SSH_AUTH_SOCK', 'LANG', 'LC_ALL', 'PATH')
environment = {key: os.environ[key] for key in allowed if key in os.environ}
os.execve(node, [node, entry, config, str(fd)], environment)
