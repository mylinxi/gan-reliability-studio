param(
  [string]$BackupPath = ""
)

$ErrorActionPreference = "Stop"

$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $BackupPath) {
  $BackupPath = Join-Path $env:TEMP "codex-system-codepage-backup.json"
}

$registryPath = "HKLM:\SYSTEM\CurrentControlSet\Control\Nls\CodePage"
$current = Get-ItemProperty -Path $registryPath

$backup = [ordered]@{
  ACP = [string]$current.ACP
  OEMCP = [string]$current.OEMCP
  MACCP = [string]$current.MACCP
  savedAt = (Get-Date).ToString("s")
}

$backup | ConvertTo-Json | Set-Content -LiteralPath $BackupPath -Encoding UTF8

Set-ItemProperty -Path $registryPath -Name ACP -Value "65001"
Set-ItemProperty -Path $registryPath -Name OEMCP -Value "65001"
Set-ItemProperty -Path $registryPath -Name MACCP -Value "65001"

Write-Host "Saved backup to $BackupPath"
Write-Host "Set ACP/OEMCP/MACCP to 65001. A full restart is required."
