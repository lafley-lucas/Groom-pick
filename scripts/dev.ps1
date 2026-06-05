# 개발 서버: 백엔드 :8000 (reload) + 프론트 :5173 — 각각 새 창에서 기동
$root = Split-Path -Parent $PSScriptRoot

Start-Process powershell -ArgumentList '-NoExit','-Command',
  "Set-Location '$root\backend'; .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000"

Start-Process powershell -ArgumentList '-NoExit','-Command',
  "Set-Location '$root\frontend'; npm run dev"

Write-Host '백엔드 :8000 + 프론트 :5173 를 새 창에서 기동했습니다.' -ForegroundColor Green
Write-Host '브라우저: http://localhost:5173' -ForegroundColor Green
