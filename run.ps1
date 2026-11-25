# Convenience launcher: use a working installed CPython; never install anything.
$ErrorActionPreference = 'Stop'
$pythonCandidates = @(
    (Join-Path $env:LOCALAPPDATA 'Python\pythoncore-3.14-64\python.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python314\python.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python313\python.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python312\python.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python311\python.exe'),
    'C:\Program Files\QGIS 3.44.15\apps\Python312\python.exe'
)
$pythonCommand = Get-Command python -ErrorAction SilentlyContinue
if ($pythonCommand) { $pythonCandidates += $pythonCommand.Source }
foreach ($pythonCandidate in $pythonCandidates) {
    if (-not (Test-Path -LiteralPath $pythonCandidate)) { continue }
    & $pythonCandidate -c 'import http.server, json, math, pathlib, unittest' 2>$null
    if ($LASTEXITCODE -eq 0) {
        Write-Host "Using $pythonCandidate"
        & $pythonCandidate (Join-Path $PSScriptRoot 'server.py')
        exit $LASTEXITCODE
    }
}
throw 'No working CPython found. Run server.py with your installed Python 3.11+ executable.'
