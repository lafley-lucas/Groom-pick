# groom·pick (그룸픽) — 서비스 개발 종합 / 배포 논의용 브리프

> 작성일 2026-06-10. 목적: **Claude chat과 배포 방안을 논의**하기 위해 현재까지의 서비스 구현·특징·운영 요건을 한 문서에 정리.
> 브랜치 기준: `feat/product-alternatives` (PR #1, 미머지). 코어 기능은 대부분 `main`에 머지됨.

---

## 0. 한 줄 요약

**셀카 한 장으로 눈썹·피부를 분석해, '관리 필요/관리 됨' 밴드 + 단계별 추천 화장품 + 따라하기 가이드 + 게이미피케이션(퀘스트/XP/도감)을 주는 남성 그루밍 코치 웹앱.** 검증된 `newlook` 엔진을 블랙박스로 재사용한 독립 모노레포. React+Vite 프론트 / FastAPI 백엔드 / Supabase Postgres + Auth(카카오 로그인).

---

## 1. 무엇을 만들었나 (제품 관점)

### 핵심 루프
1. **입구(인테이크)** — "손 잡고 갈래 / 골라 볼래" → 축(눈썹·피부) 선택 → 입구(바로 셀카 / 방법 보기 / 제품 보기).
2. **셀카 촬영** — MediaPipe FaceLandmarker로 얼굴/조명 가이드, 캡처 이미지는 **서버에 절대 저장 안 함**(엔진 호출 후 즉시 폐기).
3. **분석** — 엔진 `analyze_selfie()`가 눈썹/피부 점수+관찰을 반환 → 서버가 5분기(아래) 결정.
4. **결과 화면** — 축별 밴드 라벨('관리 필요/관리 됨')·관찰·**단계별 추천 제품(대표 1개 + "다른 추천템 보기" 펼침)**·따라하기 가이드. 절대 점수는 헤드라인 비노출.
5. **로그인 게이트** — 스캔 직후·결과 직전 카카오 로그인 권유(스킵 가능, OAuth 왕복 복원).
6. **구매→재방문 픽업 루프** — 제품 링크아웃 → 다음 방문 시 홈 상단에 "주문했어? / 제품 왔어?" 픽업 카드 → 확인 시 XP.
7. **게이미피케이션** — 첫 스캔 시 축별 퀘스트 1개 생성, 완료 시 XP·레벨·도감 카드, 출석 체크인, 전/후 사진(기기 로컬 IndexedDB만).

### 5분기 (서버 권위, `scan_branch.decide_branch`)
- **S-First** (첫 스캔, 얼굴 보임) · **S-Rescan-Valid** (동일 조명 재촬영 → 전/후 밴드 비교) · **S-Rescan-Hold** (조명 비교 불가 → 비교 보류) · **S-LowConf** (저신뢰) · **S-Reject** (얼굴 안 보임, 점수 없음).

### 2트랙(축)
- **눈썹** (eyebrow) — 검증된 축, 추천: 정리기/전동 트리머(T1~T3 tier).
- **피부** (skin) — B-full 5단계 루틴(클렌징·토너·보습·선크림·스팟), 아침/저녁 칩, **트러블은 유저 자가보고**(none/mild/severe — 진단 아님).
- **털정리(shave)** — 미검증 축. 눈썹·피부 완료 후 홈에 "출시 알림 받기"로만 노출(next_locked).

---

## 2. 아키텍처 / 리포 구조

모노레포: `c:\Users\power\Projects\Groom-pick` (독립 git, `main`).

| 폴더 | 책임 | 핵심 |
|---|---|---|
| `engine/` | 분석 엔진 (**블랙박스, 수정 금지**) | `newlook_engine.analyze_selfie()`, vendored 클린 카피 |
| `backend/` | FastAPI 권위 서버 (package `app`) | 엔진 호출·5분기·영속·가드·인증·카탈로그 |
| `frontend/` | React 18 + Vite + TS | 18개 화면, react-router, MediaPipe, supabase-js |
| `docs/` | 핸드오프·엔진 계약·스펙·플랜·제품 엑셀 | `groompick_handoff_v2.1.md`가 권위 |
| `infra/` | 로컬 Postgres compose · Supabase 안내 | `supabase.md` |
| `scripts/` | setup / test / dev (.ps1 + .sh) | 윈도우·git-bash 양쪽 |

**기술 스택**
- 백엔드: FastAPI ≥0.110, SQLAlchemy 2.0, Alembic, Pydantic v2, uvicorn. Postgres 드라이버 `psycopg2-binary`. 엔진은 `-e ../engine` 로컬 설치, 비전 SDK `google-genai`.
- 프론트: React 18.3, react-router-dom 6, Vite 5, `@mediapipe/tasks-vision`, `@supabase/supabase-js`. 빌드 `tsc -b && vite build`.
- DB: 기본 SQLite(로컬), 운영은 **Supabase Postgres**(project_ref `aqgktgjeathqqejyloqb`, alembic head **0012**).
- 비전: 기본 `mock`(키 없이 동작), 운영은 `gemini`(GEMINI_API_KEY) 또는 `anthropic`.

---

## 3. API 표면 (FastAPI, 전부 `/api/*`)

| 메서드·경로 | 역할 | 가드 |
|---|---|---|
| `GET /api/health` | 라이브니스 | — |
| `POST /api/session` | 입구 모드/경로 선택(익명 upsert) | write rate-limit |
| `POST /api/intake` | 인테이크 생성(축-먼저 퍼널 / 레거시 Q1·2·3) | write rate-limit |
| `POST /api/intake/{id}/convert` | 문진→셀카 전환 표시 | write rate-limit |
| `GET·POST /api/skin-routine` | 보유 피부 단계 조회/저장(루틴 머지) | write rate-limit(POST) |
| `POST /api/scan` | **실 스캔: 엔진→5분기→영속** | **captcha + 비전 rate-limit + 비용캡** |
| `POST /api/product-action` | 구매 루프 이벤트(link/구매/배송/스킵), XP | write rate-limit |
| `GET /api/home-pickup` | 재방문 픽업 카드 1개 | — |
| `POST /api/auth/link` | 카카오(Supabase) 토큰 검증→계정 연결 | write rate-limit |
| `GET /api/quest/current` | 현재 열린 퀘스트 + 가이드 + 추천 | — |
| `POST /api/quest/...` | 퀘스트 완료/진행 | rate-limit |
| `POST /api/checkin` | 일일 루틴 출석 | write rate-limit |
| `GET /api/progress` | XP/레벨/밴드(**유일하게 점수 노출 허용 면**) | — |
| `POST /api/share` · `GET /api/share/{token}` | 전/후 개선 공유 카드(HMAC 서명) | write rate-limit |
| `POST /api/feedback` · `POST /api/nps` | 체감 피드백·재미 NPS | write rate-limit |

- 세션 신원 = **익명 `X-Device-Id` 헤더**(v0 auth 게이트 없음). 카카오 로그인은 이 익명 진행을 계정에 귀속.
- CORS는 `FRONTEND_ORIGIN` 한 곳만 허용.

---

## 4. 데이터 모델 (Alembic 0001→0012)

`users`(device_id, auth_user_id, entry_mode/path, skin_routine_owned, level/total_xp), `intakes`, `scans`(파생값만 — **이미지·신뢰도·원시 시그널 미저장**, trouble_self_report), `products`/`recommendations`(카탈로그: axis·category·tier·price_krw·vendor·source_url·edu_note), `quests`, `guides`/`guide_steps`, `user_product_actions`(append-only 구매 이벤트, UNIQUE 멱등), `analytics_events`, `share_cards`, `axis_notify_requests`, 리워드/도감 카드, 가드/감사 테이블.

- 운영 Supabase에 **base seed**(`app.seed`: sectors/axes/guides) + **카탈로그**(`app.seed_catalog`: 엑셀→products, T1~T3 38개) 둘 다 적재됨.
- 카탈로그 출처는 `docs/newlook_product_scoring.xlsx` (가격·링크 수정 후 `python -m app.seed_catalog` 재실행).

---

## 5. 핵심 제약(엔진 계약 — 배포·법무에 중요)

`docs/ENGINE_INTEGRATION_BUILD.md` 권위. 위반 시 제품 정체성·법적 리스크.
- **#8 진단 금지** — "진단" 단어 X, 외모/골격 평가 X, 트러블은 유저 자가보고로 우회.
- **#9 / A5 이미지 비저장** — 셀카는 엔진 호출 직후 폐기. 로그·에러·DB 어디에도 안 남음. 전/후 사진은 **유저 기기 IndexedDB에만**.
- **M5 절대점수 비노출** — 결과/퀘스트 화면은 밴드 라벨만. 숫자는 `/progress`에서만.
- **#5 광고/유료노출 컬럼 없음** — 추천 정렬은 tier→점수→이름뿐.
- **신호등 색 금지 · 서버 권위 분기**.

## 6. 보안 / 운영 가드 (B3, 기본 ON)

- **Rate limit**: 세션 5/일, IP 20/일(스캔), 쓰기 60/일. IP는 **솔트 해시 후** 저장(PIPA, 평문 IP 미저장).
- **Cost guard**: 스캔당 추정비용으로 일일 알람($5)·하드캡($10) — 과금 아닌 차단용.
- **Captcha**: **Cloudflare Turnstile 연결 완료**(2026-06-10). `CAPTCHA_PROVIDER=turnstile` + `TURNSTILE_SECRET_KEY`(백엔드) + `VITE_TURNSTILE_SITE_KEY`(프론트) 채우면 실제 봇 방어 작동. 시크릿은 siteverify로만 쓰고 폐기·미저장(fail-closed: Cloudflare 장애 시 스캔 차단). 개발 기본은 `noop`(키 없이 통과).
- **Share HMAC**: 토큰 위조 방지 서명.
- **Startup guard-config 감사(fail-closed)**: `ENVIRONMENT=production`이면 IP 솔트·captcha·share secret이 dev 기본값이면 **부팅 거부**. → 배포 전 반드시 교체.

## 7. 인증 (카카오 로그인 — 작동 검증됨)

- Supabase Auth OAuth(카카오) → 프론트 `signInWithOAuth` → access_token → 백엔드 `POST /api/auth/link`가 `GET /auth/v1/user`로 검증만 하고 **토큰 폐기**, `users.auth_user_id` 도장.
- Kakao 앱은 **개인 비즈 개발자 전환**(무료)으로 email 동의항목 활성(KOE205 해결 완료).
- 키 위치: `backend/.env`(anon+service_role) / `frontend/.env.local`(anon만). **service_role은 프론트 절대 금지**, 둘 다 gitignore.
- 미설정(키 없음) 시 `/api/auth/link` → 503(로그인 비활성), 즉 키 없이도 앱은 익명으로 동작.

---

## 8. 로컬 실행 / 빌드

```powershell
scripts\setup.ps1   # 백엔드 venv + 프론트 deps
scripts\test.ps1    # 백엔드+엔진+프론트 테스트
scripts\dev.ps1     # 백엔드 :8000 + 프론트 :5173 (/api 프록시)
```
- 백엔드: `.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload`
- 프론트: `npm run dev` (:5173, `/api`→127.0.0.1:8000 프록시) / 프로덕션 빌드 `npm run build` → 정적 `dist/`.
- 테스트(직전 기준): 백엔드 ~255 / 프론트 ~226 통과.
- 첫사용 상태 테스트: 시크릿창 또는 `localStorage.clear()` + IndexedDB `groompick-photos` 삭제.

---

## 9. 배포 시 결정/준비 항목 (논의 포인트)

### 런타임 형태
- **프론트**: Vite 정적 빌드(`dist/`) → 정적 호스팅(Vercel/Netlify/Cloudflare Pages/S3+CDN).
- **백엔드**: FastAPI(uvicorn/gunicorn) → 컨테이너 또는 PaaS(Fly.io/Render/Railway/Cloud Run). `-e ../engine` 로컬 설치 의존 → **엔진을 백엔드 이미지에 함께 패키징** 필요.
- **DB/Auth**: Supabase(이미 운영 중, Postgres + 카카오 Auth).

### 반드시 교체할 prod 시크릿(미교체 시 부팅 거부)
- `RATELIMIT_IP_SALT`(고유값) · `SHARE_SIGNING_SECRET` · `ENVIRONMENT=production`.
- `CAPTCHA_PROVIDER=turnstile` + `TURNSTILE_SECRET_KEY`(백엔드) + `VITE_TURNSTILE_SITE_KEY`(프론트). **mj 액션: Cloudflare 대시보드 → Turnstile에서 위젯 1개 생성 → Site Key(프론트)/Secret Key(백엔드) 발급.** 무료. (provider=turnstile인데 secret 비면 prod 부팅 거부.)

### 채울 env
- `DATABASE_URL=postgresql://...@...supabase.co:5432/...?sslmode=require`
- `VISION_CLIENT=gemini` + `GEMINI_API_KEY` (또는 anthropic) — **비전 비용/쿼터 검토 필요**.
- `SUPABASE_URL` / `SUPABASE_ANON_KEY`(+프론트 `VITE_*`) / `SUPABASE_SERVICE_ROLE_KEY`(백엔드만).
- `FRONTEND_ORIGIN`=배포된 프론트 도메인(CORS).

### Supabase 대시보드 작업
- Auth → **Redirect URLs**에 배포 도메인의 로그인 복귀 경로 추가(현재 `http://localhost:5173/result`만). 안 하면 OAuth 복귀 실패.
- 카카오 개발자 콘솔 Redirect URI도 운영 도메인 반영.

### 마이그레이션
- 배포 시 `alembic upgrade head`(현재 head 0012 적용됨). 신규 환경은 base seed + 카탈로그 seed 둘 다 필요.

---

## 10. 알려진 갭 / 미완 / 주의

- ~~PR #1 (`feat/product-alternatives`) 미머지~~ → **2026-06-10 `main`에 머지 완료**(머지 커밋 `fc9ad4b`).
- ~~Captcha 미연결~~ → **2026-06-10 Cloudflare Turnstile 연결 완료**. 남은 건 mj의 Cloudflare 키 발급뿐(§9 참고).
- **실제 구매 URL 부분 미입력** — 엑셀 '링크' 칸 비면 네이버 검색 폴백.
- **device↔account 병합 미구현** — 로그인 전후 익명 진행 머지 로직 옵션.
- **로컬 SQLite(`backend/data/newlook.db`)는 stale·미사용** — 운영은 Supabase Postgres. 혼동 주의.
- **HTTPS/도메인/모니터링/로깅 집계** 미구성.
- 비전 호출은 비용·레이턴시·쿼터(무료 티어 한계) 영향 — 트래픽 추정 필요.

---

## 11. 참고 문서
- `docs/groompick_handoff_v2.1.md` — 권위 핸드오프(분기·화면·제약 전체).
- `docs/ENGINE_INTEGRATION_BUILD.md` — 엔진 계약(제약 #1~#9).
- `docs/superpowers/STATUS-2026-06-06.md` — 빌드 상태.
- `infra/supabase.md` — Supabase 연결·마이그레이션 절차.
- `docs/그룸픽 기획안 v1_*.pdf` — 원 기획안.
