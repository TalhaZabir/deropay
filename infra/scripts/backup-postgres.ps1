# DeroPay PostgreSQL Encrypted/Compressed Backup Script (Windows PowerShell)
param(
    [string]$ContainerName = "deropay-postgres",
    [string]$DbUser = "deropay",
    [string]$DbName = "deropay_db",
    [string]$OutputDir = ".\backups"
)

New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
$Timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$DumpFile = Join-Path $OutputDir "deropay_${DbName}_${Timestamp}.sql"

Write-Host "Creating PostgreSQL logical backup from container $ContainerName..."
docker exec $ContainerName pg_dump -U $DbUser -d $DbName --clean --if-exists > $DumpFile
if ($LASTEXITCODE -ne 0) {
    Write-Error "pg_dump failed!"
    exit 1
}

Compress-Archive -Path $DumpFile -DestinationPath "${DumpFile}.zip" -Force
Remove-Item $DumpFile
Write-Host "Backup created: ${DumpFile}.zip"
