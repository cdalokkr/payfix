Add-Type -AssemblyName System.Windows.Forms

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$syncPunchScript = Join-Path $ScriptDir "sync-punch.js"
$configEnvPath = Join-Path $ScriptDir "config.env"
$logFile = Join-Path $ScriptDir "timewatch-live.log"

# Parse config.env cleanly so this bridge works from any folder and locks onto a single tenant's credentials
$envConfig = @{}
if (Test-Path $configEnvPath) {
    Get-Content $configEnvPath | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
            $idx = $line.IndexOf("=")
            $k = $line.Substring(0, $idx).Trim()
            $v = $line.Substring($idx + 1).Trim().Trim('"').Trim("'")
            if ($k) { $envConfig[$k] = $v }
        }
    }
}

$configuredSerial = if ($envConfig.ContainsKey("DEVICE_SERIAL")) { $envConfig["DEVICE_SERIAL"] } else { "" }
$configuredCloudUrl = if ($envConfig.ContainsKey("CLOUD_API_URL")) { $envConfig["CLOUD_API_URL"] } else { "https://niyamo.auravics.com/api/biometric/sync" }
$listenPort = 5005
if ($envConfig.ContainsKey("LISTENER_PORT") -and [int]::TryParse($envConfig["LISTENER_PORT"], [ref]$null)) {
    $listenPort = [int]$envConfig["LISTENER_PORT"]
}

function Rotate-LogIfLarge {
    try {
        if ((Test-Path $logFile) -and ((Get-Item $logFile).Length -gt 5MB)) {
            $backup = "$logFile.prev"
            if (Test-Path $backup) { Remove-Item $backup -Force -ErrorAction SilentlyContinue }
            Move-Item $logFile $backup -Force -ErrorAction SilentlyContinue
        }
    } catch {}
}

function Log-Message([string]$msg) {
    Rotate-LogIfLarge
    $ts = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    $line = "[$ts] $msg"
    Write-Host $line
    Add-Content -Path $logFile -Value $line -ErrorAction SilentlyContinue
}

"=== NIYAMO TIMEWATCH OCX BRIDGE STARTED AT $((Get-Date).ToString('yyyy-MM-dd HH:mm:ss')) ===" | Out-File -FilePath $logFile -Encoding utf8

# Resolve node executable cleanly even under SYSTEM scheduled task context
$nodeExe = "node"
foreach ($candidate in @(
    "node",
    "C:\Program Files\nodejs\node.exe",
    "C:\Program Files (x86)\nodejs\node.exe"
)) {
    $cmd = Get-Command $candidate -ErrorAction SilentlyContinue
    if ($cmd) {
        $nodeExe = $cmd.Source
        break
    }
}

function Invoke-SyncPunchArgs([string[]]$argList) {
    try {
        $output = & $nodeExe $syncPunchScript @argList 2>&1
        foreach ($line in $output) {
            if ($line) { Log-Message "$line" }
        }
    } catch {
        Log-Message "Error invoking sync-punch.js: $($_.Exception.Message)"
    }
}

$iasDir = "C:\iAS"
$dllPath = Join-Path $iasDir "AxInterop.RealSvrOcxTcpLib.dll"
if (-not (Test-Path $dllPath)) {
    Log-Message "[ERROR] TimeWatch OCX DLL not found at $dllPath. Use timewatch-agent.js fallback or install TimeWatch iAS."
    exit 1
}

$form = New-Object System.Windows.Forms.Form
$form.WindowState = [System.Windows.Forms.FormWindowState]::Minimized
$form.ShowInTaskbar = $false

Set-Location $iasDir
$null = [Reflection.Assembly]::LoadFrom($dllPath)
$axCtrl = New-Object AxRealSvrOcxTcpLib.AxRealSvrOcxTcp
$form.Controls.Add($axCtrl)
$form.Show()

$global:LastPunches = @{}

function Handle-LogData($sender, $devIp, $devPort, $sn, $uId, $pDate, $ioMode, $vMode, $sourceEvent) {
    try {
        # Always send ACK immediately so hardware terminal clears its real-time push buffer
        try {
            $sender.SendRtLogResponseV1($devIp, $devPort, $sn)
        } catch {}

        $effectiveSn = if ($sn -and "$sn".Trim()) { "$sn".Trim() } else { $configuredSerial }
        Log-Message "[$sourceEvent] Incoming Punch: UserID=$uId, Time=$pDate, SN=$effectiveSn, IP=$devIp"

        # Debounce duplicate OCX callbacks within 10 seconds for the same user scan
        $now = [DateTime]::UtcNow
        if ($global:LastPunches.ContainsKey("$uId")) {
            $diff = ($now - $global:LastPunches["$uId"]).TotalSeconds
            if ($diff -lt 10) {
                Log-Message "[DEBOUNCE] Duplicate $sourceEvent ignored for User $uId ($([Math]::Round($diff, 1))s)"
                return
            }
        }
        $global:LastPunches["$uId"] = $now

        # Correct hardware clock skew if terminal time differs by >12 hours from server PC clock
        $realNow = Get-Date
        try {
            $parsedDate = [DateTime]::Parse($pDate)
            if ([Math]::Abs(($realNow - $parsedDate).TotalHours) -gt 12) {
                $pDate = $realNow.ToString("yyyy-MM-ddTHH:mm:ss+05:30")
                Log-Message "[CLOCK] Terminal clock drift corrected to PC time: $pDate"
            }
        } catch {}

        if (-not $effectiveSn) {
            Log-Message "[ERROR] Device serial is empty and DEVICE_SERIAL is missing from config.env. Skipping."
            return
        }

        Invoke-SyncPunchArgs @("--userId", "$uId", "--timestamp", "$pDate", "--punchType", "$ioMode", "--deviceSerial", "$effectiveSn")
    } catch {
        Log-Message "Error in Handle-LogData: $($_.Exception.Message)"
    }
}

# 1. OnReceiveGLogData
$handlerData = [AxRealSvrOcxTcpLib._DRealSvrOcxTcpEvents_OnReceiveGLogDataEventHandler]{
    param($sender, $e)
    $pDate = $e.anLogDate.ToString("yyyy-MM-ddTHH:mm:ss+05:30")
    Handle-LogData $sender $e.astrDeviceIP $e.anDevicePort $e.astrSerialNo $e.anSEnrollNumber $pDate $e.anInOutMode $e.anVerifyMode "OnReceiveGLogData"
}
$axCtrl.add_OnReceiveGLogData($handlerData)

# 2. OnReceiveGLogDataExtend (Face / Multifactor Terminal Event)
$handlerExtend = [AxRealSvrOcxTcpLib._DRealSvrOcxTcpEvents_OnReceiveGLogDataExtendEventHandler]{
    param($sender, $e)
    $pDate = $e.anLogDate.ToString("yyyy-MM-ddTHH:mm:ss+05:30")
    Handle-LogData $sender $e.astrDeviceIP $e.anDevicePort $e.astrSerialNo $e.anSEnrollNumber $pDate $e.anInOutMode $e.anVerifyMode "OnReceiveGLogDataExtend"
}
$axCtrl.add_OnReceiveGLogDataExtend($handlerExtend)

# 3. OnReceiveGLogText
$handlerText = [AxRealSvrOcxTcpLib._DRealSvrOcxTcpEvents_OnReceiveGLogTextEventHandler]{
    param($sender, $e)
    try {
        $logText = $e.astrLogText
        Log-Message "[OnReceiveGLogText] IP=$($e.astrClientIP), Text=$logText"
        if ($logText) {
            $parts = $logText -split "`t"
            if ($parts.Count -ge 2) {
                $uId = $parts[0].Trim()
                if ($uId -and $configuredSerial) {
                    $now = [DateTime]::UtcNow
                    if ($global:LastPunches.ContainsKey("$uId")) {
                        if (($now - $global:LastPunches["$uId"]).TotalSeconds -lt 15) { return }
                    }
                    $global:LastPunches["$uId"] = $now
                    $dateStr = $parts[1].Trim()
                    $ioMode = if ($parts.Count -gt 3) { [int]$parts[3] } else { 0 }
                    Invoke-SyncPunchArgs @("--userId", "$uId", "--timestamp", "$dateStr", "--punchType", "$ioMode", "--deviceSerial", "$configuredSerial")
                }
            }
        }
    } catch {
        Log-Message "Error in OnReceiveGLogText: $($_.Exception.Message)"
    }
}
$axCtrl.add_OnReceiveGLogText($handlerText)

# 4. OnReceiveGLogTextAndImage
$handlerTextImage = [AxRealSvrOcxTcpLib._DRealSvrOcxTcpEvents_OnReceiveGLogTextAndImageEventHandler]{
    param($sender, $e)
    try {
        $logText = $e.astrLogText
        if ($logText) {
            $parts = $logText -split "`t"
            if ($parts.Count -ge 2) {
                $uId = $parts[0].Trim()
                if ($uId -and $configuredSerial) {
                    $now = [DateTime]::UtcNow
                    if ($global:LastPunches.ContainsKey("$uId")) {
                        if (($now - $global:LastPunches["$uId"]).TotalSeconds -lt 15) { return }
                    }
                    $global:LastPunches["$uId"] = $now
                    Invoke-SyncPunchArgs @("--userId", "$uId", "--timestamp", "$($parts[1].Trim())", "--punchType", "0", "--deviceSerial", "$configuredSerial")
                }
            }
        }
    } catch {}
}
$axCtrl.add_OnReceiveGLogTextAndImage($handlerTextImage)

$ret = $axCtrl.OpenNetwork($listenPort)
Log-Message "AxRealSvrOcxTcp OpenNetwork($listenPort) result: $ret"

Log-Message "=========================================================="
Log-Message "  NIYAMO TIMEWATCH OCX BRIDGE ACTIVE (ZERO CLOUD VM)"
Log-Message "  Listening Port: TCP $listenPort"
Log-Message "  Cloud Endpoint: $configuredCloudUrl"
Log-Message "  Bound Serial  : $(if ($configuredSerial) { $configuredSerial } else { 'UNSET - CHECK config.env' })"
Log-Message "=========================================================="

# Send immediate startup heartbeat + flush any queued punches
if ($configuredSerial) {
    Invoke-SyncPunchArgs @("--heartbeat", "--flush", "--deviceSerial", "$configuredSerial")
}

# Periodic 5-minute heartbeat + queue drain on the WinForms UI loop
$heartbeatTimer = New-Object System.Windows.Forms.Timer
$heartbeatTimer.Interval = 300000
$heartbeatTimer.Add_Tick({
    if ($configuredSerial) {
        Invoke-SyncPunchArgs @("--heartbeat", "--flush", "--deviceSerial", "$configuredSerial")
    }
})
$heartbeatTimer.Start()

[System.Windows.Forms.Application]::Run($form)
