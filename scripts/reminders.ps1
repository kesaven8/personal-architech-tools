param(
    [Parameter(Mandatory, Position = 0)]
    [ValidateSet('Install', 'Test', 'Remove')]
    [string]$Action,

    [string]$DataPath
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$userSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
# Keep the installed Windows identity and state directory for existing reminders.
$taskName = "Architech Reminders ($userSid)"
$installDir = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Architech\Reminders'
$executable = Join-Path $installDir 'Architech.Reminders.exe'
$log = Join-Path $installDir 'reminders.log'

switch ($Action) {
    'Remove' {
        if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
            Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
        }
        Write-Output 'System Workbench reminders are disabled for this Windows account.'
        return
    }
    'Test' {
        if (!(Test-Path -LiteralPath $executable -PathType Leaf)) {
            throw 'Install System Workbench reminders before sending a test notification.'
        }
        $process = Start-Process -FilePath $executable -ArgumentList '--test' -WindowStyle Hidden -Wait -PassThru
        if ($process.ExitCode -ne 0) { throw "The test notification failed. See $log." }
        Write-Output 'A test notification was posted to Windows.'
        return
    }
}

if (!$DataPath) {
    $config = & docker compose --project-directory $projectRoot config --format json
    if ($LASTEXITCODE -ne 0) { throw 'Could not read the Docker Compose data path. Specify -DataPath to set it directly.' }
    $mount = ($config | ConvertFrom-Json).services.diagrams.volumes |
        Where-Object { $_.type -eq 'bind' -and $_.target -eq '/data' }
    $DataPath = $mount.source
    if (!$DataPath) { throw 'Could not find the System Workbench data mount. Specify -DataPath to set it directly.' }
}
$DataPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($DataPath)

$runtime = switch ([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()) {
    'X64' { 'win-x64' }
    'Arm64' { 'win-arm64' }
    default { throw 'System Workbench reminders require an x64 or Arm64 version of Windows.' }
}

& dotnet publish (Join-Path $PSScriptRoot 'reminders\SystemNotebook.Reminders.csproj') -c Release -r $runtime --self-contained -o $installDir
if ($LASTEXITCODE -ne 0) { throw 'Could not build the System Workbench reminder helper. Check the .NET SDK and NuGet output above.' }

# 04:00 UTC is 08:00 in Mauritius. Repeating indefinitely lets Windows catch up after a missed start.
$start = [DateTime]::UtcNow.ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture) + 'T04:00:00+00:00'
$xmlExecutable = [System.Security.SecurityElement]::Escape($executable)
$quotedPath = $DataPath -replace '(\\+)$', '$1$1'
$xmlArguments = [System.Security.SecurityElement]::Escape('--daily "' + $quotedPath + '"')
$definition = @"
<Task version="1.3" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Shows today's System Workbench tasks every morning in Mauritius.</Description></RegistrationInfo>
  <Triggers>
    <TimeTrigger>
      <Repetition><Interval>PT15M</Interval></Repetition>
      <StartBoundary>$start</StartBoundary>
    </TimeTrigger>
    <LogonTrigger><UserId>$userSid</UserId></LogonTrigger>
    <SessionStateChangeTrigger><UserId>$userSid</UserId><StateChange>SessionUnlock</StateChange></SessionStateChangeTrigger>
  </Triggers>
  <Principals>
    <Principal id="User"><UserId>$userSid</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <ExecutionTimeLimit>PT5M</ExecutionTimeLimit>
  </Settings>
  <Actions Context="User"><Exec><Command>$xmlExecutable</Command><Arguments>$xmlArguments</Arguments></Exec></Actions>
</Task>
"@

Register-ScheduledTask -TaskName $taskName -Xml $definition -Force | Out-Null
Write-Output "System Workbench reminders are scheduled daily at 8:00 a.m. Mauritius time. Data folder: $DataPath"
