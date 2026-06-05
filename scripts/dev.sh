#!/usr/bin/env bash
# 개발 서버: 백엔드 :8000 (reload) + 프론트 :5173 동시 기동 (git-bash / Unix)
root="$(cd "$(dirname "$0")/.." && pwd)"
PY="$root/backend/.venv/Scripts/python.exe"; [ -f "$PY" ] || PY="$root/backend/.venv/bin/python"

( cd "$root/backend" && "$PY" -m uvicorn app.main:app --reload --port 8000 ) &
BACK_PID=$!
( cd "$root/frontend" && npm run dev ) &
FRONT_PID=$!

echo "백엔드(pid $BACK_PID) :8000 + 프론트(pid $FRONT_PID) :5173 기동. 종료: Ctrl+C"
trap "kill $BACK_PID $FRONT_PID 2>/dev/null" INT TERM
wait
