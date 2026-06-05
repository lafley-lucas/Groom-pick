#!/usr/bin/env bash
# 테스트: 백엔드 + 엔진(live 제외) + 프론트 (git-bash / Unix)
set -e
root="$(cd "$(dirname "$0")/.." && pwd)"
PY="$root/backend/.venv/Scripts/python.exe"; [ -f "$PY" ] || PY="$root/backend/.venv/bin/python"

echo "== 백엔드 테스트 =="
cd "$root/backend"; "$PY" -m pytest -q

echo "== 엔진 테스트 (live 제외) =="
cd "$root/engine"; VISION_CLIENT=mock "$PY" -m pytest -q -m "not live"

echo "== 프론트 테스트 =="
cd "$root/frontend"; npm test

echo "모든 테스트 완료."
