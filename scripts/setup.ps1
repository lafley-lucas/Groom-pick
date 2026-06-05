# 설치: 백엔드 venv + 의존성(엔진 editable + dev), 프론트 의존성
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

Write-Host '== 백엔드 venv + 의존성 ==' -ForegroundColor Cyan
Push-Location "$root\backend"
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m pip install -r ..\engine\requirements-dev.txt
Pop-Location

Write-Host '== 프론트 의존성 ==' -ForegroundColor Cyan
Push-Location "$root\frontend"
npm install
Pop-Location

Write-Host 'setup 완료. 다음: scripts\test.ps1' -ForegroundColor Green
