# Supabase 연결 안내 (project_ref: `aqgktgjeathqqejyloqb`)

> **비밀은 절대 채팅/커밋에 넣지 말 것.** 모든 키·비밀번호는 `backend/.env`(git 추적 제외)에만.

## 1) MCP — Claude가 프로젝트를 관리하기 위한 연결

프로젝트 루트 `.mcp.json`에 supabase 서버가 등록돼 있다. **인증은 mj님이 직접** (IDE 확장에선 OAuth 불가):

```
# 일반 터미널(파워셸/명령프롬프트)에서, 프로젝트 폴더 안에서:
claude /mcp
# → supabase 선택 → Authenticate → 브라우저 로그인 (1회)
```

인증 후 Claude가 Supabase에 테이블 조회/생성 등을 할 수 있게 된다.

## 2) 앱 런타임 연결 (backend/.env)

Supabase 대시보드에서 값을 복사해 `backend/.env`에 입력:

| 항목 | 위치 | .env 키 |
|---|---|---|
| DB 연결 문자열(URI) | Settings → Database → Connection string → **URI** | `DATABASE_URL=postgresql://...` |
| anon 키(공개용) | Settings → API → Project API keys → `anon` | (Phase 2) `SUPABASE_ANON_KEY` |
| service_role 키(서버 전용) | Settings → API → `service_role` | (Phase 2) `SUPABASE_SERVICE_ROLE_KEY` |
| 프로젝트 URL | Settings → API → Project URL | (Phase 2) `SUPABASE_URL` |

- **키 분리 원칙**: 프론트(`VITE_*`)에는 **anon 키만**. `service_role`은 **backend/.env 전용**, 프론트 번들 절대 금지.
- 연결 문자열 끝에 `?sslmode=require`가 필요할 수 있음(Supabase는 SSL 강제).

## 3) 마이그레이션 적용 (G6)

`backend/.env`의 `DATABASE_URL`이 Supabase일 때:

```powershell
cd backend
.\.venv\Scripts\python.exe -m alembic upgrade head
```

→ `0001`~`0006` 스키마가 Supabase Postgres에 생성된다. 적용 후 대시보드 Table editor에서 `users`/`scans`/`products`... 확인.

## 4) Phase 2 예정 (카카오 로그인)

- Supabase Auth에 카카오 OAuth 공급자 설정(키 발급 후).
- 백엔드 `app/auth/` seam을 Supabase JWT 검증으로 교체 — 엔드포인트는 무수정.
- 그때 `SUPABASE_URL`/`SUPABASE_ANON_KEY`(프론트) + `SUPABASE_SERVICE_ROLE_KEY`(백엔드) 채움.
