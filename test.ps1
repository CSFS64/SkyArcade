$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
npm.cmd test
if ($LASTEXITCODE -ne 0) { throw 'Regression tests failed' }
node scripts/check-fdm.mjs
if ($LASTEXITCODE -ne 0) { throw 'Real JSBSim self-test failed; run start.ps1 first' }
node tests/civilian-live.mjs
if ($LASTEXITCODE -ne 0) { throw 'Civilian integration tests failed' }
