# 그룸픽 Phase 1 설계 — 안전한 재탄생(마이그레이션) + 인프라 seam

> 작성 2026-06-05 · 대상 빌드: groom-pick(그룸픽) · 본 문서는 Phase 1만 다루며, 전체 로드맵은 §8.
> 정본 충돌 시 우선순위: `ENGINE_INTEGRATION_BUILD.md`(엔진 계약) > `groompick_handoff_v2.md`(제품 핸드오프) > 본 스펙.

---

## 1. 목표 (이 단계가 끝나면)

기존에 **이미 작동하는** newlook 코드(엔진 + 백엔드 스캔 파이프라인 + 프론트, 170+62 테스트 통과)를
**손상 없이** 새 프로젝트 `Groom-pick/`로 옮겨, **제대로 된 워크플로우를 갖춘 독립 모노레포**로 재탄생시킨다.
동시에 나중에 Supabase·카카오로 **env 한 줄로 갈아끼울 수 있는 인프라 추상화(seam)** 를 깐다.

**한 문장:** "검증된 코드를 복사로 안전하게 이주 → 새 집에서 테스트 전부 green → Supabase 연결·Gemini 실연결 확인."

### 1.1 성공 기준 (검증 게이트 — 전부 통과해야 Phase 1 완료)

| # | 검증 | 통과 기준 |
|---|---|---|
| G1 | 백엔드 테스트 | 새 위치 `Groom-pick/backend`에서 `pytest` → **기존과 동일하게 전부 통과** (170+) |
| G2 | 프론트 테스트 | `Groom-pick/frontend`에서 `npm test` → **전부 통과** (62+) |
| G3 | 엔진 독립 테스트 | `Groom-pick/engine`에서 엔진 자체 테스트 통과(복사 무결성 증명) |
| G4 | 백엔드 부팅 | `uvicorn` 기동 → `/api/health` 200 |
| G5 | 프론트 부팅 | `npm run dev` → 기존 화면 정상 렌더(라우트 동작) |
| G6 | Supabase 마이그레이션 | Alembic 마이그레이션이 **Supabase Postgres에서 에러 없이 적용** |
| G7 | Gemini 실연결 | `VISION_CLIENT=gemini`로 셀피 스캔 1회 정상 응답(라이브) |
| G8 | 보안 점검 | 신규/이주 코드에 비밀키 하드코딩 0, `.env` git 추적 제외 확인, 가드 기본 ON 유지 |

---

## 2. 범위

### 2.1 포함 (In scope)
- 새 모노레포 디렉터리 구조 생성 + 기존 코드 **복사**(원본 무수정).
- 엔진 깨끗한 복사(소스/테스트/config만, `.venv`·스캔데이터 제외) + editable 설치.
- 백엔드·프론트 복사 + **최소 리브랜딩**(프로젝트 표면만, 내부 import 그래프는 보존).
- 인프라 seam: DB 연결(SQLite 테스트 / Supabase 런타임), 비전 클라이언트(Gemini), 인증 추상화(개발용 device_id 유지 + Supabase/카카오 자리).
- 개발 워크플로우: `README.md`, `scripts/`(setup·dev·test), `.gitignore`, `.env.example`, `infra/`(docker-compose 로컬 Postgres·선택), 새 git 저장소.
- 검증 게이트 §1.1 전부 실행.

### 2.2 제외 (Out of scope — 다음 Phase)
- 3탭 셸·디자인 적용(Phase 2), 인테이크 퍼널 개편(Phase 2).
- 피부 B-full 5단계·루틴 머지(Phase 3).
- 구매→픽업 루프·게이미피케이션 화면 노출·카탈로그 투입(Phase 4).
- 카카오 실제 로그인 동작(키 발급 후), 신규 테이블(`user_product_actions` 등) 생성(쓰는 Phase에서).

> 원칙: Phase 1은 **"옮기고 안전을 증명"** 까지만. 기능 추가는 다음 Phase. 한 번에 하나씩.

---

## 3. 안전한 마이그레이션 방식 (가장 중요)

### 3.1 복사 전략 — 원본 보존
- **복사(copy)만 한다. 이동·삭제 금지.** `c:/Projects/newlook/`은 그대로 둔다 → 문제 시 즉시 폴백.
- 복사에서 **제외**할 것(군더더기·재생성 가능): `.venv/`, `.git/`, `.pytest_cache/`, `__pycache__/`, `node_modules/`, `dist/`, `*.db`, `*.sqlite*`, `.env`(비밀), 엔진의 `scan_inputs/`·`scan_outputs/`·`logs/`.
- 비밀 파일(`.env`)은 복사하지 않고, **`.env.example` 기반으로 새로 생성**(값은 mj님이 채움).

### 3.2 리네임 최소화 — 검증된 import 그래프 보존(무오류 핵심)
"안전(무오류)"을 위해 **내부 모듈 이름은 바꾸지 않는다.** 리브랜딩은 프로젝트 표면에서만.

| 대상 | 처리 | 이유 |
|---|---|---|
| 엔진 파이썬 패키지 `newlook_engine` | **유지** | 백엔드가 `from newlook_engine import ...` 사용. 바꾸면 import 전부 깨짐 → 위험. 핸드오프 "엔진 무수정" 원칙과도 일치 |
| 백엔드 앱 패키지 `app` | **유지** | 내부 `from app.x import y` 다수. 일반명이라 바꿀 이유 없음 |
| 최상위 폴더/저장소 이름 | `Groom-pick` | 프로젝트 정체성 |
| 프론트 `package.json` name | `newlook-frontend` → `groom-pick-frontend` | 메타데이터만, 안전 |
| README·문서·UI 로고/카피 | `그룸픽 / groom·pick` | 사용자 표면. 코드 로직 무관 |

> 결론: **코드 로직은 0 수정**으로 옮긴다. 바뀌는 건 폴더 위치·메타데이터·문서뿐. 그래야 "테스트 전부 green"이 그대로 성립.

### 3.3 복사 후 개발환경 재구성
- 백엔드: 새 `.venv` 생성 → `pip install -r requirements.txt`(엔진은 `-e ../engine` editable 경로로 재지정) → `pytest`로 G1 확인.
- 프론트: `npm install` → `npm test`로 G2 확인.
- 엔진: 자체 `.venv` 또는 백엔드 venv 공유 → 엔진 테스트로 G3 확인.

---

## 4. 목표 디렉터리 구조

```
Groom-pick/
├─ README.md                  # 프로젝트 개요 + 실행법(제대로 된 워크플로우)
├─ .gitignore                 # .env, .venv, node_modules, *.db, dist 등 제외
├─ .mcp.json                  # Supabase MCP(프로젝트 스코프) — 인증은 사용자
├─ docs/
│  ├─ ENGINE_INTEGRATION_BUILD.md   # (이동) 엔진 계약
│  ├─ groompick_handoff_v2.md       # (이동) 제품 핸드오프
│  ├─ groompick_style.html          # (이동) 디자인 레퍼런스
│  ├─ newlook_product_scoring.xlsx  # (이동) 카탈로그 원천(Phase 4)
│  └─ superpowers/specs/            # 단계별 설계 스펙(본 문서 포함)
├─ engine/                    # newlook-engine 깨끗한 복사 (수정 금지)
│  ├─ src/newlook_engine/ ...       # 패키지명 유지
│  ├─ tests/                        # 엔진 자체 테스트(G3)
│  ├─ config/  static/  pyproject.toml  requirements*.txt  .env.example
├─ backend/                   # newlook-service/backend 복사
│  ├─ app/                          # 패키지명 유지(app.*)
│  │  ├─ main.py config.py db.py engine_gateway.py seed.py
│  │  ├─ models/  services/  guards/
│  │  └─ (신규) auth/                # 인증 추상화 seam (§6.2)
│  ├─ migrations/  tests/  data/
│  ├─ requirements.txt  pyproject.toml  .env.example
├─ frontend/                  # newlook-service/frontend 복사
│  ├─ src/  public/  package.json(name 변경)  vite.config.ts  .env.example
├─ infra/
│  ├─ docker-compose.yml            # 로컬 Postgres(선택, Supabase 파리티 검증용)
│  └─ supabase.md                   # 연결·키 발급 안내(비밀은 .env로)
└─ scripts/
   ├─ setup.(sh|ps1)                # venv+install, npm install
   ├─ dev.(sh|ps1)                  # 백엔드+프론트 동시 기동
   └─ test.(sh|ps1)                 # 백엔드+프론트+엔진 테스트 일괄
```

---

## 5. 인프라 seam — "지금 동작 / 나중에 키만"

### 5.1 DB seam (Supabase Postgres 목표)
- 연결은 **`DATABASE_URL` env 한 곳**으로만 결정(기존 `config.py` 그대로 활용).
- **테스트**: `DATABASE_URL=sqlite:///./data/test.db`(conftest가 강제) → 네트워크 0, 즉시 green 유지.
- **런타임/개발**: `DATABASE_URL=postgresql://...supabase...`(mj님이 `.env`에 입력).
- **인프라-first 증명(G6)**: Alembic 마이그레이션을 Supabase Postgres에 1회 적용해 스키마 호환 확인.
- (선택) `infra/docker-compose.yml` 로컬 Postgres로 오프라인 파리티 테스트 가능.
- **키 분리 원칙(핸드오프 §1.1):** 프론트는 Supabase **anon key**로 인증만, 백엔드는 **service_role key**로 DB 접근. service_role은 **백엔드 `.env`에만**, 프론트 절대 노출 금지.

### 5.2 비전 seam (Gemini 무료 티어 — 지금 동작)
- `VISION_CLIENT=gemini`, `VISION_MODEL=gemini-2.5-flash-lite`, `GEMINI_API_KEY=<mj님 키>` → backend `.env`.
- 무료 티어 데이터 사용 경고는 **기동 시 WARNING 로그 1회**(차단 안 함, 핸드오프 §1.2). 유료 전환은 `VISION_MODEL` 한 줄 교체.
- 테스트는 `VISION_CLIENT=mock` 강제(conftest) → 키·네트워크 불필요.

### 5.3 인증 seam (카카오는 키 발급 후)
- 현재 앱은 **익명 `device_id`(X-Device-Id 헤더) 스코프** — 이걸 **개발용 인증**으로 유지.
- 신규 `backend/app/auth/` 모듈에 `get_current_principal()` 의존성 하나를 둔다:
  - 개발 모드: device_id 기반(기존 동작 그대로).
  - 프로덕션 모드(나중): Supabase Auth JWT 검증(카카오 포함) → 동일 인터페이스 반환.
- 엔드포인트들은 이 **하나의 의존성**에만 의존 → 나중에 카카오 붙여도 핸들러 무수정.
- Phase 1에선 인터페이스만 만들고 기본 구현=device_id. 실제 카카오 로그인 화면/검증은 Phase 2(키 준비 후).

---

## 6. 보안 요구사항 ("외부 해킹 못하도록")

기존 코드의 강한 보안 자세를 **그대로 계승** + 새 코드도 동일 원칙. Phase 1에서 지킬 것:

- **비밀 0 하드코딩**: 모든 키·시크릿은 `.env`(git 추적 제외). 코드/문서/로그/커밋에 평문 키 금지.
- **`.gitignore` 검증**: `.env`, `*.db`, `.venv`, `node_modules`가 확실히 제외되는지 G8에서 확인.
- **키 분리**: anon(프론트) vs service_role(백엔드 전용). 프론트 번들에 service_role/Gemini 키가 절대 들어가지 않음(빌드 산출물 grep으로 확인).
- **가드 기본 ON**(`GUARDS_ENABLED=true`): 레이트리밋·캡차 슬롯·비용캡·prod fail-closed 감사 유지. (캡차 실공급자는 미배선 상태 그대로 — prod 기동 거부로 강제됨.)
- **이미지 process-and-discard**: 이주 과정에서 이미지 비저장 불변식(persist image_ref=NULL, 로그 마스킹) 손상 없음 확인.
- **PIPA**: IP salted-hash, 로그 메타데이터만 — 기존 그대로 유지.
- **CORS**: `FRONTEND_ORIGIN`만 허용(기존). Supabase URL 추가 시 명시적 허용만.
- Phase 1은 새 공격면을 거의 추가하지 않음(엔드포인트 신설 0). 주 위험은 "복사 중 보안 설정 누락" → G8 체크리스트로 방지.

---

## 7. 위험 & 완화

| 위험 | 영향 | 완화 |
|---|---|---|
| 복사 중 경로/설정 누락으로 테스트 깨짐 | 높음 | 단계별 복사 직후 G1~G3 즉시 실행, 깨지면 그 단계에서 멈춤 |
| 엔진 editable 경로 오설정 | 중 | `requirements.txt`의 엔진 경로를 `../engine`로 정확히 지정, import 스모크 테스트 |
| SQLite↔Postgres 방언 차이(JSON/Boolean/타입) | 중 | 테스트는 SQLite 유지, Supabase엔 마이그레이션만 적용해 조기 발견(G6); 문제 시 해당 컬럼만 수정 |
| Supabase 비밀 노출 | 높음 | 채팅 금지, `.env`만, `.gitignore` 검증, 프론트 번들 grep |
| Windows/PowerShell 스크립트 차이 | 낮음 | `scripts/`에 `.ps1`·`.sh` 둘 다 제공 |
| 반복 에러 | — | **동일 에러 2회 반복 시 중단하고 mj님께 질문**(사용자 지시) |

---

## 8. 전체 로드맵 (Phase 1 이후 — 참고용, 각 Phase는 별도 스펙)

| Phase | 내용 | 산출 CP |
|---|---|---|
| **1 (본 문서)** | 안전한 마이그레이션 + 인프라 seam + 검증 게이트 | — (G1~G8) |
| 2 | 인테이크 퍼널(축-우선: 눈썹/피부 → 방법/제품/셀피, 항상 셀피 funnel) + 3탭 셸(홈/기록/프로필) + 디자인 적용 + (키 준비 시) 카카오 로그인 | CP-1,2,3,4 |
| 3 | 피부 B-full 5단계 결과 + `SKIN_STEP_MAPPING` 호출부(본체는 mj) + 루틴 머지 토글 + 눈썹 가이드 | CP-5,6,7,8 |
| 4 | 구매→재방문 픽업 루프(`user_product_actions`, `/api/product-action`, `/api/home-pickup`) + 게이미피케이션 화면 노출 + 카탈로그 엑셀 투입 + 비포/애프터 + 레드팀·관측성 | CP-9,10,11,12 |

> 각 Phase는 끝에 **mj님 화면 검증(CP)** 으로 게이트. 죽은 게이트면 멈추고 점검.

---

## 9. 미해결/사용자 액션 필요

- **Supabase MCP 인증**: mj님이 일반 터미널에서 `claude /mcp` → supabase 선택 → 인증(1회).
- **Supabase 비밀**: DB 연결 문자열(비밀번호 포함) + anon/service_role 키 → 제가 만든 `backend/.env`에 mj님이 직접 입력(채팅 금지).
- **Gemini 키**: `GEMINI_API_KEY` → `backend/.env`.
- **카카오**: 키 미발급 → Phase 2로 보류. Phase 1은 device_id 개발 인증으로 동작.
```
