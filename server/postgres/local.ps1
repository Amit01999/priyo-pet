param(
    [Parameter(Mandatory)][ValidateSet('start','stop','status')][string]$Action,
    [Parameter(Mandatory)][ValidateSet('dev','test')][string]$Target,
    [Parameter(Mandatory)][string]$BinDirectory,
    [ValidateRange(1,65535)][int]$Port,
    [ValidatePattern('^round08-[a-z0-9-]{1,40}$')][string]$Instance
)
$ErrorActionPreference = 'Stop'
$bin = (Resolve-Path -LiteralPath $BinDirectory).Path
if (-not $Port) { $Port = if ($Target -eq 'dev') { 55432 } else { 55433 } }
if ($Instance -and ($Target -ne 'test' -or $Port -lt 55434 -or $Port -gt 55489)) {
    throw 'Named rehearsal clusters require the test profile and an independent port from 55434 to 55489.'
}
$directory = Join-Path ([IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\postgres.local'))) $(if ($Instance) { $Instance } else { $Target })
$data = Join-Path $directory 'data'
$marker = Join-Path $directory 'initialized'
$database = "priyopet_$Target"

function Invoke-Pg([string]$Tool, [string[]]$ArgumentList) {
    & (Join-Path $bin "$Tool.exe") @ArgumentList
    if ($LASTEXITCODE -ne 0) { throw "$Tool failed for the dedicated $Target PostgreSQL cluster." }
}

if ($Action -ne 'start') {
    if (-not (Test-Path -LiteralPath $marker -PathType Leaf)) {
        throw "No initialized PriyoPet $Target cluster at $directory."
    }
    if ($Action -eq 'stop') { Invoke-Pg 'pg_ctl' @('-D', $data, '-w', '-m', 'fast', 'stop') }
    else { Invoke-Pg 'pg_ctl' @('-D', $data, 'status') }
    return
}

New-Item -ItemType Directory -Path $directory -Force | Out-Null
$fresh = -not (Test-Path -LiteralPath $marker -PathType Leaf)
if ($fresh -and (Test-Path -LiteralPath $data)) {
    throw "The dedicated $Target path already contains data without an initialization marker. Inspect it before retrying."
}
if (Test-Path -LiteralPath (Join-Path $data 'postmaster.pid')) {
    & (Join-Path $bin 'pg_ctl.exe') -D $data status
    if ($LASTEXITCODE -eq 0) { return }
    if ($LASTEXITCODE -ne 3) { throw "Unable to verify the existing $Target PostgreSQL process." }
}

# Credentials below are only for freshly created loopback fixtures.
$bootstrapPassword = "priyopet-$Target-bootstrap-only"
if ($fresh) {
    $pwfile = Join-Path $directory 'bootstrap.pw'
    try {
        Set-Content -LiteralPath $pwfile -Value $bootstrapPassword -Encoding ascii
        Invoke-Pg 'initdb' @('-D', $data, '-U', 'postgres', "--pwfile=$pwfile", '--encoding=UTF8',
            '--auth=scram-sha-256', '--locale=C', '--locale-provider=icu', '--icu-locale=en-BD')
    } finally {
        if (Test-Path -LiteralPath $pwfile) { Remove-Item -LiteralPath $pwfile }
    }
}

Invoke-Pg 'pg_ctl' @('-D', $data, '-l', (Join-Path $directory 'postgres.log'), '-o', "-h 127.0.0.1 -p $Port", '-w', 'start')
if ($fresh) {
    try {
        & (Join-Path $PSScriptRoot '..\node_modules\.bin\tsx.cmd') (Join-Path $PSScriptRoot 'bootstrap.ts') $Target $Port
        if ($LASTEXITCODE -ne 0) { throw "Dedicated $Target bootstrap failed." }
        Set-Content -LiteralPath $marker -Value $database -Encoding ascii
    } catch {
        Invoke-Pg 'pg_ctl' @('-D', $data, '-w', '-m', 'fast', 'stop')
        throw
    }
}
Write-Output "PriyoPet PostgreSQL $Target ready on 127.0.0.1:$Port."
