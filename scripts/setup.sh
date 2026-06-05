#!/usr/bin/env bash
# 설치: 백엔드 venv + 의존성, 프론트 의존성 (git-bash / Unix)
set -e
root="$(cd "$(dirname "$0")/.." && pwd)"

echo "== 백엔드 venv + 의존성 =="
cd "$root/backend"
python -m venv .venv
PY=".venv/Scripts/python.exe"; [ -f "$PY" ] || PY=".venv/bin/python"
"$PY" -m pip install --upgrade pip
"$PY" -m pip install -r requirements.txt
"$PY" -m pip install -r ../engine/requirements-dev.txt

echo "== 프론트 의존성 =="
cd "$root/frontend"
npm install

echo "setup 완료. 다음: scripts/test.sh"
