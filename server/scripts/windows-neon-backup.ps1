#Requires -Version 5.1
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)] [ValidateSet('Describe','Register','Run','Status')] [string] $Action,
    [Parameter(Mandatory)] [ValidateSet('staging','production')] [string] $Profile,
    [ValidatePattern('^(?:[01][0-9]|2[0-3]):[0-5][0-9]$')] [string] $At = '03:00',
    [string] $NodePath
)

$ErrorActionPreference = 'Stop'
$taskName = 'PriyoPet-Neon-Backup-' + $Profile
$server = Split-Path -Parent $PSScriptRoot
$safeFolder = Join-Path $server ('postgres.local\neon-' + $Profile)
$credentials = Join-Path $safeFolder 'backup-task.env'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$allowed = @($identity.User.Value, 'S-1-5-18', 'S-1-5-32-544')

function Assert-PrivatePath([string] $Path, [bool] $Container) {
    $item = Get-Item -LiteralPath $Path -Force
    if ($item.PSIsContainer -ne $Container -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Backup task paths must be regular local files or directories.'
    }
    $acl = Get-Acl -LiteralPath $Path
    $rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
    if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin $allowed -or
        @($rules | Where-Object { $_.AccessControlType -eq 'Allow' -and $_.IdentityReference.Value -notin $allowed }).Count) {
        throw 'Restrict the profile folder and its backup task files to the task user, SYSTEM and local administrators.'
    }
}

if ($Action -eq 'Describe') {
    [pscustomobject]@{ Task = $taskName; DailyAtLocalTime = $At; RunWhenUserSignsIn = $true; StartWhenAvailable = $true;
        Retries = 3; RetryIntervalMinutes = 15; ExecutionLimitMinutes = 45; ParallelPolicy = 'IgnoreNew'; IndependentCopy = $false }
    return
}

if ($Action -eq 'Status') {
    $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if ($task) { $task | Get-ScheduledTaskInfo | Select-Object LastRunTime, LastTaskResult, NextRunTime, NumberOfMissedRuns }
    if (Test-Path -LiteralPath $safeFolder -PathType Container) {
        Assert-PrivatePath $safeFolder $true
        foreach ($name in 'backup-last-run.json','backup-last-failure.json') {
            $record = Join-Path $safeFolder $name
            if (Test-Path -LiteralPath $record -PathType Leaf) {
                Assert-PrivatePath $record $false
                Get-Content -LiteralPath $record -Raw | ConvertFrom-Json | Select-Object profile, at, status
            }
        }
    }
    return
}

if ((Get-Item -LiteralPath (Split-Path -Parent $safeFolder) -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw 'Keep the profile under the repository private directory.'
}
Assert-PrivatePath $safeFolder $true
Assert-PrivatePath $credentials $false
if (-not $NodePath) { $NodePath = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source }
if (-not [IO.Path]::IsPathRooted($NodePath) -or -not (Test-Path -LiteralPath $NodePath -PathType Leaf)) {
    throw 'Pass the absolute path of the installed Node executable.'
}

if ($Action -eq 'Register') {
    $arguments = '-NoProfile -NonInteractive -File "{0}" -Action Run -Profile {1} -NodePath "{2}"' -f $PSCommandPath,$Profile,$NodePath
    $powershellPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $command = New-ScheduledTaskAction -Execute $powershellPath -Argument $arguments -WorkingDirectory $server
    $daily = New-ScheduledTaskTrigger -Daily -At ([datetime]::Today.Add([timespan]::ParseExact($At,'hh\:mm',[cultureinfo]::InvariantCulture)))
    $onSignIn = New-ScheduledTaskTrigger -AtLogOn -User $identity.Name
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -RestartCount 3 `
        -RestartInterval (New-TimeSpan -Minutes 15) -ExecutionTimeLimit (New-TimeSpan -Minutes 45)
    $principal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Limited
    if ($PSCmdlet.ShouldProcess($taskName,'Register interactive-user encrypted backup task')) {
        Register-ScheduledTask -TaskName $taskName -Action $command -Trigger @($daily,$onSignIn) -Settings $settings `
            -Principal $principal -Description 'PriyoPet encrypted local backup with profile guard' -Force |
            Select-Object TaskName,State
    }
    return
}

$status = 'failed'
Push-Location -LiteralPath $server
try {
    $output = & $NodePath --import tsx scripts/neon-backup.ts schedule-local $Profile 2>$null
    if ($LASTEXITCODE -eq 0) {
        $result = ($output | Select-Object -Last 1) | ConvertFrom-Json
        if ($result.profile -eq $Profile -and $result.independentCopy -eq $false) {
            if ($result.status -in @('already-captured','capture-in-progress')) { $status = $result.status }
            elseif ($result.archive -eq 'database.dump.age') { $status = 'captured' }
        }
    }
} catch {
    $status = 'failed'
} finally {
    Pop-Location
}

$entry = [ordered]@{ profile = $Profile; at = [datetime]::UtcNow.ToString('o'); status = $status }
$names = @('backup-last-run.json')
if ($status -eq 'failed') { $names += 'backup-last-failure.json' }
foreach ($name in $names) {
    $record = Join-Path $safeFolder $name
    if (Test-Path -LiteralPath $record) { Assert-PrivatePath $record $false }
    $pending = Join-Path $safeFolder ([guid]::NewGuid().ToString('N') + '.pending')
    [IO.File]::WriteAllText($pending, ($entry | ConvertTo-Json -Compress))
    if ([IO.File]::Exists($record)) { [IO.File]::Replace($pending,$record,[NullString]::Value) }
    else { [IO.File]::Move($pending,$record) }
}
if ($status -in @('failed','capture-in-progress')) { exit 1 }
