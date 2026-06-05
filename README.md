# groom·pick (그룸픽)

눈썹 + 피부 2트랙 셀피 그루밍 코치. 검증된 `newlook` 엔진/스캔 파이프라인을 재사용해 독립 모노레포로 재구성했다.

## 구조

| 폴더 | 책임 |
|---|---|
| `engine/` | 분석 엔진 (블랙박스, **수정 금지**) — `analyze_selfie()` |
| `backend/` | FastAPI 권위 — 엔진 호출·5분기·영속·가드 |
| `frontend/` | React + Vite 화면 |
| `docs/` | 핸드오프·엔진 계약·스펙·플랜 |
| `infra/` | 로컬 Postgres(docker-compose) · Supabase 연결 안내 |
| `scripts/` | 개발 워크플로우 (setup / test / dev) |

## 빠른 시작 (Windows / PowerShell)

```powershell
# 1) 설치 (백엔드 venv + 프론트 의존성)
scripts\setup.ps1

# 2) 테스트 (백엔드 + 엔진 + 프론트)
scripts\test.ps1

# 3) 개발 서버 (백엔드 :8000 + 프론트 :5173)
scripts\dev.ps1
```

git-bash를 쓰면 `scripts/*.sh` 동등본을 사용.

## 환경 변수

- 비밀은 `backend/.env`에만 (git 추적 제외). 템플릿은 `backend/.env.example`.
- 기본은 `VISION_CLIENT=mock` + SQLite → 키 없이 동작.
- Gemini 분석: `VISION_CLIENT=gemini` + `GEMINI_API_KEY`.
- Supabase 연결: `DATABASE_URL=postgresql://...` (자세히는 `infra/supabase.md`).

## 단계별 빌드

`docs/superpowers/plans/`의 Phase 플랜을 순서대로. 각 Phase 끝에 화면 검증(CP) 게이트.
