# groom-pick 빌드 핸드오프 v2.1 — 2트랙(눈썹+피부) 통합 + 인테이크·구매루프·루틴머지 + 트러블 자가보고

> **수신자**: Claude Code. 이 문서 + `ENGINE_INTEGRATION_BUILD.md`(엔진 계약) + `newlook_product_scoring.xlsx`(카탈로그) 3종을 함께 받는다.
> **확정 사항(mj)**: B-full(피부 5단계 풀 추천), 게이미피케이션 ON, **3탭**, 무료 Gemini 티어로 배포.
> **v2에서 추가된 범위(mj 확정)**: ① 인테이크(질문) 화면 + "준비중" 카드, ② 구매확인→재방문 픽업 루프, ③ `user_product_actions` 테이블, ④ "내 루틴 입력"(이미 쓰는 제품 머지).
> **mj가 직접 작업 중**: 피부 종합점수 → 5단계 매핑 로직 (이 문서는 그 자리를 `SKIN_STEP_MAPPING` 인터페이스로 비워두고 호출부만 정의).
> **목표**: 6/9 웹 배포. 코드 못 읽는 mj가 §7 체크포인트로 화면에서 검증.

---

## 0. 무엇이 이미 있고, 무엇을 새로 짓나

**이미 완성 (재사용, 건드리지 마라)**:
- 엔진(`newlook-engine`): 눈썹+피부 2축 분석, `analyze_selfie()`. 170 테스트 통과.
- 백엔드 스캔 파이프라인(`/api/scan`): 가드→엔진호출→영속→5분기→퀘스트/카드/점수미러. `ENGINE_INTEGRATION_BUILD.md` 그대로.
- 5분기 로직(`decide_branch`): S-Reject / S-LowConf / S-First / S-Rescan-Valid / S-Rescan-Hold.
- 게이미피케이션 백엔드: `ProgressService`, `grant_collection_card`, 이벤트 로깅. **이미 있음 → 화면 노출만 하면 됨.**
- 카탈로그: 엑셀 `확정카탈로그` 시트 = T1 7종 확정(눈썹1 + 피부6) + 각 카테고리 시트 T2/T3 후보.

**새로 짓는 것 (이번 빌드의 실제 범위)**:
1. **인테이크(질문) 화면 + "준비중" 카드** (§3) — 셀피 없이 들어오는 입구. 단, 항상 셀피로 funnel.
2. 피부 결과/가이드 화면 (5단계 풀, B-full) (§5)
3. **구매확인 → 재방문 픽업 루프** (§6) — 푸시 없이 리텐션. 6/9 핵심.
4. **"내 루틴 입력" 머지** (§5.4) — 이미 쓰는 제품 슬롯 끼우기, 빈 슬롯만 추천.
5. 게이미피케이션 화면 노출 (XP/레벨/콜렉션 카드 — 백엔드는 있음) (§8 일부 + 컴포넌트)
6. 3탭 셸 (홈 / 기록 / 프로필) (§4)
7. 카탈로그 DB 투입 (엑셀 → `products` 테이블) (§2)
8. **신규 테이블 `intake_sessions`, `user_product_actions`** (§2)
9. `SKIN_STEP_MAPPING` 호출부 (로직 본체는 mj 작성, 인터페이스만 정의) (§5)
10. 디자인 시스템 적용 (§9 토큰)

---

## 1. 백엔드 스택 + 비전 클라이언트 설정

### 1.1 백엔드 스택 (확정 — 추측 금지)

현재 코드(`ENGINE_INTEGRATION_BUILD.md`)는 **FastAPI(Python) + SQLAlchemy + Postgres** 기반이다. 여기에 소셜 로그인이 필요하므로 DB/Auth는 **Supabase(관리형 Postgres)**로 확정한다.

```
DB        = Supabase (관리형 Postgres)   ← 기존 SQLAlchemy 연결 문자열만 교체, 코드 0 수정
AUTH      = Supabase Auth (카카오 우선, 가능하면 naver/google 슬롯)
백엔드     = FastAPI (기존 그대로) — 엔진 호출·분기·추천·영속의 권위
ORM       = SQLAlchemy (기존 그대로) → Supabase Postgres 연결
```

**접근 키 분리 원칙 (PDF "api 보안 조심" 강제):**
- **프론트 → Supabase `anon key`로 Auth(로그인)만** 처리. anon key는 공개돼도 되는 키.
- **프론트 → FastAPI → Supabase `service_role key`로 DB 접근**(스캔/추천/진행/구매액션).
- **`service_role key`는 절대 프론트 노출 금지.** FastAPI 서버 env에만 둔다.
- 이렇게 가면 "엔진 호출 seam은 하나, 분기 권위는 서버"(엔진 계약 §0) 원칙이 안 깨진다.
- (보너스) Supabase **RLS(Row Level Security)**로 유저별 스캔/진행 데이터 DB 레벨 격리 → PIPA에 유리. 단 RLS는 D4 여유 시, MVP에서는 service_role 중계로 우선 차단.

> **불확실성 메모(mj 인지용)**: Cursor는 백엔드 선택과 무관하다. 코드 에디터일 뿐이고 실시간 수정용으로 옆에 켜두는 도구(§8 분배표). "쓸까 말까"의 대상 아님 — Claude Code가 빌드, Cursor가 수동 보정.

### 1.2 비전 클라이언트 — 무료 티어 (mj 지시)

```
VISION_CLIENT=gemini
VISION_MODEL=gemini-2.5-flash-lite   # 무료 티어
GEMINI_API_KEY=<키>
```

> **⚠️ 데이터 처리 토글 (끄지 말고 남겨둘 것)**: 무료 Gemini 티어는 입력(얼굴 사진)을 모델 개선에 사용할 수 있다.
> mj 지시로 **지금은 무료로 배포**. 단, 유료 전환이 `VISION_MODEL=gemini-2.5-flash`(유료 Tier 1) **env 한 줄 교체**로 끝나도록 코드 0 수정 상태 유지.
> 프로덕션 기동 시 이 사실을 **로그 WARNING 1회**로만 남긴다(차단하지 않음). `ENVIRONMENT=production`이어도 무료 티어 기동 허용하도록 `guards/audit.py`의 비전 티어 체크는 **WARNING-only**로 설정.
> 이게 핸드오프 문서에 박힌 유일한 데이터-처리 메모. 그 외 추가 가드 없음.

---

## 2. DB 스키마 — 카탈로그 + 신규 테이블 2종

### 2.1 `products` (카탈로그 투입, 기존 유지)

`확정카탈로그` 시트 = T1 7종을 우선 투입하고, 각 카테고리 시트의 T2/T3 후보를 `score100` 순으로 마저 투입한다.

```sql
CREATE TABLE products (
  id            text PRIMARY KEY,      -- prod_eyebrow_trimmer_t1 등
  axis          text NOT NULL,         -- 'eyebrow' | 'skin'
  category      text NOT NULL,         -- eyebrow: trimmer / skin: cleansing|soothing|spot_bha|moisture|suncream|sunstick
  tier          text NOT NULL,         -- 'T1' | 'T2' | 'T3'
  name          text NOT NULL,
  price_band    text,                  -- '₩900' 등 표시용
  price_krw     integer,               -- 정렬/필터용
  is_starter    boolean DEFAULT true,
  purchase_url  text NOT NULL,         -- 링크아웃 (자체결제 없음)
  vendor        text,                  -- '올리브영' '쿠팡' 등
  review_signal text,                  -- '★4.5 / 2,375' 표시용
  edu_note      text NOT NULL,         -- 사용법 (가이드 화면에서 사용)
  score100      integer,               -- 큐레이션 점수 기록
  created_at    timestamptz DEFAULT now()
);
```

투입 규칙:
- 각 category에서 `score100` 최고 = `tier='T1'`(디폴트, 결과화면 1순위 노출). 확정카탈로그 시트의 7종이 여기 해당.
- 같은 category의 차순위 = `tier='T2'`(다른 옵션 1개).
- 나머지 = `tier='T3'`("더 보기"에서 노출).
- 눈썹: category 전부 `trimmer`로 통일하되 칼/전동/가위/족집게 구분은 `name`·`edu_note`에 유지(시트 눈썹 R5~R13).
- 카테고리 시트에 score100만 있고 edu_note 비어있는 행(예: 코스알엑스 굿모닝젤 등 T2): **edu_note 비면 결과화면 노출 금지 → "더 보기" 풀에만**. T1/T2 노출 슬롯은 edu_note 필수(신뢰는 "왜 골랐나"에서 옴, 채점기준 R18).
- **피부③스팟BHA 안전 규칙 (자가보고 기반, 엔진 텍스트 미사용)**: 트러블 정도는 엔진 `skin_obs` 해석이 아니라 **유저 자가보고**(`trouble_self_report`)로 분기한다. 진단이 아니라 본인 선택이므로 절대 제약 #8(진단 금지)을 우회한다. 시트(피부③ R2, 채점기준 R20~R23)의 "트러블 심함 → 제품추천 ❌ → 의료 라우팅"을 자가보고로 구현:
  - `none`("없음 · 거의 없음") → spot_bha 단계 **skip**.
  - `mild`("**한두 개 ~ 일곱여덟 개**", 군데군데) → spot_bha = `recommend`, **저농도 BHA만** 추천.
  - `severe`("여러 개가 넓게", 꽤 올라옴) → spot_bha = `medical`, 제품 대신 **피부과 안내 카드**(절대 제약 #8, 진단 아님 — "정도가 있어 보여요, 가까운 피부과 상담을 권해요" 톤).
  - 경계는 **개수 느낌 기준**(정밀 카운트 아님): mild 상한 = 대략 일곱여덟 개. 그 이상 "넓게 퍼진" 느낌이면 severe. 이 문구를 자가보고 선택지 카피(§5.5)에 그대로 노출.
  - **연고류 T3(피부③ R8·R9)는 의약외품 경계라 결과화면 자동추천 금지 → "더 보기"에서만, 14세↑ 카피 유지.**

### 2.2 `intake_sessions` (신규 — 인테이크 경로 추적)

PDF 1-2의 "질문 화면(셀피 안 찍는 입구)"을 담는다. 핵심은 **셀피로 전환됐는지** 추적하는 것.

```sql
CREATE TABLE intake_sessions (
  id                    text PRIMARY KEY,   -- intake_xxx
  user_id               text,               -- 비로그인 진입 허용 → NULL 가능, device_id로 우선 추적
  device_id             text NOT NULL,
  axis                  text NOT NULL,       -- 'eyebrow' | 'skin'
  entry_choice          text NOT NULL,       -- 'method'(정리방법) | 'products'(제품추천) | 'selfie'(바로 셀피)
  converted_to_selfie   boolean DEFAULT false, -- ★ 핵심 지표: 이 인테이크가 셀피 루프로 이어졌나
  converted_scan_id     text,                -- 전환됐다면 어느 스캔으로 (scans.id FK, 느슨하게)
  created_at            timestamptz DEFAULT now()
);
```

> **설계 의도**: 인테이크는 "목적지"가 아니라 "셀피로 가는 다리". `converted_to_selfie`가 게이트②(문진→셀피 전환율) 측정의 1st-party 지표. 인테이크에서 셀피로 못 넘어가면 그 입구는 죽은 입구 → 인터뷰 때 우선 확인.

### 2.3 `user_product_actions` (신규 — 구매루프 + 1st-party 행동 데이터 씨앗)

PDF 2의 "구매했는지 대답받기 → 배송 후 퀘스트" 루프를 담는다. `products`엔 유저별 상태를 담을 자리가 없으므로 분리.

```sql
CREATE TABLE user_product_actions (
  id            text PRIMARY KEY,       -- upa_xxx
  user_id       text NOT NULL,
  product_id    text NOT NULL,          -- products.id FK
  scan_id       text,                   -- 어느 스캔 추천에서 나왔나 (귀속)
  action        text NOT NULL,          -- 'link_clicked' | 'purchase_confirmed' | 'delivery_confirmed' | 'skipped'
  axis          text NOT NULL,          -- 'eyebrow' | 'skin' (재방문 픽업 카드 분기용)
  created_at    timestamptz DEFAULT now(),
  UNIQUE(user_id, product_id, action)   -- 멱등: 같은 액션 중복 적재 방지
);
```

상태 흐름(엄격한 FSM 아님, append-only 이벤트):
```
link_clicked  ──(앱 복귀)──►  [홈 픽업 카드: "제품 받았어?"]
   │                              │ 예                    │ 아직
   │                              ▼                       ▼
   │                       purchase_confirmed       (다음 방문에 또 물어봄, 최대 N회)
   │                              │
   │                              ▼
   │                       [홈 픽업 카드: "배송 왔어? 같이 해보자"]
   │                              │ 예
   │                              ▼
   │                       delivery_confirmed → 해당 축 퀘스트 진입(가이드/재촬영)
   └──(아무 응답 없이 이탈)──► skipped (조용히, 비난 톤 0)
```

> **6/9 범위 확정**: 진짜 푸시 알림은 **빼고**(웹푸시 iOS 제약·알림톡 비용). 대신 **재방문 시 홈 상단 픽업 카드**로 같은 효과. 진짜 푸시(웹푸시/카카오 알림톡)는 **앱 빌드(6/19~) 백로그.** (§6 상세)

---

## 3. 인테이크(질문) 화면 — 셀피로 가는 다리 (신규)

> **출처**: PDF 1-2. 셀피 전에 "방법만 보기 / 제품만 보기"로 들어오는 입구. **절대 원칙**: 모든 입구는 결국 셀피→엔진→결과 루프로 funnel(엔진 계약의 funnel 불변식). 인테이크는 destination이 아니다.

### 3.1 인테이크 진입 질문(홈에서 분기)

PDF 1-2 그대로:
- **눈썹** → ① 눈썹 정리 방법  ② 눈썹 정리 제품 추천  ③ 사진 찍고 눈썹 가이드 받기
- **피부** → ① 피부 관리 순서  ② 피부 관리 템  ③ 사진 찍고 맞는 제품 추천받기
- **수염·구렛나루·콧털** → **"준비중! 1주일 뒤에 열려요"** 카드(비활성, 탭하면 토스트만). 엔진에 해당 축 없음 — 절대 활성화 금지.

### 3.2 funnel 규칙 (설계 오류 방지 — 중요)

각 entry_choice가 끝나는 지점에 **항상 셀피 CTA**를 박는다. 이게 빠지면 인테이크가 죽은 입구가 된다.

| entry_choice | 화면 내용 | 끝에 박는 CTA | 기록 |
|---|---|---|---|
| `method`(정리방법) | 눈썹/피부 일반 가이드 텍스트(제품 무관, 교육) | **"그럼 내 상태 한번 볼까? 📸"** → 셀피 | `intake_sessions` 생성, entry_choice='method' |
| `products`(제품추천) | 해당 축 T1 제품 카드(구매링크 O) | **"내 얼굴엔 뭐가 맞을까? 사진으로 확인 📸"** → 셀피 | entry_choice='products' |
| `selfie`(바로 셀피) | 바로 촬영 화면 | — (이미 셀피) | entry_choice='selfie' |

- 셀피로 넘어가 `/api/scan` 성공하면 → 해당 `intake_sessions.converted_to_selfie=true`, `converted_scan_id` 기록.
- **`products` 경로에서 구매링크 클릭 시에도** `user_product_actions(action='link_clicked')` 적재 → §6 픽업 루프에 합류(셀피 전에 산 경우도 회수).

> **엔진 계약 연결**: `/api/scan`의 `ScanRequest.intake_id`(엔진 계약 §2.1)에 이 `intake_sessions.id`를 실어 보낸다. 서버가 스캔 성공 시 conversion 마킹. 즉 **신규 컬럼/엔드포인트는 추가하되, 엔진 호출 seam과 스캔 파이프라인 본체는 안 건드린다.**

---

## 4. 3탭 셸 (홈 / 기록 / 프로필)

PDF는 4구역(홈/퀘스트/카테고리/프로필)이었으나 **mj가 3탭으로 확정**. 매핑:
- PDF "퀘스트 구역" → **홈에 통합**(오늘의 퀘스트 카드).
- PDF "카테고리(비그룸식 제품 카탈로그) 구역" → **별도 탭 없음.** 제품은 (a)인테이크 `products` 경로, (b)결과화면 추천, (c)각 결과의 "더 보기"로만 노출. 카탈로그 단독 브라우징 탭은 만들지 않는다(funnel 불변식: 카탈로그가 셀피를 우회하면 안 됨).
- 홈 / 기록 / 프로필 3탭 하단 고정.

> **인지 포인트(mj)**: PDF의 비그룸식 "제품 카테고리 둘러보기" 탭이 MVP엔 없다. 이건 의도된 컷 — 입문남이 카탈로그를 자유 브라우징하면 "선택의 역설"에 빠지고 funnel이 깨진다(채점기준 R16). 카탈로그 탭은 stage2~ 백로그.

---

## 5. 피부 추천 흐름 (B-full) — SKIN_STEP_MAPPING + 루틴 머지

> **mj 작업 영역**: "엔진 skin_score(+obs) → 5단계 중 무엇을 어떤 순서로 추천할지" 결정 로직.
> Claude Code는 **이 함수를 호출하는 자리만** 만들고, 로직 본체는 mj가 채운다. 시그니처 고정:

### 5.1 인터페이스 (mj 작성 본체)

```python
# services/skin_step_mapping.py  (본체 = mj 작성, 아래는 계약)
def map_skin_steps(
    skin_score: int,
    trouble_level: str,                          # ★ v2.1: 'none'|'mild'|'severe' — 유저 자가보고(§5.5)
    owned_categories: list[str] | None = None,   # v2: 유저가 이미 쓰는 단계(§5.4)
) -> SkinPlan:
    """
    입력: 엔진 종합 피부 점수(밴드 결정용) + 트러블 자가보고(의료/BHA 분기) + (옵션)보유 단계
    출력: 5단계 중 추천할 단계 + 각 단계 제품 tier 선택
    규칙:
      - 트러블 정도는 엔진 skin_obs 해석이 아니라 trouble_level 자가보고로만 분기(§2.1, #8 우회)
      - owned_categories에 든 단계는 product를 '추천'하지 않고 '보유중' 슬롯으로 표시(빈 슬롯만 추천)
    주의: skin_obs는 로직에 안 씀 — 결과화면 'observations'(엔진이 본 것) 표시용으로만 payload에 실림.
          lighting 유효성은 decide_branch(S-LowConf)가 이미 처리 → 매핑 입력에서 제외(중복 방지).
    """
    ...

@dataclass
class SkinPlan:
    band: str                  # '관리 필요' | '관리 됨'  (2밴드, suppress_score=True 유지)
    steps: list[SkinStep]      # 추천 단계들 (B-full: 최대 5단계 = 클렌징→진정→BHA→보습→선크림)
    medical_routing: bool      # True면 스팟 추천 대신 피부과 안내 (= trouble_level=='severe')

@dataclass
class SkinStep:
    category: str              # cleansing|soothing|spot_bha|moisture|suncream|sunstick
    order: int                 # 루틴 순서 (클렌징→…→선크림)
    state: str                 # ★ v2: 'recommend'(추천) | 'owned'(유저 보유, 머지) | 'medical'(의료 라우팅)
    product_primary_id: str | None  # T1 (state='owned'·'medical'이면 None 가능)
    product_alt_id: str | None       # T2
    rest_ids: list[str]              # T3 (더보기)
```

> **4층 매핑 구조(권장 구현 — mj 본체 작성 가이드)**: ①안전 게이트(trouble_level='severe' → spot_bha=medical) → ②항상 까는 베이스(클렌징·보습·선크림, skin_score 밴드로 가감) → ③신호 기반 추가(trouble_level='mild' → spot_bha 저농도 recommend) → ④보유 단계 제외(owned → state='owned'). 단계 순서는 `["cleansing","soothing","spot_bha","moisture","suncream"]` 고정 리스트로 정렬(추가 순서로 정렬 금지 — "선크림 다음 클렌징" 방지).

### 5.2 호출부 (스캔 핸들러, 피부 축 처리 자리)

```python
if result.is_face_visible:
    owned = get_owned_categories(user.id)              # §5.4, 없으면 None
    trouble_level = req.trouble_self_report or "none"  # §5.5 자가보고(없으면 none=skip)
    skin_plan = map_skin_steps(
        result.skin_score, trouble_level,
        owned_categories=owned,
    )
    # skin_plan을 결과 화면 payload에 직렬화 (아래 §7 payload)
    # result.skin_obs는 payload의 skin.observations로만 직렬화(표시용, 로직 미사용)
```

### 5.3 B-full UI 원칙

> 5단계를 한 화면에 쏟지 말 것. **세로 스텝 리스트**(1.클렌징 → 2.진정 → 3.스팟 → 4.보습 → 5.선크림)로, 각 스텝은 접힌 카드. 펼치면 그 단계 T1 1개 + T2 1개 + "더 보기". 입문남이 "위에서부터 하나씩" 따라가게.
> - `state='recommend'` → T1/T2/더보기 노출.
> - `state='owned'` → "이미 쓰고 계신 단계예요 ✓" + (선택)유저가 입력한 제품명. 추천 제품 노출 안 함.
> - `state='medical'`(=BHA 스팟 단계) → 제품 대신 **피부과 안내 카드**("진단은 아니에요" 명시, 세이지 톤).

### 5.4 "내 루틴 입력" 머지 (신규 — PDF "이미 쓰는 제품 매핑")

> **출처**: PDF stage1 "이미 쓰고 있는 제품 있다면 어느 순서인지 + 우리 추천과 같이 사용". 엔진/매핑 로직을 안 건드리고 **UI + 슬롯 머지**로 처리.

- 피부 결과 화면 상단에 **"이미 쓰는 게 있어요"**(옵션, skip 가능) 토글.
- 열면 5단계 슬롯(클렌징~선크림)에 유저가 **체크만**(제품명은 자유 입력 옵션). 체크된 category = `owned_categories`.
- 저장 위치: `user_skin_routine` 경량 테이블 또는 user meta JSON. (MVP는 user meta JSON 1컬럼으로 충분 — 테이블 신설 최소화)
```sql
-- 최소안: users 테이블에 컬럼 1개 (없으면 생성)
ALTER TABLE users ADD COLUMN IF NOT EXISTS skin_routine_owned jsonb DEFAULT '[]'::jsonb;
-- 예: ["cleansing","moisture"]  → 이 두 단계는 추천 대신 '보유중'
```
- `get_owned_categories(user_id)`가 이 JSON을 읽어 `map_skin_steps`에 전달.
- **MVP에선 "있으면 좋고" 수준**: 입력 안 하면 `owned=None` → 전 단계 정상 추천. 부담 0.

### 5.5 트러블 자가보고 질문 화면 (신규 — 의료/BHA 분기 입력)

> **출처**: B안(점수 밴드 매핑) + 보완. 엔진 obs 텍스트 해석에 의료 판정을 맡기지 않고, **유저 자가보고 1문항**으로 받는다. 진단이 아니라 본인 선택이므로 #8(진단 금지) 우회. (엔진 signal 패치는 v2.1 엔진 백로그로 미룸 — §12)

- **타이밍**: 셀피 분석 연출(Analyzing) **다음**, 피부 결과 화면 **직전**. 딱 1회, 1문항. 입문남 피로도 최소.
- **질문**: "요즘 올라온 트러블, 얼마나 있어?" + "대충 느낌이면 돼. 정확히 안 세도 괜찮아."
- **선택지 3개**(점 개수 일러스트로 직관화 — 0개/4개/9개 점):

| 선택지 카피 | 보조 카피 | `trouble_level` | 결과 |
|---|---|---|---|
| 없음 · 거의 없음 | 깨끗한 편이야 | `none` | spot_bha **skip** |
| 한두 개 ~ 일곱여덟 개 | 군데군데 좀 있어 | `mild` | spot_bha **저농도 recommend** |
| 여러 개가 넓게 | 꽤 올라와 있어 | `severe` | spot_bha **medical**(피부과 카드) |

- **톤(절대 제약)**: 비난·불안 0(#4). 하단에 "진단이 아니야. 더 잘 맞는 걸 고르려고 물어보는 거야." 고정 노출(#8).
- **저장**: 선택값을 `/api/scan` 요청의 `trouble_self_report`로 전달(아래 ScanRequest 확장). scans 행에 같이 영속(관측성·재방문 시 재질문 방지).
- **눈썹 트랙엔 없음**: 이 질문은 피부 축 전용. 눈썹 퀘스트는 거치지 않는다.

**ScanRequest 확장** (엔진 계약 §2.1 `ScanRequest`에 1필드 추가 — 엔진 호출 자체는 무수정):
```python
# ScanRequest에 추가
trouble_self_report: str | None = None   # 'none'|'mild'|'severe', 피부 결과 전 자가보고(§5.5)
```
> 이 값은 엔진(`analyze_selfie`)에 전달되지 않는다 — 서버의 `map_skin_steps` 입력으로만 쓰인다. 엔진 seam·이미지 process-and-discard 원칙 불변.

---

## 6. 구매확인 → 재방문 픽업 루프 (신규, 리텐션 핵심)

> **출처**: PDF 2 "구매링크 → 앱 복귀 → 구매했는지 대답 → 배송 후 퀘스트 / 2-3일 후 푸시". **6/9는 푸시 빼고 재방문 픽업으로** 구현(§2.3 메모).

### 6.1 링크아웃 시점

- 결과화면/인테이크 `products`에서 "구매하러 가기" 클릭 → 외부 링크 새 탭 + **즉시** `POST /api/product-action {product_id, scan_id?, axis, action:'link_clicked'}`.
- 자체 결제 없음(링크아웃만). 구매 자체는 올영/쿠팡에서 일어남.

### 6.2 재방문 픽업 카드 (홈 상단)

앱 진입 시 서버가 `user_product_actions` 조회 → 가장 최근 미완결 액션 기준으로 홈 상단 카드 1개:

| 최근 상태 | 홈 픽업 카드 | 버튼 | 누르면 |
|---|---|---|---|
| `link_clicked` 있고 `purchase_confirmed` 없음 | "○○ 보러 갔었네. 주문했어?" | [응, 주문했어] / [아직] | 응→`purchase_confirmed` 적재 / 아직→카드 유지(다음 방문 재노출, 최대 3회 후 자동 skip) |
| `purchase_confirmed` 있고 `delivery_confirmed` 없음 | "제품 왔어? 같이 정리해보자" | [응, 왔어] / [아직] | 응→`delivery_confirmed` 적재 → **해당 축 퀘스트 진입**(눈썹=가이드+재촬영 / 피부=루틴 시작) |
| `delivery_confirmed` | (픽업 카드 없음, 정상 퀘스트 흐름) | — | — |

- **푸시 0**: 알림은 안 보낸다. 유저가 앱에 "다시 들어왔을 때" 픽업. 웹 MVP에 적합.
- **비난 톤 0**: "아직"을 눌러도 압박 없음("천천히 해도 돼"). 절대 제약 #4(비난 금지).
- **눈썹 vs 피부 리텐션 차이 흡수**: 눈썹은 배송 즉시 1회성(짧음) → delivery_confirmed 후 바로 가이드. 피부는 길게(로션 등) → delivery 후 "1주 뒤 다시 찍어보자" 재방문 유도. 그 사이 공백은 출석/퀘스트 XP로 메움(§8 게이미피케이션).

### 6.3 신규 엔드포인트 (최소)

```python
# POST /api/product-action  — 멱등(UNIQUE 제약), 비전 호출 없음, 가드는 write-rate-limit만
class ProductActionRequest(BaseModel):
    product_id: str
    axis: str                     # 'eyebrow' | 'skin'
    action: str                   # link_clicked|purchase_confirmed|delivery_confirmed|skipped
    scan_id: str | None = None

# GET /api/home-pickup  — 홈 진입 시 픽업 카드 1개 계산해서 반환 (없으면 null)
```

> **엔진 무관**: 이 루프는 비전/엔진을 전혀 호출하지 않는다(B2 2차 LLM 금지 그대로). 순수 상태 기록 + 조회. 스캔 파이프라인과 독립.

---

## 7. 결과 화면 payload (피부 플랜 + 루틴 머지 반영)

기존 `_scan_response`(엔진 계약 §2.6)에 피부 플랜을 더한다. 눈썹은 기존 구조 유지.

```jsonc
{
  "branch": "S-First",
  "suppress_score": true,
  "is_face_visible": true,
  // 눈썹 축 (기존)
  "eyebrow": {
    "band_label_key": "ongoing",      // start|ongoing|well_groomed → '관리 필요'|'관리 됨' 매핑
    "observations": "...",            // 엔진 가산형 텍스트
    "product_primary": "prod_...",
    "product_alt": "prod_...",
    "product_rest": ["..."]
  },
  // 피부 축 (B-full + 루틴 머지)
  "skin": {
    "band": "관리 필요",
    "observations": "...",               // 엔진 obs 원문 — 표시 전용(매핑 로직 미사용, §5.1)
    "medical_routing": false,            // = trouble_self_report=='severe' (§5.5)
    "steps": [
      {"category":"cleansing","order":1,"state":"owned","product_primary":null,"product_alt":null,"rest":[]},
      {"category":"soothing","order":2,"state":"recommend","product_primary":"prod_...","product_alt":"prod_...","rest":["..."]},
      {"category":"spot_bha","order":3,"state":"medical","product_primary":null,"product_alt":null,"rest":[]},
      {"category":"moisture","order":4,"state":"recommend","product_primary":"prod_...","product_alt":"prod_...","rest":["..."]},
      {"category":"suncream","order":5,"state":"recommend","product_primary":"prod_...","product_alt":"prod_...","rest":["..."]}
    ]
  },
  "intake_id": "intake_...",           // 있으면 conversion 마킹 (없으면 null)
  "scan_id": "...",
  "prompt_version": "...",
  "model": "..."
}
```

> 밴드 라벨 매핑(엔진 키 → 한국어 2밴드): `start`/`ongoing` → **"관리 필요"**, `well_groomed` → **"관리 됨"**.
> **절대점수 헤드라인 금지(M5)** 유지 — 숫자는 /progress(기록 탭)에서만.
> `state` 3종(recommend/owned/medical) 프론트 렌더 분기는 §5.3.

---

## 8. 게이미피케이션 화면 노출 (백엔드는 이미 있음)

`ProgressService` + `grant_collection_card`가 이미 동작. **새 백엔드 0, 화면만 만든다.**

노출 위치:
- **퀘스트 완료 시**(눈썹 가이드 완료, 피부 루틴 시작, 배송확인 등): XP 획득 토스트 + (해당되면) 콜렉션 카드 획득 연출. (`log_event` 이미 발생)
- **기록 탭**: 현재 레벨/XP 바, 획득한 콜렉션 카드 그리드, 절대점수 추이(여기서만 숫자 OK).
- **홈**: 오늘 할 퀘스트 + 가벼운 레벨 뱃지 + (해당되면)§6 픽업 카드.

> 점수↔레벨 분리 원칙 유지: XP/레벨은 "행동(퀘스트 완료·출석·구매확인)"으로 오르고, 피부 절대점수와 별개.
> (4주 죽은구간 대응: 점수 안 올라도 출석·퀘스트·배송확인으로 XP는 오름)
> 신호등 색 금지 — 레벨업도 베이지/소프트 액센트(§9).

### 멀티 AI 작업 분배

| 작업 | 도구 |
|---|---|
| 빌드(코드) | **Claude Code** ← 이 문서 핸드오프 |
| 실시간 수정 | Cursor (백엔드 선택과 무관, 수동 보정용) |
| 피부 매핑 로직 | **mj 직접** (`skin_step_mapping.py`) |
| 화면 디자인 시안 | 본 문서 §9 + 함께 제공된 `groompick_style.html` |
| 분석 엔진 | Gemini 무료 티어 (env) |
| DB/Auth | Supabase (관리형 Postgres + 카카오 Auth) |
| 레드팀 1회 | Claude Project (배포 전) |
| 눈썹 가이드 일러스트 | 이미지 생성 AI or 무료 라이선스 (폴백: 텍스트만) |

---

## 9. 검증 체크포인트 (mj가 화면에서 Y/N)

> Claude Code 지시 형식: **"P0-N 구현하고 CP-N 화면 띄워줘."** 코드 설명 말고 화면 결과를 요구.

| # | 빌드 단위 | mj가 화면에서 확인 | 통과 |
|---|---|---|---|
| CP-1 | 카카오 로그인 + 3탭 셸 | 로그인 → 홈/기록/프로필 3탭 뜨나? | ☐ |
| CP-2 | **인테이크 질문 + 준비중** | 홈→눈썹/피부 질문 분기? "방법/제품" 끝에 셀피 CTA? 수염=준비중 비활성? | ☐ |
| CP-3 | 셀피 → 분석 | 사진 올리면 분석 연출 후 결과 나오나? 인테이크→셀피 전환 기록되나? | ☐ |
| CP-4 | 재촬영(저신뢰) | 어두운/흐린 사진 → 재촬영 유도? S-Reject(얼굴 안보임) 분기? | ☐ |
| CP-5 | 눈썹 추천 | 눈썹 밴드 + 제품 1+1+더보기 + 구매링크? | ☐ |
| CP-6a | **트러블 자가보고** | 분석 후 "트러블 얼마나?" 1문항 뜨나? 없음/한두~일곱여덟개/넓게 3선택? "진단 아님" 노출? | ☐ |
| CP-6 | **피부 추천(B-full)** | 5단계 세로 스텝, 펼치면 단계별 제품? `severe`→피부과 카드? `mild`→BHA 추천? owned 단계 "보유중" 표시? | ☐ |
| CP-7 | **내 루틴 입력 머지** | "이미 쓰는 거" 체크 → 그 단계가 추천 대신 "보유중"으로 바뀌나? skip 가능? | ☐ |
| CP-8 | 눈썹 가이드 | 이미지+텍스트 단계? (이미지 폴백 시 텍스트만) | ☐ |
| CP-9 | **구매→재방문 픽업** | 구매링크 클릭 후 다시 들어오면 홈에 "주문했어?" 카드? "응" 누르면 "배송 왔어?"로? "왔어"→퀘스트 진입? | ☐ |
| CP-10 | 비포/애프터 | 재촬영 같은조명 → before/after? 다른조명 → 보류(Hold)? | ☐ |
| CP-11 | 게이미피케이션 | 퀘스트/배송확인 시 XP 토스트? 기록탭에 레벨/카드/점수추이? | ☐ |
| CP-12 | 관측성 | supabase에서 `match_reason`·`prompt_version`·`intake.converted_to_selfie`·`product_action` 보이나? | ☐ |

---

## 10. 디자인 시스템 (레퍼런스: 올영 MEN'S EDIT, 비그룸)

레퍼런스에서 가져온 것: 다크 네이비 베이스, 카드형 그리드, 하단 탭, "복잡한 거 싫은 남자" 카피 톤.
**방향: refined minimalism (차분·고급·남성). 마키시멀리즘 금지.**

### 컬러 토큰 (CSS variables)
```css
:root{
  --bg:#0E1217;            /* 베이스 다크 네이비 */
  --surface:#161C24;       /* 카드 표면 */
  --surface-2:#1E2630;     /* 카드 호버/상단 */
  --line:#2A3340;          /* 보더 */
  --text:#F2F4F7;          /* 본문 오프화이트 */
  --text-dim:#9AA6B2;      /* 보조 텍스트 */
  --accent:#C9A86A;        /* 베이지 골드 — 핵심 액센트(밴드·CTA 강조) */
  --accent-soft:#3A4250;   /* 소프트 음영(마커·중립 강조) */
  --ok:#7FA68A;            /* '관리 됨' 차분한 세이지 (초록 아님, 신호등 금지) */
  --warn:#C9A86A;          /* '관리 필요'도 베이지 — 비난 톤 회피(#4) */
  --radius:16px;
  --radius-sm:10px;
}
```
> **빨강 절대 금지**(신호등 금지, 엔진 #4). "관리 필요"는 경고색이 아니라 베이지로 — "다음 단계가 있다"는 긍정 프레임.

### 타이포
- 헤드라인: 묵직한 산세리프 (예: Pretendard / 폴백 시스템). 한국어 가독 + 남성적 무게.
- 본문: 동일 패밀리 regular, 충분한 행간(1.6).
- 숫자(점수 추이): tabular-nums.

### 레이아웃
- 모바일 우선, max-width 420px 중앙 정렬(웹에서도 모바일 폭).
- 하단 고정 3탭: 홈 / 기록 / 프로필.
- 카드: `--surface` 배경, `--line` 1px 보더, `--radius`, 그림자 약하게.

### 컴포넌트 규칙
- **밴드 칩**: 둥근 pill, 배경 `--accent-soft`, 텍스트 `--accent`. "관리 필요"/"관리 됨".
- **인테이크 질문 카드**: 축(눈썹/피부)별 큰 탭 카드 + 3선택지. 수염 카드는 비활성(dim + "준비중").
- **셀피 CTA(funnel)**: method/products 화면 하단 고정 — `--accent` 풀 CTA. "내 상태 한번 볼까? 📸".
- **제품 카드**: 썸네일 없으면 카테고리 아이콘 + 제품명 + 가격밴드 + 판매처 + "구매하러 가기"(링크아웃, 외부 아이콘).
- **피부 스텝(B-full)**: 세로 accordion. 번호 배지(1~5) + 단계명 + 펼침. 펼치면 T1/T2/더보기. state별: recommend=제품 / owned="보유중 ✓" / medical=피부과 카드.
- **루틴 머지 토글**: 결과 상단 "이미 쓰는 게 있어요"(접힘 기본, skip 가능). 5슬롯 체크.
- **재방문 픽업 카드**: 홈 상단, `--surface-2`, 양자택일 버튼([응]/[아직]). "아직"도 중립 톤.
- **XP/레벨**: 가는 프로그레스 바, `--accent` 채움. 레벨업 토스트는 페이드+살짝 스케일(과하지 않게).
- **로딩(분석중)**: 빈 스피너 금지 — 단계 카피 순차("조명 보정 → 눈썹 라인 → 피부 균일도 → 추천 고르는 중"). 엔진 문서 F2와 일치.

### 카피 톤
- "복잡한 거 싫지? 사진 한 장이면 돼." 류의 담백·직설.
- 평가어/외모점수어 금지(#1/#3), "진단" 금지(#8). "관리 포인트" "함께 볼 영역" 사용.
- 픽업 카드·재촬영·"아직" 응답: 압박·비난 0(#4).

---

## 11. 빌드 순서 (6/5→6/9) — 의존성 정렬

> 새 흐름(인테이크→셀피→결과→구매→픽업)을 기존 스캔 파이프라인 위에 얹는 순서. **선행이 후행을 막지 않게** 정렬했다.

| 날짜 | 작업 | CP |
|---|---|---|
| D1(6/5) | 백엔드=Supabase 연결 교체(§1.1), 카탈로그+신규 2테이블 DB 투입(§2), 무료티어 env(§1.2), 3탭 셸+카카오(§4) | CP-1 |
| D2(6/6) | **인테이크 질문+준비중+셀피 CTA**(§3), 셀피→분석 연결, 인테이크 conversion 마킹 | CP-2,3,4 |
| D3(6/7) | 눈썹 결과+추천(기존 재사용), **피부 B-full 결과 화면**(§5,7) + **트러블 자가보고 화면**(§5.5) + **루틴 머지 토글**(§5.4) + 눈썹 가이드 | CP-5,6a,6,7,8 |
| D4(6/8) | **구매→재방문 픽업 루프**(§6), 게이미피케이션 노출(§8), 비포/애프터, 디자인 적용(§10), 레드팀, 관측성 확인 | CP-9,10,11,12 |
| 6/9 | 웹 배포 → 유저 인터뷰 3명/일 | — |

**병렬(코드 빌드와 동시 진행):**
- mj가 `skin_step_mapping.py` 작성 — **D3 전 필요**(`trouble_level` + `owned_categories` 파라미터 포함된 v2.1 시그니처로, §5.1 4층 구조 가이드 참고).
- 눈썹 가이드 이미지 조달 — D3 전, 폴백 텍스트.

**의존성 주의:**
- §6 픽업 루프(D4)는 §2.3 `user_product_actions` 테이블(D1) + §3 링크클릭 적재(D2)에 의존 → D1·D2가 먼저면 D4 안 막힘. ✓
- §5.4 루틴 머지(D3)는 `users.skin_routine_owned` 컬럼(D1)에 의존 → D1에 컬럼 같이 생성. ✓
- 인테이크 conversion(D2)은 `/api/scan`의 `intake_id`(엔진 계약 기존)에만 의존 → 엔진 무수정. ✓

**stage 게이트**: 6/9~ 인터뷰에서 재미/유용 NPS + 행동완료율 + **인테이크→셀피 전환율(`converted_to_selfie`)** + **구매확인율(`purchase_confirmed`)** 살아있을 때만 다음 확장. 죽으면 멈추고 피벗.

---

## 12. 버전 변경 요약 (mj 빠른 확인용)

| 항목 | v1 | v2 | v2.1 |
|---|---|---|---|
| 백엔드 스택 | **공백**(추측 위험) | FastAPI+SQLAlchemy+**Supabase 명시**, 키 분리 | (유지) |
| 인테이크 질문 화면 | 없음(셀피만) | **§3 추가** — 3입구, 항상 셀피 funnel | (유지) |
| "준비중" 카드 | 없음 | **§3.1** 수염/구렛나루 비활성 | (유지) |
| 구매→배송 루프 | purchase_url만 | **§6 추가** — 재방문 픽업(푸시 6/19 백로그) | (유지) |
| 구매 상태 저장 | 자리 없음 | **§2.3 `user_product_actions`** 신규 | (유지) |
| 이미 쓰는 제품 매핑 | 없음 | **§5.4 루틴 머지** — owned 슬롯, skip | (유지) |
| SkinStep | category/order/product | **+`state`(recommend/owned/medical)** | (유지) |
| **트러블 판정 입력** | — | 엔진 `skin_obs` 텍스트 해석 | **자가보고 `trouble_level`**(§5.5), obs는 표시용만 |
| **map_skin_steps 시그니처** | — | `(score, obs, lighting_ok, owned)` | **`(score, trouble_level, owned)`**(§5.1) |
| **BHA mild 범위** | — | "한두 개" | **"한두 개 ~ 일곱여덟 개"**(§2.1) |
| ScanRequest | — | — | **+`trouble_self_report`**(§5.5), 엔진엔 미전달 |
| CP 체크포인트 | 9개 | 12개 | **13개**(자가보고 CP-6a 추가) |

---

*기준 2026-06-05. 엔진 계약(`ENGINE_INTEGRATION_BUILD.md`)·카탈로그(`newlook_product_scoring.xlsx`)와 충돌 시 그쪽 우선. 본 v2.1은 v2를 대체한다.*
