#!/usr/bin/env bash
# Run as the deployment user in a fresh release directory.
set -euo pipefail
cd "$(dirname "$0")/.."
node -e 'const [major,minor]=process.versions.node.split(".").map(Number);if(major<22||(major===22&&minor<13))throw Error("Node 22.13+ required")'
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
node --check server.mjs
node scripts/check-fdm.mjs
node --test tests/flight-replay.test.mjs
test -s public/assets/models/village-kit/pine.glb
test -s public/fdm/jsbsim.wasm
echo "Release validated. No running service was modified."
