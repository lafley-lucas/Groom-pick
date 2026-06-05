# 그룸픽 Phase 1 구현 플랜 — 안전한 마이그레이션 + 인프라 seam

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (inline, 순차·상태공유). Steps use `- [ ]` 체크박스.

**Goal:** 검증된 newlook 코드(엔진+백엔드+프론트)를 손상 없이 `Groom-pick/` 독립 모노레포로 복사 이주하고, 테스트 전부 green + Supabase/Gemini 연결을 확인한다.

**Architecture:** 원본은 **복사만**(무수정 폴백 보존). 내부 모듈명(`newlook_engine`, `app`)은 유지해 import 그래프를 보존 → 코드 로직 0 수정. 인프라는 `DATABASE_URL`/`VISION_CLIENT` env seam으로만 갈아끼움.

**Tech Stack:** Python 3.11+ / FastAPI / SQLAlchemy 2 / Alembic / pytest · React 18 / TypeScript / Vite / Vitest · 엔진(google-genai, Gemini) · Supabase Postgres(런타임) / SQLite(테스트).

**실행 셸:** PowerShell (Windows). 경로는 절대경로. robocopy 종료코드는 `<8`이 성공.

> **사용자 게이트:** Task 9·10은 비밀(Supabase 연결문자열·Gemini 키)이 `backend/.env`에 있어야 실행. 그 외(Task 0~8, 11~12)는 자율 실행.
> **소스 경로** `S = c:\Users\power\Projects\newlook` · **목적지** `D = c:\Users\power\Projects\Groom-pick`

---

## File Structure (생성/이동 맵)

| 경로 | 책임 | 처리 |
|---|---|---|
| `D\docs\*` | 핸드오프·스펙·플랜 | 루트 4문서 이동 + 스펙/플랜 |
| `D\engine\` | 분석 엔진(블랙박스, 수정금지) | `S\newlook-engine` 깨끗한 복사 |
| `D\backend\` | FastAPI 권위(엔진호출·분기·영속·가드) | `S\newlook-service\backend` 복사 + 엔진경로·드라이버 수정 |
| `D\frontend\` | React 화면 | `S\newlook-service\frontend` 복사 + name 변경 |
| `D\infra\` | docker-compose(로컬PG)·supabase 안내 | 신규 |
| `D\scripts\` | setup/dev/test 워크플로우 | 신규(.ps1 + .sh) |
| `D\.gitignore .git README.md .mcp.json` | 프로젝트 루트 | 신규 |

---

## Task 0: 프로젝트 골격 + 문서 이동 + git init

**Files:** Create `D\.gitignore`, `D\README.md`; Move `D\*.md|*.html|*.xlsx` → `D\docs\`

- [ ] **Step 1: 디렉터리 골격 생성**
```powershell
cd 'c:\Users\power\Projects\Groom-pick'
'docs','engine','backend','frontend','infra','scripts' | % { New-Item -ItemType Directory -Force $_ | Out-Null }
```

- [ ] **Step 2: 루트 문서 4종을 docs로 이동**
```powershell
'ENGINE_INTEGRATION_BUILD.md','groompick_handoff_v2.md','groompick_style.html','newlook_product_scoring.xlsx' |
  % { if (Test-Path $_) { Move-Item $_ "docs\$_" -Force } }
Get-ChildItem docs
```
Expected: docs/ 안에 4문서 + superpowers/ 폴더.

- [ ] **Step 3: .gitignore 생성**
```powershell
@'
# Python
__pycache__/
*.pyc
.venv/
*.egg-info/
.pytest_cache/
# Secrets / local config (NEVER COMMIT)
.env
*.env.local
# Databases (process-and-discard; no image data anyway)
*.db
*.sqlite
*.sqlite3
# Node / frontend
node_modules/
dist/
*.tsbuildinfo
# Logs
*.log
# Editor / OS
.DS_Store
.idea/
.vscode/
'@ | Set-Content -Encoding utf8 .gitignore
```

- [ ] **Step 4: README.md 최소본 생성** (Task 12에서 보강)
```powershell
@'
# groom·pick (그룸픽)

눈썹+피부 2트랙 셀피 그루밍 코치. newlook 엔진/파이프라인을 재사용한 독립 모노레포.

## 구조
- `engine/`  분석 엔진(블랙박스, 수정 금지)
- `backend/` FastAPI(엔진호출·분기·영속·가드)
- `frontend/` React + Vite
- `docs/` 핸드오프·스펙·플랜  · `infra/` 로컬 PG/Supabase  · `scripts/` 개발 워크플로우

## 빠른 시작
자세한 실행/검증은 docs/superpowers/plans/ 의 Phase 플랜 참고. setup → test → dev 순.
'@ | Set-Content -Encoding utf8 README.md
```

- [ ] **Step 5: git init + 최초 커밋(문서/스펙/플랜)**
```powershell
git init -b main | Out-Null
git add .gitignore README.md docs
git commit -m @'
chore: groom-pick monorepo 초기화 (Phase 1 스펙·플랜·핸드오프 문서)

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>
'@
git log --oneline -1
```
Expected: 커밋 1개 생성.

---

## Task 1: 엔진 깨끗한 복사 (수정 금지)

**Files:** Create `D\engine\` ← `S\newlook-engine` (cruft 제외)

- [ ] **Step 1: robocopy 복사 (군더더기 제외)**
```powershell
$S='c:\Users\power\Projects\newlook\newlook-engine'; $D='c:\Users\power\Projects\Groom-pick\engine'
robocopy $S $D /E /XD .venv .git .pytest_cache __pycache__ scan_inputs scan_outputs logs node_modules /XF *.db *.pyc .env
"robocopy exit=$LASTEXITCODE (성공: <8)"
```
Expected: exit < 8.

- [ ] **Step 2: 복사 무결성 확인**
```powershell
cd 'c:\Users\power\Projects\Groom-pick'
Test-Path engine\pyproject.toml; Test-Path engine\src\newlook_engine; Test-Path engine\tests; Test-Path engine\.env  # 마지막은 False여야 함(비밀 미복사)
```
Expected: pyproject/src/tests = True, `.env` = False.

---

## Task 2: 백엔드 복사 + 엔진경로/드라이버 수정

**Files:** Create `D\backend\` ← `S\...\backend`; Modify `D\backend\requirements.txt`; Create `D\backend\.env`

- [ ] **Step 1: robocopy 복사 (.venv/.env/*.db/logs 제외)**
```powershell
$S='c:\Users\power\Projects\newlook\newlook-service\backend'; $D='c:\Users\power\Projects\Groom-pick\backend'
robocopy $S $D /E /XD .venv .git .pytest_cache __pycache__ /XF *.db *.pyc *.log .env
"robocopy exit=$LASTEXITCODE"
```
Expected: exit < 8.

- [ ] **Step 2: 엔진 editable 경로를 새 구조로 수정** (`../../newlook-engine` → `../engine`)

`D\backend\requirements.txt`의 첫 의존성 줄을 교체. (Edit 도구로 정확 치환)
- old: `-e ../../newlook-engine`
- new: `-e ../engine`

- [ ] **Step 3: Postgres 드라이버 추가** (Supabase 연결용 — 현재 누락)

`requirements.txt`의 `python-dotenv>=1.0` 다음 줄에 추가:
```
# Postgres driver for Supabase (DATABASE_URL=postgresql://...). SQLite needs no driver.
psycopg2-binary>=2.9
```

- [ ] **Step 4: backend/.env 생성 (안전한 개발 기본값, 비밀은 빈칸)**
```powershell
cd 'c:\Users\power\Projects\Groom-pick'
@'
# === groom-pick backend (.env — gitignored, 비밀은 여기에만) ===
# 비전: 지금은 mock(키 불필요). Gemini 쓸 때 VISION_CLIENT=gemini + 아래 키 채우기.
VISION_CLIENT=mock
VISION_MODEL=gemini-2.5-flash-lite
GEMINI_API_KEY=

# DB: 로컬은 SQLite. Supabase 쓸 때 아래를 postgresql://... 로 교체(채팅 금지, 여기만).
DATABASE_URL=sqlite:///./data/newlook.db
# 예) DATABASE_URL=postgresql://postgres:[PW]@db.aqgktgjeathqqejyloqb.supabase.co:5432/postgres

FRONTEND_ORIGIN=http://localhost:5173
ENVIRONMENT=dev
GUARDS_ENABLED=true
RATELIMIT_PER_SESSION_PER_DAY=5
RATELIMIT_PER_IP_PER_DAY=20
RATELIMIT_WRITES_PER_IP_PER_DAY=60
RATELIMIT_IP_SALT=dev-only-change-me
TRUST_FORWARDED_FOR=false
CAPTCHA_PROVIDER=noop
COST_PER_SCAN_USD_ESTIMATE=0.005
COST_ALARM_DAILY_USD=5.0
COST_CAP_HARD_MULTIPLIER=2.0
SHARE_SIGNING_SECRET=dev-share-secret-change-me

# === Phase 2(카카오/Supabase Auth)용 자리 — 지금은 비움 ===
# SUPABASE_URL=
# SUPABASE_ANON_KEY=
# SUPABASE_SERVICE_ROLE_KEY=
'@ | Set-Content -Encoding utf8 backend\.env
Test-Path backend\.env
```
Expected: True. (이 파일은 .gitignore로 커밋 제외.)

- [ ] **Step 5: data 디렉터리 보장(테스트 SQLite 파일 위치)**
```powershell
New-Item -ItemType Directory -Force backend\data | Out-Null; Test-Path backend\data
```

---

## Task 3: 프론트엔드 복사 + 리네임

**Files:** Create `D\frontend\` ← `S\...\frontend`; Modify `D\frontend\package.json`; Create `D\frontend\.env.example`

- [ ] **Step 1: robocopy 복사 (node_modules/dist/logs/.env 제외)**
```powershell
$S='c:\Users\power\Projects\newlook\newlook-service\frontend'; $D='c:\Users\power\Projects\Groom-pick\frontend'
robocopy $S $D /E /XD node_modules dist .git /XF *.log .env *.tsbuildinfo
"robocopy exit=$LASTEXITCODE"
```
Expected: exit < 8.

- [ ] **Step 2: package.json name 변경** (Edit 도구)
- old: `"name": "newlook-frontend",`
- new: `"name": "groom-pick-frontend",`

- [ ] **Step 3: frontend/.env.example (Phase 2 Supabase 자리)**
```powershell
cd 'c:\Users\power\Projects\Groom-pick'
@'
# 프론트는 공개돼도 되는 anon 키만(서버 키 절대 금지). Phase 2(로그인)에서 사용.
# VITE_SUPABASE_URL=
# VITE_SUPABASE_ANON_KEY=
'@ | Set-Content -Encoding utf8 frontend\.env.example
```

---

## Task 4: 백엔드 venv + 설치 + 테스트 (G1) — [HEAVY, 순차]

**Files:** Create `D\backend\.venv\`

- [ ] **Step 1: python 확인**
```powershell
python --version
```
Expected: Python 3.11+ (아니면 중단, 사용자에게 보고).

- [ ] **Step 2: venv 생성 + 의존성 설치 (엔진 editable 포함)**
```powershell
cd 'c:\Users\power\Projects\Groom-pick\backend'
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```
Expected: 설치 성공, `newlook-engine` editable 설치 로그 보임. 실패 시 동일 에러 2회면 중단·보고.

- [ ] **Step 3: import 스모크 (엔진 seam 확인)**
```powershell
.\.venv\Scripts\python.exe -c "from newlook_engine import analyze_selfie, ScanResult; import app.main; print('import OK')"
```
Expected: `import OK`.

- [ ] **Step 4: 백엔드 테스트 전체 실행 (G1)**
```powershell
.\.venv\Scripts\python.exe -m pytest -q
```
Expected: 기존과 동일하게 **전부 통과**(170+). 실패 항목 있으면 멈추고 원인 보고.

- [ ] **Step 5: 커밋**
```powershell
cd 'c:\Users\power\Projects\Groom-pick'
git add backend engine
git commit -m @'
feat: 엔진+백엔드 안전 이주 (코드 무수정, 엔진경로/psycopg2만 조정), 백엔드 테스트 green

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>
'@
```

---

## Task 5: 엔진 자체 테스트 (G3)

- [ ] **Step 1: 엔진 테스트 실행 (백엔드 venv 재사용, live 제외)**
```powershell
cd 'c:\Users\power\Projects\Groom-pick\engine'
& 'c:\Users\power\Projects\Groom-pick\backend\.venv\Scripts\python.exe' -m pytest -q -m "not live"
```
Expected: 엔진 테스트 통과(복사 무결성 증명). live 마커는 자동 skip.

---

## Task 6: 프론트 설치 + 테스트 + 빌드 (G2, G5) — [HEAVY, 순차]

- [ ] **Step 1: node/npm 확인**
```powershell
node --version; npm --version
```
Expected: node 18+/20+. 없으면 중단·보고.

- [ ] **Step 2: 의존성 설치**
```powershell
cd 'c:\Users\power\Projects\Groom-pick\frontend'
npm install
```
Expected: 성공(취약점 경고는 무방).

- [ ] **Step 3: 프론트 테스트 (G2)**
```powershell
npm test
```
Expected: Vitest 전부 통과(62+).

- [ ] **Step 4: 타입체크+빌드 (G5 프록시)**
```powershell
npm run build
```
Expected: `tsc -b && vite build` 성공, `dist/` 생성.

- [ ] **Step 5: 커밋**
```powershell
cd 'c:\Users\power\Projects\Groom-pick'
git add frontend
git commit -m @'
feat: 프론트엔드 안전 이주 (name 리브랜딩), 테스트 green + 빌드 통과

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>
'@
```

---

## Task 7: 백엔드 부팅 스모크 (G4)

- [ ] **Step 1: uvicorn 기동(백그라운드) → health 확인 → 종료**
```powershell
cd 'c:\Users\power\Projects\Groom-pick\backend'
$p = Start-Process -PassThru -WindowStyle Hidden .\.venv\Scripts\python.exe '-m','uvicorn','app.main:app','--port','8000'
Start-Sleep -Seconds 5
try { (Invoke-WebRequest http://127.0.0.1:8000/api/health -UseBasicParsing).StatusCode } finally { Stop-Process -Id $p.Id -Force }
```
Expected: `200`. (기동 실패 로그 나오면 멈추고 보고.)

---

## Task 8: 인프라 seam + 워크플로우 파일

**Files:** Create `D\infra\docker-compose.yml`, `D\infra\supabase.md`, `D\backend\.env.example`, `D\scripts\*`, `D\.mcp.json`, (선택)`D\backend\app\auth\__init__.py`

- [ ] **Step 1: backend/.env.example (커밋용 템플릿, 비밀값 없음)**
```powershell
cd 'c:\Users\power\Projects\Groom-pick'
Copy-Item 'c:\Users\power\Projects\newlook\newlook-service\backend\.env.example' backend\.env.example -Force
Add-Content backend\.env.example "`n# Supabase (Phase 2 Auth). service_role는 백엔드 전용, 프론트 금지.`n# SUPABASE_URL=`n# SUPABASE_ANON_KEY=`n# SUPABASE_SERVICE_ROLE_KEY="
```

- [ ] **Step 2: infra/docker-compose.yml (로컬 Postgres, 선택적 파리티)**
```powershell
@'
# 로컬 Postgres (Supabase 방언 파리티 검증용 — 선택). 기동: docker compose -f infra/docker-compose.yml up -d
services:
  db:
    image: postgres:16
    environment:
      POSTGRES_PASSWORD: devpass
      POSTGRES_DB: groompick
    ports: ["5432:5432"]
    volumes: [groompick_pg:/var/lib/postgresql/data]
volumes:
  groompick_pg:
'@ | Set-Content -Encoding utf8 infra\docker-compose.yml
```

- [ ] **Step 3: infra/supabase.md (연결·키 안내, 비밀은 .env로)**
```powershell
@'
# Supabase 연결 안내 (project_ref: aqgktgjeathqqejyloqb)

## 1) MCP (Claude가 프로젝트 관리용)
- 설정: 프로젝트 .mcp.json에 supabase 서버 등록(완료).
- 인증: **일반 터미널**에서 `claude /mcp` → supabase → Authenticate (1회). IDE 확장에선 불가.

## 2) 앱 런타임 연결(backend/.env, 채팅에 붙여넣지 말 것)
- Dashboard → Settings → Database → Connection string(URI) 복사 → `DATABASE_URL=postgresql://...`
- Dashboard → Settings → API → `anon`/`service_role` 키 (Phase 2 Auth용).
- **service_role는 backend/.env에만. 프론트(VITE_) 금지.**

## 3) 마이그레이션 적용
backend에서: `.\.venv\Scripts\python.exe -m alembic upgrade head`  (DATABASE_URL이 Supabase일 때 적용됨)
'@ | Set-Content -Encoding utf8 infra\supabase.md
```

- [ ] **Step 4: .mcp.json (Supabase MCP, 프로젝트 스코프)**
```powershell
@'
{
  "mcpServers": {
    "supabase": {
      "type": "http",
      "url": "https://mcp.supabase.com/mcp?project_ref=aqgktgjeathqqejyloqb"
    }
  }
}
'@ | Set-Content -Encoding utf8 .mcp.json
```

- [ ] **Step 5: scripts (setup/dev/test, ps1 + sh)** — 내용은 실행 시 생성(아래 검증만 정의)
  - `scripts\setup.ps1`: backend venv+install, frontend npm install.
  - `scripts\test.ps1`: backend pytest + engine pytest(-m "not live") + frontend npm test.
  - `scripts\dev.ps1`: backend uvicorn + frontend vite dev 동시 기동.
  - 동등한 `.sh` 3종(git-bash용).

- [ ] **Step 6: (선택) 인증 seam 자리 — 비침습**

`D\backend\app\auth\__init__.py` 생성: 기존 device_id 의존성을 안정적 이름으로 **재노출만**(엔드포인트 무수정). Phase 2에서 Supabase JWT 검증으로 본체 교체.
```python
"""Auth seam (Phase 1: device_id 그대로). Phase 2에서 Supabase/Kakao JWT로 본체 교체.
엔드포인트는 이 이름에만 의존 → 교체 시 핸들러 무수정."""
from app.main import _require_device_id as get_current_principal  # noqa: F401
```
> 주의: 순환 import 위험 있으면 이 Step은 건너뛰고 Phase 2에서 도입(스펙 §6 허용). 도입 후 `pytest`로 회귀 확인.

- [ ] **Step 7: 커밋**
```powershell
cd 'c:\Users\power\Projects\Groom-pick'
git add infra scripts .mcp.json backend\.env.example backend\app\auth -f
git commit -m @'
chore: 인프라 seam(docker-compose/supabase 안내/.mcp.json) + 개발 스크립트 + env 템플릿

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>
'@
```

---

## Task 9: Supabase 마이그레이션 (G6) — [USER-GATED]

> 사용자: `backend/.env`의 `DATABASE_URL`을 Supabase 연결문자열로 교체(비밀번호 포함). 채팅 금지.

- [ ] **Step 1: 연결 확인**
```powershell
cd 'c:\Users\power\Projects\Groom-pick\backend'
.\.venv\Scripts\python.exe -c "from app.config import get_settings; u=get_settings().database_url; print('postgres' if u.startswith('postgres') else 'NOT postgres:'+u[:12])"
```
Expected: `postgres`.

- [ ] **Step 2: 마이그레이션 적용**
```powershell
.\.venv\Scripts\python.exe -m alembic upgrade head
```
Expected: `0001`~`0006` 적용 완료, 에러 없음. (SQLite↔PG 방언 에러 나면 해당 컬럼만 수정 후 재시도, 2회 반복 실패 시 중단·보고.)

- [ ] **Step 3: 테이블 생성 확인** (Supabase MCP 또는 psql)
Expected: users/scans/products/... 테이블 존재.

---

## Task 10: Gemini 실연결 스캔 (G7) — [USER-GATED]

> 사용자: `backend/.env`에서 `VISION_CLIENT=gemini` + `GEMINI_API_KEY=<키>` 설정.

- [ ] **Step 1: 라이브 비전 스모크 (작은 이미지 1장)**
```powershell
cd 'c:\Users\power\Projects\Groom-pick\engine'
& 'c:\Users\power\Projects\Groom-pick\backend\.venv\Scripts\python.exe' -m pytest -q -m live
```
Expected: 엔진 live 테스트 통과(또는 엔진 scripts의 단일 스캔 스크립트로 1회 정상 응답). 키 없으면 자동 skip.

- [ ] **Step 2: 기동 시 무료티어 WARNING 1회 확인** (핸드오프 §1.2)
Expected: 로그에 무료티어 데이터-사용 WARNING 1회(차단 아님).

---

## Task 11: 보안 점검 (G8)

- [ ] **Step 1: 하드코딩 비밀 스캔**
```powershell
cd 'c:\Users\power\Projects\Groom-pick'
# .env 제외하고 키 패턴 검색(있으면 위험)
Get-ChildItem -Recurse -File backend\app,frontend\src,engine\src |
  Select-String -Pattern 'AIza[0-9A-Za-z_\-]{20,}|service_role|sk-[A-Za-z0-9]{20,}|eyJ[A-Za-z0-9_\-]{20,}\.' |
  Select-Object -First 20
```
Expected: **결과 0건**(코드에 평문 키 없음).

- [ ] **Step 2: .env 가 git에 안 들어갔는지**
```powershell
git ls-files | Select-String -Pattern '\.env$'
```
Expected: **결과 0건**(.env.example만 추적, .env는 제외).

- [ ] **Step 3: 프론트 번들에 서버 비밀 없는지** (빌드 산출물 검사)
```powershell
if (Test-Path frontend\dist) {
  Get-ChildItem -Recurse frontend\dist -Include *.js |
    Select-String -Pattern 'service_role|GEMINI_API_KEY|sk-' | Select-Object -First 10
}
```
Expected: **결과 0건**.

- [ ] **Step 4: 가드 기본 ON 확인**
```powershell
cd 'c:\Users\power\Projects\Groom-pick\backend'
.\.venv\Scripts\python.exe -c "from app.config import Settings; print('guards_enabled default =', Settings().guards_enabled)"
```
Expected: `True`.

---

## Task 12: README 보강 + 최종 커밋

- [ ] **Step 1: README에 setup/test/dev 사용법 추가** (scripts 기준)
- [ ] **Step 2: 최종 커밋 + 상태 확인**
```powershell
cd 'c:\Users\power\Projects\Groom-pick'
git add -A
git commit -m @'
docs: README 워크플로우 보강, Phase 1 마이그레이션 완료

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>
'@
git log --oneline
```

---

## 검증 게이트 요약 (스펙 §1.1 매핑)
- G1 Task4·S4 / G2 Task6·S3 / G3 Task5 / G4 Task7 / G5 Task6·S4 / G6 Task9 / G7 Task10 / G8 Task11.
- **G6·G7은 사용자 비밀 입력 후** 실행. 나머지는 자율.

## 중단 규칙 (사용자 지시)
- 동일 에러 **2회 반복** → 멈추고 mj님께 원인+선택지 보고.
- 카카오 등 외부 키 필요 시점 → 요청.
