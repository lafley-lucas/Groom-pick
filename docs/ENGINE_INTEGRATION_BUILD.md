# NewLook 서비스 — 사진 판독 엔진 연동 빌드 전체 정리

> **목적:** STAGE 2 서비스(`newlook-service/`)에서 **사진 판독 엔진(STAGE 1 `analyze_selfie`)**과 직접 맞닿은 빌드 내용을 한곳에 모은 참조 문서.
> **범위:** 엔진을 *호출·가공·표시·방어*하는 모든 코드 — 게이트웨이 seam, 스캔 파이프라인(`/api/scan`), 인프라 가드, 결과 분기/영속, 그리고 프론트의 촬영·이미지가드·얼굴검출·마커·로딩/에러 흐름.
> **엔진 자체는 별도 repo(`newlook-engine/`)** 이며 본 문서는 그 *블랙박스를 어떻게 쓰는가*만 다룬다. (엔진 내부 = `CLAUDE.md` §5~6)
> **기준 커밋:** newlook-service HEAD `8084ae7` / 작성 2026-06-05

---

## 0. 한눈에 보는 엔진 데이터 흐름

```
[프론트]                                         [백엔드]                              [엔진 repo]
촬영(F1) ─ 카메라/앨범
   │  base64
   ▼
imageGuard.ts (B4)  ── 미디어타입·단일·해상도하한·1024 다운스케일·JPEG 재인코딩
   │
   ▼ (카메라 경로) MediaPipe liveness 사전체크 0/2+ 얼굴 → 재촬영
   │
   ▼ POST /api/scan { image, media_type, intake_id? }
        │
        │  가드 순서(B3): verify_captcha → enforce_rate_limit → enforce_cost_cap(하드캡 선검사)
        ▼
   analyze_selfie(image_b64, media_type)  ──────────────────────────────►  엔진 호출(env 구동)
        │                                                                   AnalyzeOutcome 반환
        ▼  cost.record_scan() (성공 시에만 과금 카운트)                       (.result/.prompt_version/.model)
   prev_scan 조회 → is_first_scan 판정
        ▼
   persist_scan()  ── 파생데이터만 저장(이미지·confidence·signals NULL, #9/A5)
        ▼
   decide_branch()  ── §9.1 5분기 (서버 권위)
        ▼
   [first scan] generate_first_quest() + product_rank()   ┐
   [rescan-valid] build_before_after()                    ├ 단일 트랜잭션(C3)
   grant_collection_card() / log_event() / ProgressService ┘
        ▼ 응답: branch + band 라벨 + observations/quest (+before_after) + scan_id
[프론트] /result → §9.1 분기별 화면 렌더 (클라는 점수로 분기 재계산 안 함)
```

핵심 원칙 셋:
- **엔진 호출 seam은 단 하나** (`engine_gateway.py`).
- **분기 권위는 서버** (`scan_branch.decide_branch`) — 클라는 렌더만.
- **이미지는 process-and-discard** — 요청 본문에만 존재, 저장·로그 0 (#9/A5).

---

## 1. 엔진 게이트웨이 — 유일한 import seam

**파일:** [backend/app/engine_gateway.py](backend/app/engine_gateway.py)

서비스 전체에서 엔진을 import 하는 **단 하나의 모듈**. 나머지 코드는 이 작고 안정적인 표면에만 의존한다. 엔진이 나중에 에러 타입 재노출 위치를 바꿔도 이 파일만 수정하면 된다.

```python
from newlook_engine import ScanResult, analyze_selfie
from newlook_engine.engine import (
    AnalyzeOutcome, EngineError,
    ResponseParseError, SchemaValidationError, VisionCallError,
)
```

검증된 엔진 공개 계약:
- `analyze_selfie(image_b64, media_type, *, client=None, rubric=None)` — **async 코루틴**, `AnalyzeOutcome(.result, .prompt_version, .model)` 반환.
- **"얼굴 안 보임"은 정상 반환** (`outcome.result.is_face_visible == False`) — 예외 아님.
- 하드 실패만 예외: `VisionCallError` / `ResponseParseError` / `SchemaValidationError` (모두 `EngineError` 하위).
- 엔진 `__init__`은 `analyze_selfie`/`ScanResult`/`AxisResult`만 export. 에러 계약 + `AnalyzeOutcome`은 `newlook_engine.engine`에서 가져온다(엔진 자체 FastAPI 하니스와 동일 방식). 내부 헬퍼(`vision_client` 내부, `prompt_loader` 등)는 절대 건드리지 않음.

---

## 2. 스캔 엔드포인트 — `POST /api/scan`

**파일:** [backend/app/main.py](backend/app/main.py) (스캔 핸들러 ~566–697행)

STAGE 2 빌드 ④의 본체. 흐름: **미디어/크기 검증 → 엔진 호출 → 과금 기록 → first/prev 컨텍스트 판정 → 파생데이터 영속 → §9.1 분기 → (얼굴 있을 때만) 점수 미러링.**

### 2.1 요청 스키마 `ScanRequest`
```python
class ScanRequest(BaseModel):
    image: str          # base64 (data: 프리픽스 없음)
    media_type: str     # image/jpeg | image/png | image/webp
    intake_id: str|None # 선택 — 문진 경로 연결(게이트② / F4 라우팅)
```
- 이미지는 **이 요청 본문에만** 존재. 엔진에 그대로 전달되고 로그·에코·영속 절대 안 함 (#9/A5).

### 2.2 가드 순서 (B3, G5) — 비전 호출 *전*
```python
@app.post("/api/scan",
    dependencies=[Depends(verify_captcha), Depends(enforce_rate_limit)])
async def scan(req, device_id=Depends(_require_device_id),
               cost: CostTracker = Depends(enforce_cost_cap), session=...):
```
**캡차 → 레이트리밋**은 라우트 의존성으로 핸들러 본문 *이전*에 실행. **비용 하드캡 선검사**(`enforce_cost_cap`)는 파라미터 의존성으로 트래커를 반환 → 핸들러가 **성공한 비전 호출 후** `cost.record_scan()`을 호출(실패 호출은 과금 0).

### 2.3 입력 검증 (B4 서버측)
```python
_ALLOWED_MEDIA_TYPES = {"image/jpeg", "image/png", "image/webp"}
_MAX_IMAGE_BYTES = 10 * 1024 * 1024  # 10MB
```
- 미디어타입 미허용 → `400 unsupported_media_type`
- base64 길이 초과 → `413 image_too_large` (**적대적 페이로드를 디코딩하지 않고** base64 길이로 측정해 거부)

### 2.4 엔진 호출 + 컨텍스트
```python
outcome = await analyze_selfie(req.image, req.media_type)   # env 구동, dev/CI는 mock
if get_settings().guards_enabled:
    cost.record_scan()                                       # 성공 후에만 과금
result = outcome.result

prev_scan = session.scalar(select(Scan).where(Scan.user_id==user.id)
                           .order_by(Scan.created_at.desc()))
is_first_scan = prev_scan is None
```

### 2.5 영속 → 분기 → 후속 작업 (모두 단일 트랜잭션 C3)
1. `persist_scan(...)` — 파생데이터만, 커밋 안 함(§3).
2. `decide_branch(result, is_first_scan, prev_scan)` — §9.1 분기(§4).
3. **⑥ before/after**: `S-Rescan-Valid`일 때만 `build_before_after(prev_scan, scan_row)`.
4. **⑤ 첫 퀘스트**: 첫 face-visible 스캔에서 `generate_first_quest(...)` (intake 라우팅, 멱등, 2차 LLM 없음 B2).
5. **⑦ 콜렉션 카드**: face-visible 시 `grant_collection_card`(멱등, 결정론 D4).
6. **⑨ 로깅**: `log_event(event_type="scan_complete", meta={branch, is_face_visible})` — **점수·관찰텍스트·이미지 미포함**.
7. **점수 미러링**: face-visible일 때만 `ProgressService.record_scan(...)` (낙관적 잠금 충돌 → `409 progress_conflict`). face 없으면 최소 행만 커밋.

### 2.6 응답 직렬화 `_scan_response`
```python
payload = {
  "branch", "suppress_score",          # M5: 점수 헤드라인 금지 신호
  "prompt_version", "model",           # A3/A4 — 엔진이 준 메타
  "is_face_visible",
  "overall_score", "overall_band_label_key", "overall_note",
  "axes": [{axis, score, band_label_key, observations, quest}, ...],
  # before_after: S-Rescan-Valid에만 (밴드 전환·방향만, raw score 없음)
  "scan_id",                           # ⑧ 공유카드 앵커용 (불투명 id)
}
```
- 노출은 **groomed-state 밴드 라벨 + 엔진의 가산형 observations/quest 텍스트뿐** — 외모/매력/골격 평가어 없음(#1/#3), "진단" 표현 없음(#8).

---

## 3. 결과 영속 — `persist_scan`

**파일:** [backend/app/services/scan_persist.py](backend/app/services/scan_persist.py)

엔진의 **파생 출력만** Scan 행에 매핑. 이미지를 가진/엔진에 아직 없는 컬럼은 명시적으로 NULL:

| 컬럼 | 값 | 이유 |
|---|---|---|
| `image_ref` | **NULL** | 이미지 참조 미저장 (process-and-discard, #9/A5) |
| `*_confidence` | **NULL** | 엔진에 confidence 필드 없음 |
| `*_signals` | **NULL** | 구조화 signals는 v2.1 엔진 백로그 |

- 얼굴 보임: `eyebrow_score/obs/quest`, `skin_score/obs/quest` + `lighting_note`/`partial_occlusion`/`overall_note`/`prompt_version` 저장.
- 얼굴 안 보임(S-Reject): 점수 NULL의 **최소 행**을 남김(B4/⑨ 로깅용, `prompt_version` 유지).
- **커밋 안 함** — 호출자(`/api/scan`)가 트랜잭션 경계 소유(스캔+점수 미러가 절대 어긋나지 않게, C3). `session.flush()`로 PK만 부여.

---

## 4. 결과 분기 — `decide_branch` (§9.1, 서버 권위)

**파일:** [backend/app/services/scan_branch.py](backend/app/services/scan_branch.py)

엔진 `ScanResult`(+first/prev 컨텍스트)를 **정확히 하나의 결과 화면**으로 매핑. 우선순위 위→아래, **첫 매치에서 정지**. 프론트는 이 결정을 그대로 따르고 분기를 재계산하지 않는다.

| # | 조건 | branch | 화면/처리 |
|---|---|---|---|
| 1 | `is_face_visible == false` | `S-Reject` | 점수 없음, 재촬영 유도(#10) |
| 2 | `lighting_note` OR `partial_occlusion` 비어있지 않음 | `S-LowConf` | 자백 배지 |
| 3 | 첫 스캔 | `S-First` | "여기서 시작", 큰 점수 금지(M5) |
| 4 | 재촬영 & prev와 같은 조명(둘 다 clean) | `S-Rescan-Valid` | before/after 부착 |
| 5 | 재촬영 & 조명 다름 | `S-Rescan-Hold` | 비교 보류(가짜 개선 차단) |

설계 메모:
- **엔진에 confidence 필드 없음** → row 2의 "저신뢰"는 `has_candor_flag`(lighting/occlusion 비공백) 프록시(D2/#3).
- **"같은 조명"(D2 잠정 술어)** = 양쪽 스캔 모두 `lighting_note` AND `partial_occlusion`이 공백 (`_lighting_consistent`).
- `band_for_score`는 `newlook_engine.types`의 모듈 함수 — 게이트웨이 경계를 얇게 통과시켜 재export.
- `BranchDecision`은 `overall_score`를 페이로드에 담되 `suppress_score=True`로 **결과 화면이 절대점수를 헤드라인하지 못하게** 한다(M5). 절대점수는 `/progress`에서만 큼직하게.
- 밴드 키는 `start` / `ongoing` / `well_groomed` — **등급어가 아님**(#1/#3/#4).

---

## 5. 인프라 가드 (엔진 호출을 감싸는 방어)

**파일:** [backend/app/guards/deps.py](backend/app/guards/deps.py) + `guards/{captcha,ratelimit,cost,audit}.py`

마스터 스위치 `guards_enabled`(기본 True, B3)로 전부 no-op 전환 가능(dev/CI). 가드는 **미들웨어가 아니라 의존성** — 스캔 라우트에만 붙고 `/api/health`엔 안 붙음.

| 가드 | 함수 | 동작 | 거부 |
|---|---|---|---|
| 캡차 (G3) | `verify_captcha` | noop 기본(토큰 없어도 통과), 실공급자 슬롯(recaptcha/turnstile 미배선) | `403 captcha_failed` |
| 레이트리밋 (G2) | `enforce_rate_limit` | 세션 5/일 + IP 20/일 (UTC day), 비전 호출 전. device 헤더 없으면 IP만(관대) | `429 rate_limited` |
| 온보딩 쓰기캡 | `enforce_write_rate_limit` | IP 60/일 (`write_ip:` 별도 카운터). device 회전 무력화 | `429 rate_limited` |
| 비용 (선검사) | `enforce_cost_cap` | 하드캡($10/일=알람×2) 선검사, 트래커 반환 | `503 cost_cap_exceeded` |
| 비용 (기록) | `cost.record_scan()` | $0.005/scan 추정, $5/일 비차단 알람 1회 dedupe | — |

A5 보장: 모든 가드 로그는 **메타데이터만** — IP는 salted-hash(`hash_ip` + `ratelimit_ip_salt`, PIPA), 토큰·이미지·평문IP·salt값 미노출. XFF는 `trust_forwarded_for`(신뢰 프록시) 뒤에서만 인정.

**prod fail-closed 감사** (`guards/audit.py` + lifespan): `ENVIRONMENT=production`인데 기본 IP salt 또는 noop 캡차 또는 기본 share secret이면 **기동 거부**(dev/test는 WARNING).

---

## 6. 엔진 에러 처리 (A5 — 페이로드에 이미지/키 0)

**파일:** [backend/app/main.py](backend/app/main.py) (전역 예외 핸들러 ~441–459행) + [frontend/src/api.ts](frontend/src/api.ts)

### 6.1 백엔드 — 엔진 하드 실패 → 502
| 엔진 예외 | HTTP | 응답 |
|---|---|---|
| `VisionCallError` | 502 | `{"error":"vision_provider_failed"}` (로그도 이미지-free) |
| `ResponseParseError` | 502 | `{"error":"parse_failed","raw_excerpt":...}` |
| `SchemaValidationError` | 502 | `{"error":...}` |

> `is_face_visible:false`는 **에러가 아님** — 200 + `S-Reject` 분기로 반환(throw 안 함).

### 6.2 프론트 — 에러 분류 (F2.4)
```ts
export type ScanErrorKind = "network" | "engine" | "timeout";
export function classifyError(e): ScanErrorKind {
  if (e instanceof HttpError) return "engine";  // HTTP 응답 받음(502 등)
  return "network";                              // fetch 자체 reject
}
```
- `HttpError`는 **status + path만** 보유 — 요청 본문(이미지 base64) 절대 미포함.
- timeout은 AbortController(20s) 발화로 호출측이 `classifyError` 전에 판정.
- 모든 에러는 `/scan-error`로 라우팅 → 막다른 길 없이 재촬영 복구(§9-A).

---

## 7. 환경 구동 설정 (A4 — 하드코딩 금지)

**파일:** [backend/app/config.py](backend/app/config.py)

엔진 비전 백엔드는 **env로만** 구동. 키는 어떤 settings 접근자로도 직렬화되지 않음.

| 변수 | 기본 | 역할 |
|---|---|---|
| `VISION_CLIENT` | `mock` | `gemini`(무료) \| `anthropic`(유료) \| `mock`(네트워크 없음) |
| `VISION_MODEL` | `gemini-2.5-flash-lite` | 모델명(하드코딩 금지, A4) |
| `GEMINI_API_KEY` | — | 엔진이 직접 os.environ에서 읽음 |
| `ENVIRONMENT` | `dev` | `production`만 가드 감사 fail-closed |
| `GUARDS_ENABLED` | `true` | 가드 마스터 스위치(B3) |

**`.env` → `os.environ` 브리지** (config.py 30행): `load_dotenv(backend/.env)`로 엔진이 서비스와 *같은 .env*를 보게 함. 이게 없으면 엔진이 내장 gemini 기본값+키 없음으로 첫 실 스캔에서 500. `uvicorn --env-file` 플래그 불필요. 이미 설정된 프로세스 env가 우선(override=False).

> F5 결정(스펙 §F5): 베타 전 **무료→유료(Gemini 2.5 Flash, Tier 1) 전환 강제** — 비용이 아니라 **PIPA**(무료 티어는 얼굴 사진을 모델 학습에 사용 가능). 전환은 `VISION_MODEL` env 교체만(코드 0) + A2 N=10 재측정으로 게이트① 유지 확인.

---

## 8. 프론트 촬영·이미지 파이프라인

### 8.1 API 클라이언트 — `postScan`
**파일:** [frontend/src/api.ts](frontend/src/api.ts)
```ts
export function postScan(base64, mediaType, opts?: {intakeId?; signal?}): Promise<ScanResponse>
```
- base64는 요청 본문에만 — 콘솔 로그 0, 던지는 에러도 본문 미포함(#9/A5).
- `opts.signal`로 in-flight 중단(20s 타임아웃) 지원.
- 모든 시크릿은 서버측(A4) — 프론트에 비전 키 없음.
- 응답 타입 `ScanResponse`: §9.1 branch + 밴드 라벨 + axes + (옵션)before_after + scan_id. **suppress_score=true면 결과 화면은 절대점수 헤드라인 금지**(M5).

### 8.2 클라이언트 입력 가드 (B4) — `imageGuard.ts`
**파일:** [frontend/src/imageGuard.ts](frontend/src/imageGuard.ts)

엔진의 `is_face_visible`+서버가 **주 방어**이고, 이건 PRD §10-③의 *값싼 사전체크*만:
1. 이미지 존재 / 단일 파일 / 허용 미디어타입(jpeg·png·webp)
2. 최소 해상도 하한(가로 AND 세로 ≥ 256) — 300×20 같은 sliver 차단
3. 1024px 긴변 다운스케일 + **JPEG 재인코딩**(필터/메타데이터 제거)

- **파일 경로**(`processSelfieFile`)와 **카메라 경로**(`processSelfieBase64`)가 **단일 가드 코어**(`guardDecoded`)로 수렴 → 두 경로가 받아들이는 기준이 절대 갈라지지 않음.
- 반환 base64는 data: 프리픽스 없음(엔진 계약). 디코드/캔버스 실패는 `tooSmallOrBroken`만 노출(#9/A5).

### 8.3 촬영 화면 (F1) — `Capture.tsx` + `CameraCapture.tsx`
**파일:** [frontend/src/screens/Capture.tsx](frontend/src/screens/Capture.tsx), [frontend/src/screens/CameraCapture.tsx](frontend/src/screens/CameraCapture.tsx)

- 카메라(기본) / 앨범 2버튼 → **동일 분석 파이프라인**으로 수렴(`analyze` 공용 tail).
- `getUserMedia()` + `<video playsInline muted>` + `<canvas>` 캡처. HTTPS/localhost 필수, 권한 거부/미지원 → 파일 폴백(막다른 길 없음).
- 캡처: center-crop 정사각 → 1024 → `toDataURL('image/jpeg',0.85)` → 헤더 제거 → `stopStream()`(카메라 즉시 종료).
- **공용 tail `analyze(base64, mediaType)`**:
  - F3.4: `setCapturedImage(base64)` — 마커용 RAM 스태시(분석에 영향 0).
  - `/analyzing` 이동 → 8s slow 안내 타이머, 20s abort 타이머.
  - `postScan(...)` → 성공 시 `/result` (서버 branch가 권위).
  - 실패 시 `controller.signal.aborted ? "timeout" : classifyError(e)` → `/scan-error`.
  - finally에서 base64 스코프 이탈(상태 보관 0, #9/A5).
- #10: "얼굴만, 목 아래 미분석" 카피 무조건 노출.

### 8.4 공용 얼굴 검출 (MediaPipe) — `useFaceLandmarker.ts`
**파일:** [frontend/src/camera/useFaceLandmarker.ts](frontend/src/camera/useFaceLandmarker.ts)

- **F1 liveness(0/2+ 얼굴 거부) + F3 마커가 공용**하는 단일 MediaPipe 로드(lazy, 앱 전역 1회 싱글톤).
- `@mediapipe/tasks-vision`, `numFaces=2`(2인 사진을 *볼 수* 있어야 거부 가능), 모델 self-host `/models/face_landmarker.task`(얼굴 데이터 1st-party, #9). WASM 런타임만 CDN(라이브러리 자산, #7).
- **전부 클라이언트측** — 이미지/랜드마크 좌표가 함수 스코프를 절대 벗어나지 않음(업로드·localStorage·IndexedDB 0). 실패는 coarse 태그(`load_failed`/`detect_failed`)만(A5).
- `countFaces`(liveness) / `detect`(마커 좌표) 제공. ready 전엔 0/null no-op.

### 8.5 촬영 이미지 RAM 홀더 (F3.4) — `capturedImage.ts`
**파일:** [frontend/src/scan/capturedImage.ts](frontend/src/scan/capturedImage.ts)

- 마커가 엔진이 본 *같은 픽셀*을 그려야 해서 존재(엔진은 좌표 미반환).
- **"display-once"**: 모듈 레벨 변수(순수 RAM). router state(history.state — 브라우저가 직렬화)·sessionStorage·localStorage·IndexedDB 어디에도 안 씀.
- `takeCapturedImage()`는 read-and-null 1회성, 오버레이 unmount 시 `clear()`, 새 스캔이 이전 값 덮어씀. 로그 0(A5).

### 8.6 얼굴 영역 마커 (F3) — `FaceMarkerOverlay.tsx` + `faceRegions.ts`
**파일:** [frontend/src/screens/FaceMarkerOverlay.tsx](frontend/src/screens/FaceMarkerOverlay.tsx), [frontend/src/camera/faceRegions.ts](frontend/src/camera/faceRegions.ts)

- **엔진 무수정.** 엔진은 좌표를 *모른다* → 클라가 직접 랜드마크를 잡고, 엔진의 축 점수가 낮을 때(`score<55` = 관리 시작 밴드) *그 축의 일반 얼굴 영역*에 **안내 마커**를 얹을 뿐. "AI 정밀 위치" 암시 금지(#8).
- 가산형 톤: `score≥55` 축은 마커 없음(비난 톤 방지). 둘 다 잘 관리됨 → "지금 잘 유지되고 있어요".
- 빨강 금지(신호등 금지) → accent-soft 반투명 음영. 검출 실패 시 이미지만(graceful).
- **배치: S-First 제외(M5)**, S-Quest/상세에서 유저가 능동적으로 여는 **opt-in**.

### 8.7 로딩·에러 화면 (F2) — `Analyzing.tsx` + `ScanError.tsx`
**파일:** [frontend/src/screens/Analyzing.tsx](frontend/src/screens/Analyzing.tsx), [frontend/src/screens/ScanError.tsx](frontend/src/screens/ScanError.tsx)

- **빈 스피너 금지** → 단계 카피 순차 연출(조명 보정→눈썹 라인 스캔→피부 균일도→퀘스트 고르는 중). 실제 단계 진행 아닌 안심용(정직).
- 8s 초과 → "조금 더 걸려요" slow 안내. 20s 초과 → 타임아웃 분기.
- 에러 종류별 화면: network / engine(파싱·스키마) / timeout / S-Reject — **각각 다른 카피, 전부 재촬영 복구**(막다른 길 0).

---

## 9. 결과 분기별 프론트 화면 (서버 branch → 컴포넌트)

**파일:** [frontend/src/screens/Result.tsx](frontend/src/screens/Result.tsx) (라우터) + 분기 컴포넌트

| 서버 branch | 컴포넌트 | 특징 |
|---|---|---|
| `S-Reject` | `Reject.tsx` | 점수 없음, 정면 재촬영 유도(#10) |
| `S-LowConf` | `ResultLowConf.tsx` | 자백 배지 |
| `S-First` | `ResultFirst.tsx` | 첫 점수 헤드라인 금지(M5), 첫 퀘스트로 |
| `S-Rescan-Valid` | `ResultRescan.tsx` | 밴드 전환 라벨만(숫자 없음), 개선 시만 축하·아니면 중립(#4/C2), 친구공유 OFF(#6) |
| `S-Rescan-Hold` | `RescanHold.tsx` | 비교 보류(델타 미부착 = 가짜 개선 차단) |

- 클라는 **점수로 분기를 재계산하지 않음** — 서버 `branch` 문자열로 switch.
- before/after 직렬화는 **밴드 라벨 + 방향(up/same/down)만**, raw score는 의도적으로 제외(M5/§6.3). `comparable`(C2)이 진짜 before/after 주장 가능 여부를 알림.

---

## 10. 엔진 연동에서 지킨 절대 제약 매핑

| 제약 | 어디서 강제 |
|---|---|
| **#1/#3** 외모·매력·골격 평가 금지 | `decide_branch`/`_scan_response` — 밴드 라벨 + 엔진 가산 텍스트만 노출 |
| **#4** 가산·비난 금지 | 밴드 키(start/ongoing/well_groomed)는 등급어 아님, S-Rescan 중립 톤 |
| **#8** "진단" 표현 금지 | "관리 상태/관리 포인트" 카피, F3 마커 "함께 볼 영역" |
| **#9** 이미지 process-and-discard | `persist_scan` image_ref=NULL, `capturedImage` RAM-only, 검출 전부 클라 |
| **A5** 에러/로그 이미지 마스킹 | 502 핸들러·가드 로그·`HttpError`·MediaPipe 실패 전부 메타데이터만 |
| **A3** prompt_version 기록 | `persist_scan` + `_scan_response`에 `outcome.prompt_version` |
| **A4** 모델명 하드코딩 금지 | `VISION_CLIENT`/`VISION_MODEL` env, 키 미직렬화 |
| **#10** 목 아래 사진 분석 금지 | 촬영 카피 "얼굴만", S-Reject 정면 재촬영 |
| **M5** 첫 점수 충격 차단 | `suppress_score`, 결과/퀘스트/스캔 화면 절대점수 없음(/progress만) |
| **B2** 2차 LLM 금지 | 분기·퀘스트·추천·라우팅 전부 결정론(엔진 외 LLM 호출 0) |
| **B3** 가드 디폴트 ON | `guards_enabled=True`, prod fail-closed 감사 |
| **C2** 같은 조명만 비교 | `_lighting_consistent`, Hold은 델타 미부착 |
| **C3** 단일 트랜잭션 | 스캔+퀘스트+추천+카드+로그+점수미러 한 커밋 |

---

## 11. 관련 테스트 (엔진 연동 부분)

**위치:** [backend/tests/](backend/tests/) (backend 170 passed)

| 테스트 | 대상 |
|---|---|
| `test_scan_endpoint.py` | `/api/scan` 전체 흐름(가드·분기·영속·에러) |
| `test_scan_branch.py` | §9.1 5분기 결정 테이블 |
| `test_guards_image_safety.py` | A5 이미지 미노출 negative-check |
| `test_guards_ratelimit.py` / `test_write_ratelimit.py` | G2 레이트리밋 |
| `test_guards_captcha.py` / `test_guards_cost_alarm.py` / `test_guards_audit.py` | 캡차·비용·prod fail-closed |

프론트(frontend 62 passed): `imageGuard.test.ts`, `useFaceLandmarker.test.ts`, `faceRegions.test.ts`, `capturedImage.test.ts`, `Capture.test.tsx`, `CameraCapture.test.tsx`, `Analyzing.test.tsx`, `ScanError.test.tsx`, `FaceMarkerOverlay.test.tsx`, `api.test.ts`.

---

## 12. 엔진 연동 관련 미해결/백로그

- **v2.1 엔진 signals 패치**: 키워드 매칭(추천·F3 영역 보정)은 임시방편 → 엔진에 구조화 signals 출력 추가가 후보(착수 시 rubric+types+골든셋+A2 동반).
- **confidence 부재**: `S-LowConf` 분기가 `lighting_note`/`partial_occlusion` 프록시에 의존(D2). 조명 동일성 정량화 미완(54↔55 밴드 경계 미세 게이밍 잔존).
- **F5 유료 전환**: 베타 전 차단 — `VISION_MODEL=gemini-2.5-flash` + 빌링 + A2 N=10 재측정 + live 골든 1회.
- **캡차 실공급자**: 현재 noop(봇 방어 공백) — prod 기동 거부로 강제. recaptcha/turnstile 미배선.

---

*기준: newlook-service HEAD `8084ae7` / 2026-06-05. 정본(PRD v0.4 / 엔진 스펙 v2 / 촬영·시각화 스펙 v2)과 충돌 시 정본 우선.*
