# 테스트: 백엔드(pytest) + 엔진(pytest, live 제외) + 프론트(vitest)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$py = "$root\backend\.venv\Scripts\python.exe"

Write-Host '== 백엔드 테스트 ==' -ForegroundColor Cyan
Push-Location "$root\backend"; & $py -m pytest -q; Pop-Location

Write-Host '== 엔진 테스트 (live 제외) ==' -ForegroundColor Cyan
$env:VISION_CLIENT = 'mock'
Push-Location "$root\engine"; & $py -m pytest -q -m "not live"; Pop-Location

Write-Host '== 프론트 테스트 ==' -ForegroundColor Cyan
Push-Location "$root\frontend"; npm test; Pop-Location

Write-Host '모든 테스트 완료.' -ForegroundColor Green
