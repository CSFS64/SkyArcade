$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (!(Test-Path 'node_modules/three/build/three.module.js')) {
  npm.cmd install --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed' }
}
if (!(Test-Path '.venv/Scripts/python.exe')) {
  python -m venv .venv
  if ($LASTEXITCODE -ne 0) { throw 'Python venv creation failed; install Python 3.11-3.13 x64' }
}
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt
if ($LASTEXITCODE -ne 0) { throw 'JSBSim installation failed' }
node scripts/check-fdm.mjs
if ($LASTEXITCODE -ne 0) { throw 'JSBSim startup self-test failed; no arcade fallback' }
$required = @('public/assets/ground-diff.jpg','public/assets/ground-normal.jpg','public/assets/waternormals.jpg','public/assets/models/pine_tree_01/tree.gltf','public/assets/models/tree_small_02/tree.gltf','public/assets/.scenery-ready')
if (@($required | Where-Object { !(Test-Path $_) }).Count -gt 0) {
  npm.cmd run assets
  if ($LASTEXITCODE -ne 0) { throw 'Scenery asset installation failed' }
  New-Item -Path public/assets/.scenery-ready -ItemType File -Force | Out-Null
}
npm.cmd start
