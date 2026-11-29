$ErrorActionPreference = 'Stop'

$snapshot = $PSScriptRoot
$repo = Split-Path (Split-Path $snapshot -Parent) -Parent

$expected = @{
  'index.html'       = 'CD56B3A801319C15515B4C15165B497FB078BBAFDFFA16013DE75345ABF6465A'
  'api\gemini.js'    = '34A4FD80EA8A910B7A3FE53A40385B4BEEC5D99C692B302BF67DFD8933F8643C'
  'api\sheets.js'    = '677D8E132CCCAF6DF11774C4C78165DB98E5A75D6F2F02C930C99EBE8659E698'
  'apps-script.gs'   = '35223364739886E292F96F912B327989D3FC88E06D4AC7E831E462492D47E5E7'
  'source-archive.zip' = '8A5F624917778A1E657472DCF2C881F52E2B2BC4B3097FBA2A256C03AEB85046'
}

$failed = $false
$rows = foreach ($rel in $expected.Keys) {
  $path = Join-Path $snapshot $rel
  $actual = if (Test-Path -LiteralPath $path) { (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash } else { 'MISSING' }
  $ok = $actual -eq $expected[$rel]
  if (-not $ok) { $failed = $true }
  [pscustomobject]@{
    Check = 'snapshot'
    File = $rel
    Status = if ($ok) { 'PASS' } else { 'FAIL' }
  }
}

foreach ($rel in @('index.html','api\gemini.js','api\sheets.js')) {
  $livePath = Join-Path $repo $rel
  $snapPath = Join-Path $snapshot $rel
  $liveHash = if (Test-Path -LiteralPath $livePath) { (Get-FileHash -Algorithm SHA256 -LiteralPath $livePath).Hash } else { 'MISSING' }
  $snapHash = if (Test-Path -LiteralPath $snapPath) { (Get-FileHash -Algorithm SHA256 -LiteralPath $snapPath).Hash } else { 'MISSING' }
  $ok = $liveHash -eq $snapHash
  $rows += [pscustomobject]@{
    Check = 'current-repo-compare'
    File = $rel
    Status = if ($ok) { 'MATCH' } else { 'DIFFERS' }
  }
}

$rows | Format-Table -AutoSize

if ($failed) {
  Write-Host 'Fallback verification failed. Do not restore until the mismatch is understood.' -ForegroundColor Red
  exit 1
}

Write-Host 'Fallback snapshot is intact. Current repository comparison is informational.' -ForegroundColor Green
