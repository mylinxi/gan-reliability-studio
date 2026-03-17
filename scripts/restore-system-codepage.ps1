param(
  [string]$BackupPath = ""
)

$ErrorActionPreference = "Stop"

$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $BackupPath) {
  $BackupPath = Join-Path $env:TEMP "codex-system-codepage-backup.json"
}

if (-not (Test-Path -LiteralPath $BackupPath)) {
  throw "Backup file not found: $BackupPath"
}

$registryPath = "HKLM:\SYSTEM\CurrentControlSet\Control\Nls\CodePage"
$backup = Get-Content -LiteralPath $BackupPath -Raw | ConvertFrom-Json

Set-ItemProperty -Path $registryPath -Name ACP -Value ([string]$backup.ACP)
Set-ItemProperty -Path $registryPath -Name OEMCP -Value ([string]$backup.OEMCP)
Set-ItemProperty -Path $registryPath -Name MACCP -Value ([string]$backup.MACCP)

Write-Host "Restored ACP/OEMCP/MACCP from $BackupPath. A full restart is required."
