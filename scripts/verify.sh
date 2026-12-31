#!/bin/sh
# Local-only test suite. Never select a new frontend or use the user's Git remotes.
set -eu
cd "$(dirname "$0")/.."
node --test tests/*.test.js
python3 -B -m unittest discover -s tests -p 'test*.py'
snapshot=$(python3 -B t3plugins.py build)
node tests/frontend-smoke.mjs "$snapshot"
node tests/workspace-smoke.mjs "$snapshot"
python3 -B tests/socket_smoke.py
python3 -B tests/deployment_smoke.py
