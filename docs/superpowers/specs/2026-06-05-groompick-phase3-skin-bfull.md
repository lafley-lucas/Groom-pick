# 그룸픽 Phase 3 설계 — 피부 B-full 5단계 + 루틴 머지

> 작성 2026-06-05 · Phase 2(셸·디자인·인테이크) 위에서. 정본: 엔진 계약 > 핸드오프 v2 §5/§7 > 본 스펙.
> 디자인 정본: `docs/groompick_style.html` ④ (피부 5단계 세로 아코디언).

## 1. 목표
피부 결과를 **5단계 세로 아코디언**(클렌징→진정→스팟→보습→선크림)으로. 각 단계는 `recommend`(제품 추천) / `owned`(이미 쓰는 단계) / `medical`(피부과 안내) 상태로 렌더. **"이미 쓰는 게 있어요" 루틴 머지**로 보유 단계는 추천 대신 보유중 표시.

**mj 작업 영역:** `services/skin_step_mapping.py`의 `map_skin_steps()` **본체**. Claude는 **인터페이스(완료)·호출부·직렬화·UI**를 만들고 임시 STUB로 동작시킨다.

**검증 게이트:**
| # | 검증 | 기준 |
|---|---|---|
| P3-G1 | 백엔드 테스트 | 전부 통과(스킨플랜 직렬화·owned 머지·medical 분기 테스트 추가) |
| P3-G2 | 프론트 테스트 | 전부 통과(아코디언·상태별 렌더·루틴토글 테스트) |
| P3-G3 | 빌드 | 통과 |
| P3-G4 | CP-6 화면 | 피부 결과 5단계 세로 스텝, 펼치면 단계 내용; medical 시 피부과 카드; owned 시 "보유중" |
| P3-G5 | CP-7 화면 | "이미 쓰는 거" 체크 → 그 단계가 추천 대신 "보유중"; skip 가능 |

## 2. 범위
**포함:** `map_skin_steps` 인터페이스(SkinPlan/SkinStep)+STUB(완료), 스캔 핸들러 피부축 호출부, 스캔 응답 §7 `skin` 플랜 직렬화, `users.skin_routine_owned` JSONB + 마이그레이션 0008 + `get_owned_categories`, `/api/skin-routine`(보유 단계 저장), 프론트 피부 결과 아코디언 + 루틴 머지 토글.

**제외(후속):** 실제 카탈로그 제품 투입(Phase 4 → product_*_id 채움), 구매→픽업 루프(Phase 4), 눈썹 가이드 일러스트(폴백 텍스트는 기존).

## 3. 접근
- **STUB로 먼저 동작**: `map_skin_steps`는 카테고리별 state만 결정(product_id는 None). 프론트는 product 없으면 "추천 준비중"으로 우아하게. 카탈로그(Phase 4) + mj 로직이 들어오면 제품이 채워짐.
- **호출부(스캔 핸들러)**: face-visible 피부축에서 `owned = get_owned_categories(user)` → `plan = map_skin_steps(skin_score, skin_obs, lighting_ok, owned)` → 응답 `skin`에 직렬화. 엔진/스캔 seam·분기는 무수정.
- **루틴 머지**: 결과 상단 "이미 쓰는 게 있어요"(접힘, skip 가능) → 5체크 → `POST /api/skin-routine {owned:[...]}` → `users.skin_routine_owned`(JSONB) 저장. 다음 스캔부터 owned 반영. 입력 안 하면 owned=[] → 전 단계 정상 추천(부담 0).
- **medical**: STUB은 보수적 트러블 프록시; mj가 엔진 신호로 정교화. medical 단계는 제품 대신 피부과 안내 카드("진단 아님" 명시, 세이지 톤).

## 4. 보안
- `/api/skin-routine` 입력 검증: owned는 SKIN_CATEGORIES 화이트리스트 부분집합만(그 외 422). 쓰기 레이트리밋. device 스코프.
- JSONB는 검증된 문자열 배열만 저장(임의 JSON 금지). 절대점수 비노출(M5) 유지 — 피부 결과에 숫자 없음.

## 5. 위험 & 완화
| 위험 | 완화 |
|---|---|
| SQLite엔 JSONB 없음 | SQLAlchemy `JSON` 타입(SQLite=TEXT, PG=JSONB로 자동) 사용 → 테스트(SQLite)·런타임(PG) 둘 다 동작 |
| 카탈로그 미투입으로 제품 빈칸 | UI가 product null을 "추천 준비중"으로 처리(CP-6 구조는 확인 가능), Phase 4에서 채움 |
| mj STUB 교체 시 계약 깨짐 | 시그니처/타입 고정 주석 + 직렬화가 필드명에 의존 → 계약 위반 시 테스트 실패로 조기 발견 |
| 큰 변경 | Phase 3 브랜치, 백엔드(3a)→프론트(3b) 순차, 게이트별 커밋 |

## 6. 산출 (CP)
- 3a(백엔드) → 스킨플랜 응답 + 루틴 저장 API + 마이그레이션 0008.
- 3b(프론트) → CP-6(5단계 아코디언·상태별) + CP-7(루틴 머지 토글).
- mj `map_skin_steps` 본체 전달 시 STUB 교체(제품 선택 로직 포함) → 카탈로그(Phase 4)와 결합.
