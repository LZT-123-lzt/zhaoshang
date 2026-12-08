param(
  [int]$Port = 3002,
  [switch]$Check,
  [string]$Message = ''
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

$cred = Join-Path $root 'pg\credentials.txt'
if (-not (Test-Path -LiteralPath $cred)) { throw "missing credentials file: $cred" }
$url = ((Get-Content -LiteralPath $cred -Encoding UTF8 | Where-Object { $_ -like 'DATABASE_URL=*' }) -replace '^DATABASE_URL=', '').Trim()
if (-not $url) { throw 'DATABASE_URL not found in pg\credentials.txt' }

$env:DATABASE_URL = $url
$env:PORT = "$Port"
$env:DASHBOARD_TARGET = '60'

$envFile = Join-Path $root 'maiya.env'
if (Test-Path -LiteralPath $envFile) {
  Get-Content -LiteralPath $envFile -Encoding UTF8 | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith('#') -and $line -match '^([A-Za-z0-9_]+)\s*=\s*(.*)$') {
      Set-Item -Path ('env:' + $matches[1]) -Value $matches[2].Trim()
    }
  }
  Write-Host 'maiya env loaded from maiya.env'
} else {
  Write-Host 'maiya.env not found: agent stays in local rules mode'
}

$app = Join-Path $root 'investment-agent-poc'
Set-Location -LiteralPath $app

if ($Check) {
  $argsList = @('agent-check.mjs')
  if ($Message) { $argsList += @('--send', $Message) }
  & node @argsList
  exit $LASTEXITCODE
}

Write-Host "starting server on port $Port ..."
node server.mjs
