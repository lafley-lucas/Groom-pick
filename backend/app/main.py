"""FastAPI bootstrap for the NewLook service.

What exists here:
  * GET  /api/health                  liveness probe.
  * POST /api/session, /api/intake…   onboarding (STAGE 2 step ③, §9-A).
  * POST /api/scan                    real scan: engine call -> §9.1 branch -> persist.
  * Global handlers mapping the engine's EngineError subclasses -> HTTP responses.

A5 / constraint #9: image base64 is never logged, never put in an error response,
never persisted. Error payloads carry only safe metadata (error code, raw_excerpt
which the engine already truncates to <=300 chars and which contains model text, not
the image). The image variable goes out of scope right after the engine call.
"""

from __future__ import annotations

import logging
import re
from contextlib import asynccontextmanager
from typing import AsyncIterator

from typing import Literal, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.db import get_session
from app.engine_gateway import (
    ResponseParseError,
    SchemaValidationError,
    VisionCallError,
    analyze_selfie,
)
from app.guards.audit import audit_guard_config
from app.guards.cost import CostTracker
from app.guards.deps import (
    enforce_cost_cap,
    enforce_rate_limit,
    enforce_write_rate_limit,
    verify_captcha,
)
from app.models._mixins import utcnow
from app.observability import init_sentry
from app.models.progress import CHECKIN_TYPES
from app.models.rewards import AwardedReward, CollectionCard
from app.models.scan import Scan
from app.models.share import ShareCard
from app.models.user import ENTRY_CHOICES, ENTRY_MODES, ENTRY_PATHS, Intake, User
from app.services.intake import (
    Q1_CONCERNS,
    Q2_ROUTINES,
    Q3_TIMES,
    infer_axis,
    used_safety_net,
)
from app.models.catalog import Product, Recommendation
from app.models.guide import Guide, GuideStep
from app.models.notify import NOTIFIABLE_AXES, AxisNotifyRequest
from app.models.product_action import (
    ACTION_AXES,
    PRODUCT_ACTIONS,
    SURVEY_INSTRUMENTS,
    UserProductAction,
)
from app.models.quest import Quest
from app.models.taxonomy import Axis
from app.services.analytics import log_event
from app.services.before_after import BeforeAfter, build_before_after
from app.services.fun import (
    CARD_FIRST_EYEBROW_QUEST,
    CARD_FIRST_ROUTINE,
    CARD_FIRST_SCAN,
    COLLECTION_CARD_CODES,
    evaluate_rewards,
    grant_collection_card,
)
from app.services.levels import level_name
from app.services.progress import (
    XP_PER_DELIVERY_CONFIRM,
    XP_PER_PURCHASE_CONFIRM,
    XP_PER_QUEST,
    ProgressConflict,
    ProgressService,
    level_progress,
)
from app.services.product_rank import rank_products
from app.services.quest_gen import _completed_axes, generate_first_quest, next_locked_axis
from app.services.recommendation import categories_for
from app.services.scan_branch import BRANCH_RESCAN_VALID, decide_branch
from app.services.scan_persist import persist_scan
from app.services.skin_step_mapping import (
    SKIN_CATEGORIES,
    SKIN_STEP_TIME,
    SkinPlan,
    map_skin_steps,
)
from app.services.skin_type import judge_skin_type, type_boost
from app.services.baumann import score_baumann, BaumannProfile
from app.services.baumann_engine import ScoreResult, load_instrument, score, score_v2
from app.services.baumann_full_payload import build_full_report
from app.services.baumann_quick_v2 import score_quick_v2
from app.services.baumann_routine import resolve_routine
from app.services.slot_routine import (
    resolve_base_slots, resolve_addon_slots, compose_routine_slots,
    slot_label, slot_time, effect_tags_for_poles, derive_dehydrated_64,
    derive_dehydrated_64_v2,
)
from app.services.slot_product_rank import rank_slot_products
from app.services.share import build_share_payload, sign_payload, verify_token
from app.services.supabase_auth import AuthNotConfigured
from app.services.supabase_auth import verify_token as verify_auth_token
from newlook_engine.types import band_for_score

logger = logging.getLogger("newlook_service")


# Environments that are ALLOWED to boot with insecure guard config (warn only). Anything
# NOT in this set — "production", "prod", "staging", a typo like "Producton", a blank value,
# or an unset ENVIRONMENT that someone overrode to "" — fails closed. Secure-by-default:
# the old `== "production"` check was case-sensitive and exact, so "Production"/"PROD"/
# "staging"/a typo all slipped through with only a warning (the redteam financial-DoS gap).
_DEV_LIKE_ENVIRONMENTS = {"dev", "development", "local", "test", "ci"}


def _run_guard_config_audit(settings: Settings) -> None:
    """Fail-closed unless environment is explicitly dev/test, if any guard is misconfigured.

    A5/PIPA: only the violated SETTING NAMES are logged/raised — never the salt value,
    a captcha token, or any image. Called from the startup lifespan below.
    """
    violations = audit_guard_config(settings)
    if not violations:
        return

    names = ", ".join(violations)
    env_norm = (settings.environment or "").strip().lower()
    if env_norm not in _DEV_LIKE_ENVIRONMENTS:
        # Refuse to boot: a public IP salt and/or noop captcha outside an explicit dev/test
        # env are the exact silent gaps this harness exists to stop. Names only, no values.
        raise RuntimeError(
            f"guard-config audit failed (environment={settings.environment!r}); refusing to "
            f"start. Misconfigured guard settings: {names}. Set a unique RATELIMIT_IP_SALT and "
            "a real CAPTCHA_PROVIDER before deploying, or set ENVIRONMENT=dev for local work."
        )
    # dev/test: do not block, but make the gap loud instead of silent.
    logger.warning(
        "GUARD-CONFIG AUDIT (environment=%s): insecure guard settings in use: %s. "
        "These would BLOCK startup in any non-dev/test environment.",
        settings.environment,
        names,
    )


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    # Startup: audit infra-guard config (redteam fail-closed harness). Skipped when
    # guards_enabled is False (audit returns no violations in that case).
    _run_guard_config_audit(get_settings())
    yield
    # No shutdown work.

# Engine media-type contract: image/jpeg | image/png | image/webp.
_ALLOWED_MEDIA_TYPES = {"image/jpeg", "image/png", "image/webp"}
_MAX_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB hard cap (basic abuse guard, B4 stub)


class ScanRequest(BaseModel):
    """Request body for POST /api/scan (STAGE 2 step ④).

    The image is base64 (no data: prefix). #9/A5: it lives only in this request body, is
    passed straight to the engine, and is never logged, echoed, or persisted. `intake_id`
    optionally links the scan to the questionnaire path the user came from (gate ②).
    """

    image: str = Field(min_length=1, description="base64-encoded selfie, no data: prefix")
    media_type: str = Field(description="image/jpeg | image/png | image/webp")
    intake_id: Optional[str] = Field(default=None, description="optional originating intake")
    # v2.1 §5.5: 트러블 자가보고(none|mild|severe). 엔진(analyze_selfie)엔 전달 안 됨 — 서버
    # map_skin_steps 입력 + 관측성 영속에만 쓰인다(진단 아님, 유저 본인 선택 → #8 우회).
    trouble_self_report: Optional[Literal["none", "mild", "severe"]] = Field(default=None)


# --- Onboarding schemas (STAGE 2 step ③, §9-A). All enums are server-side whitelists;
#     no free text from the questionnaire ever reaches the engine/LLM (B2). ---


class EntrySelectRequest(BaseModel):
    """POST /api/session body. S-Mode entry choice + (optional) method choice.

    entry_mode: "unsure" (손 잡고) | "browse" (골라서 볼래). entry_path is set on the
    second screen (셀카/문진); it may arrive in a later call, hence optional here.
    """

    entry_mode: Literal["unsure", "browse"]
    entry_path: Optional[Literal["selfie", "intake"]] = None


class IntakeCreateRequest(BaseModel):
    """POST /api/intake body. Two shapes converge here:

    1) 축-먼저 퍼널 (핸드오프 §3, 현행): {axis, entry_choice}. 유저가 축을 직접 고름.
    2) 레거시 Q1/Q2/Q3 문진: q1_concern → infer_axis() (하위호환 — 새 프론트는 미사용).

    Every field is a closed enum (Literal) so free text / injected prompts are rejected with
    422; nothing free-form is ever persisted or inferred on (B2). The validator requires
    EITHER `axis` (+entry_choice) OR the full q1/q2/q3 legacy triple — never a half-filled body.
    """

    # 축-먼저 퍼널 (현행)
    axis: Optional[Literal["eyebrow", "skin"]] = None
    entry_choice: Optional[Literal["method", "products", "selfie"]] = None
    # 레거시 문진 (하위호환)
    q1_concern: Optional[Literal["skin", "eyebrow", "sideburn_shave", "unsure"]] = None
    q2_routine: Optional[Literal["none", "basic", "some"]] = None
    q3_time: Optional[Literal["1_2min", "5min", "10min_plus"]] = None

    @model_validator(mode="after")
    def _require_one_complete_shape(self) -> "IntakeCreateRequest":
        if self.axis is not None:
            if self.entry_choice is None:
                raise ValueError("entry_choice is required when axis is given")
        elif self.q1_concern is not None:
            # legacy contract: q1 alone is not enough — q2/q3 must accompany it.
            if self.q2_routine is None or self.q3_time is None:
                raise ValueError("q2_routine and q3_time are required with q1_concern")
        else:
            raise ValueError("provide either axis (axis-first funnel) or q1_concern (legacy)")
        return self


class IntakeResponse(BaseModel):
    id: str
    inferred_axis: str
    converted_to_selfie: bool
    # Key the frontend uses to pick framing copy (e.g. eyebrow safety-net message).
    bridge_copy_key: str
    # 축-먼저 퍼널의 입구(method|products|selfie). 레거시 q-경로면 None.
    entry_choice: Optional[str] = None


class SkinRoutineRequest(BaseModel):
    """POST /api/skin-routine — 유저가 '이미 쓰는' 피부 단계(루틴 머지, §5.4).

    owned는 SKIN_CATEGORIES의 부분집합만 허용(그 외/free text/injection은 422). 임의 JSON 저장 금지.
    """

    owned: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def _validate_owned(self) -> "SkinRoutineRequest":
        unknown = [c for c in self.owned if c not in SKIN_CATEGORIES]
        if unknown:
            raise ValueError(f"unknown skin category: {unknown}")
        return self


class SkinTypeRequest(BaseModel):
    """POST /api/skin-type — 피부타입 자가 설문 3문항(핸드오프 copy_skintype B2).

    보기 코드(닫힌 집합)만 받는다 — 자유 텍스트/임의 JSON은 422. 판정은 서버가 권위
    (B3 결정론, 2차 LLM 금지 B2): 클라는 코드만 보내고 계산하지 않는다.
    """

    q1: Literal["A", "B", "C", "D"] = Field(description="유분 baseline (무도포 30분)")
    q2: Literal["A", "B", "C"] = Field(description="당김·각질 (건성 강도)")
    q3: Literal["A", "B", "C"] = Field(description="민감 (별도 flag)")


class BaumannRequest(BaseModel):
    """POST /api/skin-report — 바우만 빠른 진단 12문항(2026-06-16 spec). 그루밍 2문항(brow/hair)은
    프론트 sessionStorage 전용이라 서버로 오지 않는다. 보기 코드(닫힌 집합)만 — 자유 텍스트 422.
    """

    q1: Literal["whole_oily", "tzone_only", "neutral", "dry"]
    q2: Literal["yes", "no", "unsure"]
    q3: Literal["often", "some", "none"]
    q4: Literal["often", "some", "none"]
    q5: Literal["often", "some", "none"]
    q6: Literal["yes", "some", "none"]
    q7: Literal["long", "some", "short"]
    q8: Literal["yes", "mid", "indoor"]
    q9: Literal["u20", "30s", "40s", "50p"]
    q10: Literal["none", "mild", "severe"]
    q11: Literal["electric", "wet", "none"]
    q12: Literal["no_sticky", "any", "rich"]


class FullReportAnswer(BaseModel):
    """설문 답 1건. v1(64)은 option_id만, v2 리커트는 value(raw 1~5)만 온다.

    F-2: 클라는 raw만 전송 — 역채점 반전·합산·품질 판정 전부 서버(score_v2).
    형식-답 정합(리커트=value 필수 등)은 엔진 검증이 ValueError→422로 잡는다.
    """
    question_id: str
    option_id: Optional[str] = None   # 선지형(categorical)
    value: Optional[int] = Field(default=None, ge=1, le=5)  # 리커트(likert5) raw


class ReportMeta(BaseModel):
    """speeding 품질 체크(64문항 <90s → confidence low)용 클라 측정치. 조작 가능하지만
    악용해봐야 자기 결과의 confidence만 낮아진다 — 신뢰 경계 밖 데이터로만 취급."""
    duration_sec: Optional[float] = Field(default=None, ge=0)


class FullReportRequest(BaseModel):
    """POST /api/skin-report-full — instrument 기반 채점(spec §3.3 + 리커트 v2 §5).

    보기 코드/raw value(닫힌 집합·범위)만. 채점·분기는 서버 권위(baumann_engine).
    v2 2종이 정식 경로 — v1(baumann_male_64)은 구버전 클라 호환용으로만 유지(소프트 클로즈).
    """
    instrument_id: Literal["baumann_male_64", "baumann_male_64_v2", "quick_male_12_v2"]
    answers: list[FullReportAnswer]
    meta: Optional[ReportMeta] = None


class CheckinRequest(BaseModel):
    """POST /api/checkin body — which daily routine action the user is logging.

    `type` is validated against CHECKIN_TYPES in the handler (not a Literal here so the model
    constants stay the single source of truth; an unknown type -> 400). NO score, NO image,
    NO free text ever reaches this route — only a closed-set action code.
    """

    type: str = Field(description="one of CHECKIN_TYPES (wash | toner | ...)")


class ShareRequest(BaseModel):
    """POST /api/share body (STAGE 2 step ⑧). Mint a before/after improvement card.

    Only `scan_id` is taken from the client — everything on the card is derived server-side
    from that scan + the user's prior scan (the client can't inject a fabricated delta). #9/A5:
    no image here; the scan was process-and-discard and only its derived columns are read.
    """

    scan_id: str = Field(min_length=1, description="the scan to anchor the improvement card on")


class FeedbackRequest(BaseModel):
    """POST /api/feedback body (STAGE 2 step ⑨, C1). Both flags optional → partial
    feedback is allowed (a user may rate only the observations, or only the score).

    C1: felt_score_ok and felt_obs_ok stay TWO SEPARATE booleans — they are never
    collapsed into one. felt_obs_ok is the primary gate signal; felt_score_ok is known to
    be polluted by "score 불만" and is kept separate for that reason. NO free text, NO
    image, NO score is accepted here.
    """

    scan_id: str = Field(min_length=1, description="the scan being rated")
    felt_score_ok: Optional[bool] = Field(default=None)
    felt_obs_ok: Optional[bool] = Field(default=None)


class NpsRequest(BaseModel):
    """POST /api/nps body (STAGE 2 step ⑨, M1). The D7 "재미있다" signal — a single bounded
    integer rating. No PII, no free text; just a 0–10 score validated in the handler."""

    rating: int = Field(description="fun rating, bounded 0–10 (validated in handler)")


class ProductActionRequest(BaseModel):
    """POST /api/product-action body (핸드오프 v2.1 §6.3) — 구매 루프 한 이벤트.

    action/axis는 핸들러에서 닫힌 집합(PRODUCT_ACTIONS / ACTION_AXES)으로 검증 → 그 외는 400
    (모델 상수가 단일 출처로 남도록 Literal 대신 핸들러 검증). product_id는 실재해야 함(404).
    scan_id는 선택(셀피 전 구매면 없음). 비전 호출·이미지·점수·자유 텍스트 0 (A5/#9).
    """

    product_id: str = Field(min_length=1, description="products.id (실재해야 함)")
    action: str = Field(description="one of PRODUCT_ACTIONS")
    axis: str = Field(description="one of ACTION_AXES (eyebrow|skin)")
    scan_id: Optional[str] = Field(default=None, description="귀속 스캔(선택)")
    instrument_id: Optional[str] = Field(
        default=None, description="설문 결과 화면발 클릭 귀속(CP-8) — SURVEY_INSTRUMENTS 외는 null")


class ReportFeedbackRequest(BaseModel):
    """POST /api/report-feedback — 타입 리포트 마이크로 피드백('내 피부랑 맞나요?' 👍/👎).

    자유 텍스트 0 — bool + 닫힌 집합 instrument_id만. analytics_events로만 적재(테이블 신설 없음).
    """
    instrument_id: str = Field(min_length=1)
    helpful: bool


class AuthLinkRequest(BaseModel):
    """POST /api/auth/link — 카카오(Supabase) 로그인 후 access_token으로 계정 연결.

    access_token 은 Supabase로 검증만 하고 버린다(저장/로깅 0, A5). 검증되면 이 기기 유저에
    Supabase user id를 도장찍어 익명 진행을 계정에 귀속한다.
    """

    access_token: str = Field(min_length=10, description="Supabase access token (JWT)")


_NPS_MIN, _NPS_MAX = 0, 10


# A device id is the frontend's 32-char hex UUID (device.ts), but we accept any opaque
# token within these bounds so legit clients/tests stay valid. Bounding it (1) matches the
# users.device_id String(64) column so an oversized value can't blow up as a Postgres
# "value too long" 500, and (2) stops a bot from polluting the DB / rate-limit key space
# with megabyte-long or garbage subjects. Charset is URL-safe-ish; no spaces/control chars.
_DEVICE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def _require_device_id(x_device_id: str | None = Header(default=None)) -> str:
    """Resolve the anonymous session identity from the X-Device-Id header.

    v0 has no auth/age gate (decision #2): the device id IS the session. Missing/blank
    header -> 400 (these onboarding routes need a stable subject to attach the Intake to,
    unlike the lenient rate-limit path). A malformed/oversized value -> 400 (bounded to the
    String(64) column + a safe charset). The value is opaque and never logged.
    """
    if not x_device_id or not x_device_id.strip():
        raise HTTPException(status_code=400, detail={"error": "missing_device_id"})
    device_id = x_device_id.strip()
    if not _DEVICE_ID_RE.match(device_id):
        raise HTTPException(status_code=400, detail={"error": "invalid_device_id"})
    return device_id


def _upsert_user(session: Session, device_id: str) -> User:
    """Find-or-create the anonymous User for this device id. Idempotent."""
    user = session.scalar(select(User).where(User.device_id == device_id))
    if user is None:
        user = User(device_id=device_id)
        session.add(user)
        session.flush()
    return user


def _resolve_intake(
    session: Session, user: User, intake_id: Optional[str]
) -> Optional[Intake]:
    """Find the questionnaire row that should route this user's first quest (F4.2).

    Device-scoped: an explicit `intake_id` resolves ONLY when it belongs to this user (else
    it is ignored — a client cannot route off another device's intake). With no usable id we
    fall back to the user's most recent intake. Selfie-only users have none -> None (the quest
    generator then uses the score/eyebrow default). Read-only.
    """
    if intake_id:
        owned = session.scalar(
            select(Intake).where(Intake.id == intake_id, Intake.user_id == user.id)
        )
        if owned is not None:
            return owned
    return session.scalar(
        select(Intake)
        .where(Intake.user_id == user.id)
        .order_by(Intake.created_at.desc())
    )


def _before_after_payload(ba: BeforeAfter) -> dict:
    """Serialize the §6 before/after delta for the S-Rescan-Valid screen.

    BAND LABELS + a coarse direction ONLY. We deliberately DROP score_before/score_after
    here: raw scores belong only on the (score-allowed) /progress surface (M5/§6.3), never
    in the result-screen payload. `improvement`/`any_improvement` gate the UI celebration,
    and `comparable` (C2) tells the UI whether a true before/after may be claimed at all.
    #4: a "down"/"same" direction is carried as a neutral fact; the UI reframes it as
    "유지/보류" and never blames.
    """
    return {
        "comparable": ba.comparable,
        "any_improvement": ba.any_improvement,
        # 애프터 '관리 완료'(관대/상대 기준) — 변화 체감용. 어느 축이든 완료면 긍정 헤드라인 트리거.
        "any_managed": any(d.managed for d in ba.axes),
        "axes": [
            {
                "axis": d.axis,
                "band_before": d.band_before,
                "band_after": d.band_after,
                "direction": d.direction,  # "up" | "same" | "down"
                "improvement": d.improvement,
                "managed": d.managed,  # 재촬영 '관리 완료' 판정(eyebrow>=65 / skin>=before-5)
                # NOTE: score_before/score_after are intentionally NOT serialized (M5/§6.3).
            }
            for d in ba.axes
        ],
    }


def _scan_response(outcome, decision, before_after: Optional[BeforeAfter] = None) -> dict:
    """Serialize the scan outcome + §9.1 branch for the client.

    #1/#3/#8: only the groomed-state band label keys + the engine's additive
    observation/quest text are exposed — no appearance/looks/bone-structure verdict and no
    "diagnosis" wording. The absolute `overall_score` is included for the (score-allowed)
    /progress surface, but `suppress_score` tells the result screen not to headline it (M5).
    For S-Reject `axes` is empty and there is no score.

    `before_after` is attached ONLY on S-Rescan-Valid (step ⑥). Other branches omit the key
    entirely (the client treats it as optional). It carries band-label transitions, never
    raw scores (M5/§6.3).
    """
    payload = {
        "branch": decision.branch,
        "suppress_score": decision.suppress_score,
        "prompt_version": outcome.prompt_version,
        "model": outcome.model,
        "is_face_visible": outcome.result.is_face_visible,
        "overall_score": decision.overall_score,
        "overall_band_label_key": decision.overall_band_label_key,
        "overall_note": decision.overall_note,
        "axes": [
            {
                "axis": a.axis,
                "score": a.score,
                "band_label_key": a.band_label_key,
                "observations": a.observations,
                "quest": a.quest,
            }
            for a in decision.axes
        ],
    }
    if before_after is not None:
        payload["before_after"] = _before_after_payload(before_after)
    return payload


def get_owned_categories(user: User) -> list[str]:
    """루틴 머지(§5.4): 유저가 '이미 쓰는' 피부 단계. SKIN_CATEGORIES로 화이트리스트 필터
    (저장값이 깨졌거나 알 수 없는 카테고리는 조용히 버린다 — 방어)."""
    raw = user.skin_routine_owned or []
    if not isinstance(raw, list):
        return []
    return [c for c in SKIN_CATEGORIES if c in set(raw)]


def _compute_pickup(session: Session, user: User) -> Optional[dict]:
    """재방문 픽업 카드 1개 계산(핸드오프 §6.2) — 없으면 None.

    user_product_actions를 제품별로 묶어 '미완결' 단계를 찾는다(append-only 이벤트):
      * delivery_confirmed 있음 → 완결(카드 없음)
      * purchase_confirmed 있음 → stage="delivery" ("제품 왔어?")
      * link_clicked 있음 → stage="purchase" ("주문했어?")
      * skipped 있음 → 조용히 제외(#4 비난 0)
    후보가 여럿이면 가장 최근 액션 제품 하나만 노출(홈 상단 1장). 비난 톤 0, 푸시 0(§6.2).
    """
    rows = list(
        session.scalars(
            select(UserProductAction)
            .where(UserProductAction.user_id == user.id)
            .order_by(UserProductAction.created_at.desc())
        )
    )
    # 제품별 집계(rows는 최신순 → 첫 등장이 가장 최근 액션).
    by_product: dict[str, dict] = {}
    for r in rows:
        agg = by_product.setdefault(
            r.product_id, {"actions": set(), "latest": r.created_at, "axis": r.axis}
        )
        agg["actions"].add(r.action)

    best: Optional[dict] = None
    for product_id, agg in by_product.items():
        actions = agg["actions"]
        if "skipped" in actions or "delivery_confirmed" in actions:
            continue  # 완결/스킵 → 카드 없음
        if "purchase_confirmed" in actions:
            stage = "delivery"
        elif "link_clicked" in actions:
            stage = "purchase"
        else:
            continue
        if best is None or agg["latest"] > best["latest"]:
            best = {"product_id": product_id, "stage": stage, "axis": agg["axis"], "latest": agg["latest"]}

    if best is None:
        return None
    product = session.get(Product, best["product_id"])
    if product is None:  # 제품이 삭제됐으면 카드도 없음(방어)
        return None
    # 카피는 프론트(copy)에서 stage로 조립 — 서버는 stage/제품명/축/확정 액션만 준다.
    confirm_action = "purchase_confirmed" if best["stage"] == "purchase" else "delivery_confirmed"
    return {
        "product_id": product.id,
        "product_name": product.name,
        "axis": best["axis"],
        "stage": best["stage"],  # "purchase" | "delivery"
        "confirm_action": confirm_action,
    }


def _resolve_product_card(session: Session, product_id: Optional[str]) -> Optional[dict]:
    """product id → 카드(없으면 None). STUB 단계(id 없음)에선 항상 None — 카탈로그는 Phase 4."""
    if not product_id:
        return None
    p = session.get(Product, product_id)
    return _product_card(p) if p is not None else None


_TIER_ORDER = {"T1": 0, "T2": 1, "T3": 2}

# 스킨 단계 카테고리(SKIN_CATEGORIES, 프론트/엔진 계약)와 제품 카탈로그 카테고리 어휘가 다르다:
# 단계는 cleansing/moisture/suncream을 쓰는데 카탈로그는 gentle_cleanser/moisturizer/sunscreen.
# 이 별칭이 없으면 _resolve_skin_products가 매칭에 실패해 클렌징·보습·선크림 단계가 전부 '준비중'으로
# 비어버린다(피부 제품이 안 뜸). soothing/spot_bha는 양쪽이 동일하므로 매핑 불필요.
_SKIN_STEP_TO_CATALOG_CATEGORY = {
    "cleansing": "gentle_cleanser",
    "moisture": "moisturizer",
    "suncream": "sunscreen",
}


def _resolve_tiered_products(
    session: Session,
    axis: str,
    category: str,
    *,
    skin_type: str | None = None,
    sensitive_flag: str | None = None,
):
    """카탈로그에서 (axis, category) 제품을 tier 순으로 → (primary, alt, rest) 카드.

    노출 슬롯은 edu_note 필수(핸드오프 §2.1 — '왜 골랐나'가 신뢰의 근거). T1→primary, T2→alt,
    나머지→더보기. 정렬 입력은 [타입 가중치(B5)→]tier→score100→name 뿐(#5: ad/sponsor 컬럼 없음).
    피부·눈썹 공용 — skin_type/sensitive_flag(자가 설문, PART B)가 없으면 기존 정렬 그대로이고,
    있으면 제형 키워드 부스트가 tier보다 먼저 선다(B5 '정렬 weight만', SKU 증설 0).
    """
    rows = list(
        session.scalars(
            select(Product).where(Product.axis == axis, Product.category == category)
        )
    )
    shown = [p for p in rows if (p.edu_note or "").strip()]
    shown.sort(
        key=lambda p: (
            -type_boost(p.name, category, skin_type or "normal", sensitive_flag or "none"),
            _TIER_ORDER.get(p.tier or "T3", 3),
            -(p.score100 or 0),
            p.name,
        )
    )
    primary = _product_card(shown[0]) if len(shown) >= 1 else None
    alt = _product_card(shown[1]) if len(shown) >= 2 else None
    rest = [_product_card(p) for p in shown[2:]]
    return primary, alt, rest


def _resolve_skin_products(
    session: Session,
    category: str,
    *,
    skin_type: str | None = None,
    sensitive_flag: str | None = None,
):
    """피부 단계 카테고리(cleansing 등)를 카탈로그 어휘(gentle_cleanser 등)로 별칭 변환 후
    tier 해석에 위임. BUG1 별칭은 여기 한 곳에 유지된다(_skin_step_payload·테스트가 의존)."""
    catalog_category = _SKIN_STEP_TO_CATALOG_CATEGORY.get(category, category)
    return _resolve_tiered_products(
        session, "skin", catalog_category, skin_type=skin_type, sensitive_flag=sensitive_flag
    )


def _skin_step_payload(
    session: Session,
    s,
    *,
    skin_type: str | None = None,
    sensitive_flag: str | None = None,
) -> dict:
    """한 SkinStep 직렬화. recommend면 제품을 채운다(map_skin_steps가 명시 id를 줬으면 우선,
    아니면 category로 카탈로그에서 자동 해석 — 설문 타입이 있으면 B5 가중 정렬).
    owned/medical은 제품 없음(§5.3)."""
    primary = alt = None
    rest: list[dict] = []
    if s.state == "recommend":
        if s.product_primary_id or s.product_alt_id or s.rest_ids:
            primary = _resolve_product_card(session, s.product_primary_id)
            alt = _resolve_product_card(session, s.product_alt_id)
            rest = [c for c in (_resolve_product_card(session, p) for p in s.rest_ids) if c]
        else:
            primary, alt, rest = _resolve_skin_products(
                session, s.category, skin_type=skin_type, sensitive_flag=sensitive_flag
            )
    return {
        "category": s.category,
        "order": s.order,
        "state": s.state,
        "time_of_day": s.time_of_day,  # 아침/저녁 칩 (both|am|pm)
        "product_primary": primary,
        "product_alt": alt,
        "rest": rest,
    }


def _skin_plan_payload(
    session: Session,
    plan: SkinPlan,
    observations: str = "",
    *,
    skin_type: str | None = None,
    sensitive_flag: str | None = None,
) -> dict:
    """SkinPlan → 결과 화면 §7 직렬화. 절대점수 비노출(M5): band 라벨만, 숫자 없음.

    observations는 엔진이 본 것(표시 전용, §5.1 — 매핑 로직엔 미사용). state별
    (recommend=제품/owned=보유중/medical=피부과) 렌더는 프론트(§5.3).
    skin_type/sensitive_flag: 유저의 자가 설문 값(있으면 제품 정렬에 B5 가중 — B1: 타입 축은
    엔진이 못 보므로 셀피 경로에서도 항상 설문이 우선).
    """
    return {
        "band": plan.band,
        "observations": observations,
        "medical_routing": plan.medical_routing,
        "steps": [
            _skin_step_payload(session, s, skin_type=skin_type, sensitive_flag=sensitive_flag)
            for s in plan.steps
        ],
    }


# 컨셉 밴드(리포트 화면용): concern_vector dim → 표시 라벨 + 레벨. 빨강 금지(#4) — 프론트가 색 결정.
_CONCERN_BAND_DIMS = [
    ("sebum", "유분"),
    ("hydration", "수분"),
    ("redness", "민감"),
    ("pigment", "색소"),
    ("wrinkle", "탄력"),
]


def _concern_bands(vector: dict[str, int]) -> list[dict]:
    """5개 표시 밴드. level: good(<33)/normal(33~66)/watch(>66). '답변 기반'은 프론트 카피."""
    out = []
    for dim, label in _CONCERN_BAND_DIMS:
        score = vector.get(dim, 0)
        level = "good" if score < 33 else "normal" if score <= 66 else "watch"
        out.append({"dim": dim, "label": label, "level": level, "score": score})
    return out


def _baumann_type_name(profile: BaumannProfile) -> str:
    """친근한 타입명(설계 카피 — 보정 가능). 4글자 코드는 화면이 따로 크게 보여준다."""
    od, sens = profile.baumann_type[0], profile.baumann_type[1]
    if profile.legacy_skin_type == "normal":
        return "균형 잡힌 중성형"
    skin_word = "지성" if od == "O" else "건성"
    sens_word = "예민" if sens == "S" else "단단"
    combo = " 복합" if profile.flags["combination"] else ""
    return f"{sens_word} {skin_word}{combo}형"


def _routine_payload(session: Session, profile: BaumannProfile) -> dict:
    """pole -> base 4슬롯(+SE-H) -> slot별 랭킹(T1/T2/rest). severe면 steps=[](§7).

    edu_note 노출 게이트 제거(§6): source_url 존재만으로 노출(랭커가 이미 보장).
    """
    if profile.safety_gate == "severe":
        return {"base": [], "addons": [], "steps": []}
    bt = profile.baumann_type
    poles = {"OD": bt[0], "SR": bt[1], "PN": bt[2], "WT": bt[3]}
    signals = {"dehydrated": profile.flags["dehydration"]}
    base = resolve_base_slots(poles)
    addon = resolve_addon_slots(poles, signals)
    ordered = compose_routine_slots(base, addon)
    steps: list[dict] = []
    for slot in ordered:
        ranked = rank_slot_products(session, slot)
        steps.append({
            "slot_id": slot,
            "category": slot_label(slot),
            "time_of_day": slot_time(slot),
            "product_primary": _product_card(ranked[0]) if ranked else None,
            "product_alt": _product_card(ranked[1]) if len(ranked) > 1 else None,
            "rest": [_product_card(p) for p in ranked[2:]],
        })
    return {"base": base, "addons": addon, "steps": steps}


def _skin_report_payload(session: Session, profile: BaumannProfile) -> dict:
    bt = profile.baumann_type
    poles = {"OD": bt[0], "SR": bt[1], "PN": bt[2], "WT": bt[3]}
    return {
        "baumann_type": profile.baumann_type,
        "type_name": _baumann_type_name(profile),
        "axes": profile.axes,
        "flags": profile.flags,
        "safety_gate": profile.safety_gate,
        "concern_bands": _concern_bands(profile.concern_vector),
        "routine": _routine_payload(session, profile),
        "effect_tags": effect_tags_for_poles(poles),
        "confidence": profile.overall_confidence,
    }


def _skin_type_payload(session: Session, skin_type: str, sensitive_flag: str) -> dict:
    """피부타입 설문 응답(PART B) — 타입/flag + 무사진 루틴 4단계(CP-SKIN-4).

    스캔의 skin.steps와 같은 카드 모양이되, 스팟 단계는 뺀다(스팟은 트러블 자가보고가
    게이트인데 이 설문은 트러블을 묻지 않는다 — §5.5와 분리). 절대점수·밴드 없음(M5):
    셀피를 안 봤으니 '상태'는 아예 말하지 않는다. 제품 정렬은 B5 타입 가중.
    """
    steps: list[dict] = []
    for cat in (c for c in SKIN_CATEGORIES if c != "spot_bha"):
        primary, alt, rest = _resolve_skin_products(
            session, cat, skin_type=skin_type, sensitive_flag=sensitive_flag
        )
        steps.append(
            {
                "category": cat,
                "time_of_day": SKIN_STEP_TIME[cat],  # 아침/저녁 칩 (both|am|pm)
                "product_primary": primary,
                "product_alt": alt,
                "rest": rest,
            }
        )
    return {"skin_type": skin_type, "sensitive_flag": sensitive_flag, "steps": steps}


def _product_card(product: Product) -> dict:
    """Serialize a recommended product for the quest screen.

    §2.1(v2.1): `price_band` is the DISPLAY price string ("₩19,810"). The real numeric
    price lives in `price_krw` (sort/filter only). Older seed rows left a coarse-band WORD
    ("budget"/"mid"/"premium") in `price_band`; that is NOT a user-facing string, so we
    derive the display from `price_krw` whenever it exists and only fall back to the raw
    `price_band` when no numeric price is stored. #5: no sponsored/ad fields exist to leak.
    `edu_note` is the 30-second "why/how" the recommendation is educational, not a push to buy.
    """
    # 가격 표시(₩): price_krw가 있으면 거기서 만든다(레거시 'mid'/'budget' 단어 누출 방지).
    price_display = f"₩{product.price_krw:,}" if product.price_krw else product.price_band
    return {
        "id": product.id,
        "name": product.name,
        "category": product.category,
        "brand": product.brand,          # v3 slot 카탈로그(없으면 None)
        "ingredients": product.ingredients,  # 핵심성분(요약)
        "price_band": price_display,  # v2.1: display price ("₩19,810")
        "source_url": product.source_url,  # link-out (#7: external link, not an embed)
        "vendor": product.vendor,  # 판매처 표시용
        "edu_note": product.edu_note,
        "is_starter": product.is_starter,
    }


def _quest_payload(session: Session, quest: Quest) -> dict:
    """Serialize an open quest: meta + inline guide steps + recommended products.

    The guide steps are our OWN GuideStep rows (#7 — first-party content, no embed). The
    recommended products come from the Recommendation rows persisted for the quest's scan +
    axis (deterministic order, #5). No absolute score is included (M5/§6.3).
    """
    axis = session.get(Axis, quest.axis_id)

    steps: list[dict] = []
    if quest.how_to_guide_id is not None:
        guide = session.get(Guide, quest.how_to_guide_id)
        if guide is not None:
            steps = [
                {"step_no": st.step_no, "title": st.title, "body": st.body}
                for st in guide.steps
            ]

    products: list[dict] = []
    if quest.scan_id is not None:
        recos = session.scalars(
            select(Recommendation)
            .where(
                Recommendation.scan_id == quest.scan_id,
                Recommendation.axis_id == quest.axis_id,
            )
            .order_by(Recommendation.rank)
        ).all()
        products = [_product_card(r.product) for r in recos]

    return {
        "id": quest.id,
        "type": quest.type,
        "status": quest.status,
        "axis": axis.code if axis is not None else None,
        "band_label_key": None,  # M5/§6.3: no band/score headline on the quest screen
        "guide_steps": steps,
        "products": products,
    }


def _locked_axes(session: Session, *, active_axis_id, user_id: Optional[str] = None) -> list[dict]:
    """Validated axes other than the active quest's axis — "다음에 도전" teasers (M5).

    Only ONE quest is active at a time; the rest show as locked cards so the beginner is
    not handed parallel commitments. Returns code + display name (no score). `completed`
    marks an axis whose quest the user already finished, so the UI shows '완료 ✓' instead of
    a generic 🔒 lock (a finished axis must not read as still-locked).
    """
    completed = _completed_axes(session, user_id) if user_id is not None else set()
    rows = session.scalars(select(Axis).where(Axis.is_validated.is_(True))).all()
    return [
        {"axis": a.code, "display_name": a.display_name, "completed": a.code in completed}
        for a in rows
        if a.id != active_axis_id
    ]


def _card_payload(card: CollectionCard) -> dict:
    """Serialize a 도감 card. #9/A5: opaque code + timestamp only — no image, no PII."""
    return {"code": card.code, "earned_at": card.earned_at.isoformat()}


def _reward_payload(reward: AwardedReward) -> dict:
    """Serialize an awarded reward. period_key is a deterministic bucket (e.g. 'streak:7'),
    never an RNG value (D4). #9/A5: no image, no PII — kind + key + timestamp only."""
    return {
        "kind": reward.kind,
        "period_key": reward.period_key,
        "awarded_at": reward.awarded_at.isoformat(),
    }


def create_app() -> FastAPI:
    settings = get_settings()
    # P0-E: DSN 이 있으면 Sentry 초기화(없으면 no-op). 미들웨어/라우트보다 먼저 — 그래야 FastAPI
    # 통합이 미처리 예외를 잡는다. A5: 이미지·base64·IP·민감 헤더는 observability 스크럽으로 미전송.
    init_sentry(settings)
    app = FastAPI(title="NewLook Service", version="0.4.0", lifespan=lifespan)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.frontend_origin],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Guard rejections raise HTTPException(detail={"error": ...}). FastAPI would wrap that
    # as {"detail": {...}}; flatten it so the contract is exactly {"error": "..."}.
    @app.exception_handler(HTTPException)
    async def _on_http_exception(_request: Request, exc: HTTPException) -> JSONResponse:
        if isinstance(exc.detail, dict) and "error" in exc.detail:
            return JSONResponse(status_code=exc.status_code, content=exc.detail)
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})

    # --- Global engine-error handlers (A5: no image, no key in any payload) ---

    @app.exception_handler(VisionCallError)
    async def _on_vision_call_error(_request: Request, exc: VisionCallError) -> JSONResponse:
        # exc message is already image-free (engine wraps as "vision call failed: <Type>").
        logger.error("engine vision call failed: %s", exc)
        return JSONResponse(status_code=502, content={"error": "vision_provider_failed"})

    @app.exception_handler(ResponseParseError)
    async def _on_parse_error(_request: Request, exc: ResponseParseError) -> JSONResponse:
        return JSONResponse(
            status_code=502,
            content={"error": "parse_failed", "raw_excerpt": exc.raw_excerpt},
        )

    @app.exception_handler(SchemaValidationError)
    async def _on_schema_error(_request: Request, exc: SchemaValidationError) -> JSONResponse:
        return JSONResponse(
            status_code=502,
            content={"error": "schema_invalid", "raw_excerpt": exc.raw_excerpt},
        )

    # --- Routes ---

    @app.get("/api/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    # --- Onboarding routes (STAGE 2 step ③, §9-A) -----------------------------
    # No vision spend happens here, so they carry no captcha/cost deps; the scan route
    # keeps those. They DO carry an IP-only write rate-limit (enforce_write_rate_limit):
    # otherwise a bot rotating the anonymous X-Device-Id could bloat User/Intake rows
    # unthrottled (redteam high gap). Everything is anonymous (device id only).

    @app.post("/api/session", dependencies=[Depends(enforce_write_rate_limit)])
    async def create_or_update_session(
        body: EntrySelectRequest,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """Record the S-Mode entry choice for an anonymous device (upsert + idempotent).

        entry_path may be omitted on the first call (S-Mode) and supplied on the second
        (method choice); a None never clears an already-recorded value.
        """
        # Defense in depth — Literal already validates, but keep the model constants the
        # single source of truth so a drift between them and the schema fails loudly.
        if body.entry_mode not in ENTRY_MODES:  # pragma: no cover - schema guards first
            raise HTTPException(status_code=422, detail={"error": "invalid_entry_mode"})
        if body.entry_path is not None and body.entry_path not in ENTRY_PATHS:
            raise HTTPException(status_code=422, detail={"error": "invalid_entry_path"})

        user = _upsert_user(session, device_id)
        user.entry_mode = body.entry_mode
        if body.entry_path is not None:
            user.entry_path = body.entry_path
        session.commit()
        return JSONResponse(
            content={
                "entry_mode": user.entry_mode,
                "entry_path": user.entry_path,
            }
        )

    @app.post("/api/intake", dependencies=[Depends(enforce_write_rate_limit)])
    async def create_intake(
        body: IntakeCreateRequest,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> IntakeResponse:
        """Create an intake session (no score, no LLM — B2).

        축-먼저 퍼널(현행): the user explicitly picked the axis + an entry door
        (method|products|selfie); both are stored and we route straight on. Legacy Q1/Q2/Q3
        (하위호환): q1 drives infer_axis(), with "unsure"/sideburn_shave falling back to the
        eyebrow safety net — always a validated axis (skin|eyebrow), never an un-validated one.
        """
        user = _upsert_user(session, device_id)

        # --- 축-먼저 퍼널 (현행) ---
        if body.axis is not None:
            # Defense in depth — Literal + model_validator already guaranteed entry_choice.
            if body.entry_choice not in ENTRY_CHOICES:  # pragma: no cover - schema guards first
                raise HTTPException(status_code=422, detail={"error": "invalid_entry_choice"})
            if user.entry_path is None:
                user.entry_path = "selfie" if body.entry_choice == "selfie" else "intake"
            intake = Intake(
                user_id=user.id,
                entry_choice=body.entry_choice,
                inferred_axis=body.axis,
            )
            session.add(intake)
            session.commit()
            return IntakeResponse(
                id=intake.id,
                inferred_axis=body.axis,
                converted_to_selfie=intake.converted_to_selfie,
                bridge_copy_key=body.axis,
                entry_choice=body.entry_choice,
            )

        # --- 레거시 Q1/Q2/Q3 (하위호환) ---
        if user.entry_path is None:
            user.entry_path = "intake"
        axis = infer_axis(body.q1_concern)
        intake = Intake(
            user_id=user.id,
            q1_concern=body.q1_concern,
            q2_routine=body.q2_routine,
            q3_time=body.q3_time,
            inferred_axis=axis,
        )
        session.add(intake)
        session.commit()
        bridge_key = "eyebrow_safety_net" if used_safety_net(body.q1_concern) else axis
        return IntakeResponse(
            id=intake.id,
            inferred_axis=axis,
            converted_to_selfie=intake.converted_to_selfie,
            bridge_copy_key=bridge_key,
            entry_choice=None,
        )

    @app.post(
        "/api/intake/{intake_id}/convert",
        dependencies=[Depends(enforce_write_rate_limit)],
    )
    async def convert_intake(
        intake_id: str,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """Mark that the questionnaire user crossed the bridge into the selfie loop.

        Scoped to the caller's device so one session cannot flip another's intake.
        Idempotent: a second call is a no-op success.
        """
        intake = session.scalar(
            select(Intake)
            .join(User, Intake.user_id == User.id)
            .where(Intake.id == intake_id, User.device_id == device_id)
        )
        if intake is None:
            raise HTTPException(status_code=404, detail={"error": "intake_not_found"})
        intake.converted_to_selfie = True
        session.commit()
        return JSONResponse(content={"id": intake.id, "converted_to_selfie": True})

    @app.get("/api/skin-routine")
    async def get_skin_routine(
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """루틴 머지(§5.4): 유저가 저장해둔 '이미 쓰는' 피부 단계 조회(없으면 빈 배열).

        Read-only — 유저 행이 없으면 생성하지 않고 빈 배열을 돌려준다(GET이 쓰기 유발 안 함).
        """
        user = session.scalar(select(User).where(User.device_id == device_id))
        owned = get_owned_categories(user) if user is not None else []
        return JSONResponse(content={"owned": owned})

    @app.post("/api/skin-routine", dependencies=[Depends(enforce_write_rate_limit)])
    async def set_skin_routine(
        body: SkinRoutineRequest,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """유저가 '이미 쓰는' 피부 단계 저장(루틴 머지). 다음 스캔부터 그 단계는 '보유중'으로 표시.

        SKIN_CATEGORIES 화이트리스트로 검증된 부분집합만 저장(임의 JSON 금지). device 스코프.
        """
        user = _upsert_user(session, device_id)
        owned = [c for c in SKIN_CATEGORIES if c in set(body.owned)]  # dedupe + canonical order
        user.skin_routine_owned = owned
        session.commit()
        return JSONResponse(content={"owned": owned})

    # --- 피부타입 자가 설문 (핸드오프 copy_skintype PART B) -----------------
    @app.get("/api/skin-type")
    async def get_skin_type(
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """저장된 피부타입 설문 결과 + 타입 가중 루틴 재조회(결과 재진입·MBTI 모먼트).

        Read-only — 유저 행이 없거나 설문 전이면 null을 돌려주고 행을 만들지 않는다
        (GET이 쓰기 유발 안 함, get_skin_routine과 동일 패턴).
        """
        user = session.scalar(select(User).where(User.device_id == device_id))
        if user is None or user.skin_type_self_report is None:
            return JSONResponse(
                content={"skin_type": None, "sensitive_flag": None, "steps": []}
            )
        return JSONResponse(
            content=_skin_type_payload(
                session, user.skin_type_self_report, user.sensitive_flag or "none"
            )
        )

    @app.post("/api/skin-type", dependencies=[Depends(enforce_write_rate_limit)])
    async def submit_skin_type(
        body: SkinTypeRequest,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """설문 3문항 판정 + 저장 + 무사진 루틴 응답(CP-SKIN-4 — 셀피 없이 타입→추천 완결).

        판정은 서버 권위·결정론(B3, 2차 LLM 금지 B2). 재설문은 덮어쓰기(타입은 변한다).
        저장값은 이후 셀피 스캔의 제품 정렬에도 가중된다(B1: 타입 축은 항상 설문 우선).
        A5: 보기 코드 3개만 — 이미지/점수/자유 텍스트 없음.
        """
        skin_type, sensitive_flag = judge_skin_type(body.q1, body.q2, body.q3)
        user = _upsert_user(session, device_id)
        user.skin_type_self_report = skin_type
        user.sensitive_flag = sensitive_flag
        log_event(
            session,
            event_type="skin_type_survey",
            user_id=user.id,
            # CP-12 관측성: 판정 결과 코드만(닫힌 집합 2개 — 답변 원문/PII 아님).
            meta={"skin_type": skin_type, "sensitive_flag": sensitive_flag},
        )
        session.commit()  # C3: 저장 + 이벤트가 한 트랜잭션으로
        return JSONResponse(content=_skin_type_payload(session, skin_type, sensitive_flag))

    # --- 바우만 빠른 진단 리포트 (2026-06-16 spec) -------------------------
    @app.post("/api/skin-report", dependencies=[Depends(enforce_write_rate_limit)])
    async def submit_skin_report(
        body: BaumannRequest,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """14문항 중 q1~q12 판정 → 리포트(타입/밴드/루틴) 응답 + users 영속.

        영속은 baumann_type + 파생 2값(skin_type_self_report/sensitive_flag) — 이후 셀피
        스캔 제품정렬·'타입 확인' 칩이 그대로 작동. 채점 권위는 서버(결정론, 2차 LLM 금지).
        A5/#9: 보기 코드만 — 이미지/점수/자유 텍스트 없음.
        """
        profile = score_baumann(body.model_dump())
        user = _upsert_user(session, device_id)
        user.baumann_type = profile.baumann_type
        # source 라벨(§6): v2 제출로 갱신된 유저가 구버전 클라로 v1 재제출해도 라벨이 어긋나지 않게.
        user.baumann_source = "quick_v1"
        user.skin_type_self_report = profile.legacy_skin_type
        user.sensitive_flag = profile.legacy_sensitive_flag
        log_event(
            session,
            event_type="baumann_report",
            user_id=user.id,
            meta={
                "baumann_type": profile.baumann_type,
                "gate": profile.safety_gate,
                "confidence": profile.overall_confidence,
            },
        )
        session.commit()
        return JSONResponse(content=_skin_report_payload(session, profile))

    @app.get("/api/skin-report")
    async def get_skin_report(
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """저장된 baumann_type 재조회(MBTI 모먼트). read-only — 행 생성 안 함.

        루틴/밴드는 원답이 없으면 재계산할 수 없으므로 baumann_type만 돌려준다(화면이 칩으로만 표시).
        """
        user = session.scalar(select(User).where(User.device_id == device_id))
        return JSONResponse(content={"baumann_type": user.baumann_type if user else None})

    @app.get("/api/instrument/{instrument_id}")
    async def get_instrument(instrument_id: str) -> JSONResponse:
        """문항 렌더용(표시 전용). 점수·types·routing 미노출 — 채점은 서버 권위."""
        try:
            inst = load_instrument(instrument_id)
        except KeyError:
            raise HTTPException(status_code=404, detail={"error": "unknown_instrument"})

        questions = []
        for q in inst["questions"]:
            item: dict = {
                # 리커트 문항은 text가 없고 statement가 본문(3요소 렌더는 아래 확장 키).
                "id": q["id"], "axis": q.get("axis"), "order": q["order"],
                "text": q.get("text") or q.get("statement", ""),
                "options": [{"id": o["id"], "label": o.get("label", "")} for o in q.get("options", [])],
            }
            # v2 리커트 확장(F-3: context/statement/anchors 전부 노출). score는 계속 미노출.
            for key in ("format", "context", "statement", "anchors"):
                if q.get(key) is not None:
                    item[key] = q[key]
            questions.append(item)

        payload: dict = {
            "id": inst["instrument"]["id"],
            "title": inst["instrument"]["title"],
            "axes": {
                ax: {"name": c["name"], "first_label": c["first_label"], "second_label": c["second_label"]}
                for ax, c in inst["axes"].items()
            },
            "questions": questions,
        }
        scale_labels = inst.get("scoring", {}).get("scale_labels")
        if scale_labels:
            payload["scale_labels"] = scale_labels
        return JSONResponse(content=payload)

    @app.post("/api/skin-report-full", dependencies=[Depends(enforce_write_rate_limit)])
    async def submit_skin_report_full(
        body: FullReportRequest,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """instrument 채점 → 피부 타입 리포트(두 트랙 공통 셰이프, §B-3). 채점 권위 서버.

        v2 2종이 정식 경로. v1(baumann_male_64)은 구버전 클라 호환 유지(소프트 클로즈) —
        신규 UI는 전부 v2로만 제출한다. 이미지·점수 입력 없음(결정론, 2차 LLM 금지).
        """
        inst = load_instrument(body.instrument_id)
        answers = [a.model_dump() for a in body.answers]
        duration = body.meta.duration_sec if body.meta else None

        if body.instrument_id == "baumann_male_64":
            # --- v1 경로(동결) ------------------------------------------------
            try:
                result = score(inst, answers)
            except ValueError as exc:
                raise HTTPException(status_code=422, detail={"error": "invalid_answers", "msg": str(exc)})

            poles = result.poles
            signals = {"dehydrated": derive_dehydrated_64(poles, answers)}
            slot_order = compose_routine_slots(resolve_base_slots(poles), resolve_addon_slots(poles, signals))
            products_by_slot: dict[str, list] = {}
            for slot in slot_order:
                ranked = rank_slot_products(session, slot)
                if ranked:
                    products_by_slot[slot] = [_product_card(ranked[0])]

            payload = build_full_report(inst, result, products_by_slot, slot_order=slot_order)
            user = _upsert_user(session, device_id)
            user.baumann_type = result.type_code
            user.baumann_source = "precision_v1"
            log_event(session, event_type="precision_report_view", user_id=user.id,
                      meta={"type_code": result.type_code, "confidence": payload["confidence"]})
            session.commit()
            return JSONResponse(content=payload)

        # --- v2 공통(리커트 혼합, §5) — 채점·게이트·품질 → 공통 리포트 셰이프 ----
        if body.instrument_id == "baumann_male_64_v2":
            try:
                result_v2 = score_v2(inst, answers, duration_sec=duration)
            except ValueError as exc:
                raise HTTPException(status_code=422, detail={"error": "invalid_answers", "msg": str(exc)})
            gate = result_v2.gate
            confidence = "low" if result_v2.quality_flags else "high"
            poles = result_v2.poles
            strengths = result_v2.strengths
            score_res = ScoreResult(axis_sums=result_v2.axis_sums, poles=poles,
                                    strengths=strengths, type_code=result_v2.type_code)
            flags: dict[str, bool] = {}
            signals = {"dehydrated": derive_dehydrated_64_v2(poles, answers)}
            source, estimate = "precision_v2", False
        else:  # quick_male_12_v2
            try:
                quick = score_quick_v2(answers, duration_sec=duration)
            except ValueError as exc:
                raise HTTPException(status_code=422, detail={"error": "invalid_answers", "msg": str(exc)})
            gate = quick.profile.safety_gate
            confidence = quick.profile.overall_confidence
            poles = quick.engine.poles
            strengths = quick.strengths
            score_res = ScoreResult(axis_sums=quick.engine.axis_sums, poles=poles,
                                    strengths=strengths, type_code=quick.profile.baumann_type)
            flags = quick.profile.flags
            signals = {"dehydrated": quick.profile.flags["dehydration"]}
            source, estimate = "quick_v2", True

        routing = resolve_routine(score_res.type_code, gate=gate, flags=flags)
        if gate == "severe":
            # F-7/CP-7: 심한 트러블 → 제품 추천 차단(두 트랙 동일). 프론트는 피부과 권유 카드만.
            slot_order, products_by_slot = [], {}
        else:
            slot_order = compose_routine_slots(resolve_base_slots(poles), resolve_addon_slots(poles, signals))
            products_by_slot = {}
            for slot in slot_order:
                ranked = rank_slot_products(session, slot)
                if ranked:
                    # §B-3-7: 카테고리당 1위 + 다른 옵션 2개(프론트 collapsible이 1위만 펼침).
                    products_by_slot[slot] = [_product_card(p) for p in ranked[:3]]

        payload = build_full_report(inst, score_res, products_by_slot, routing=routing,
                                    slot_order=slot_order, confidence=confidence,
                                    safety_gate=gate, estimate=estimate)
        user = _upsert_user(session, device_id)
        user.baumann_type = score_res.type_code
        user.baumann_source = source
        if source == "quick_v2":
            # v1 퀵과 동일하게 파생 2값 유지 — 스캔 제품정렬·'타입 확인' 칩 호환.
            user.skin_type_self_report = quick.profile.legacy_skin_type
            user.sensitive_flag = quick.profile.legacy_sensitive_flag
        log_event(session, event_type="baumann_report_v2", user_id=user.id,
                  meta={"instrument_id": body.instrument_id, "type_code": score_res.type_code,
                        "gate": gate, "confidence": confidence})
        session.commit()
        return JSONResponse(content=payload)

    # --- 구매->재방문 픽업 루프 (핸드오프 v2.1 §6, CP-9) --------------------
    @app.post("/api/product-action", dependencies=[Depends(enforce_write_rate_limit)])
    async def product_action(
        body: ProductActionRequest,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """구매 루프 한 이벤트 적재(§6.3). 멱등 — 같은 (유저,제품,액션)은 중복 적재 안 함.

        비전 호출 0, 이미지/점수/자유 텍스트 0(A5/#9). action/axis는 닫힌 집합으로 검증(그 외 400).
        product_id는 실재해야 함(404). scan_id를 줬는데 본인 스캔이 아니면 조용히 null로 떨군다(귀속만).
        """
        if body.action not in PRODUCT_ACTIONS:
            raise HTTPException(status_code=400, detail={"error": "unknown_action"})
        if body.axis not in ACTION_AXES:
            raise HTTPException(status_code=400, detail={"error": "unknown_axis"})

        user = _upsert_user(session, device_id)
        product = session.get(Product, body.product_id)
        if product is None:
            raise HTTPException(status_code=404, detail={"error": "product_not_found"})

        # 귀속 스캔: 본인 것일 때만 연결(아니면 null — 위조 귀속 방지).
        scan_id = None
        if body.scan_id:
            owned_scan = session.scalar(
                select(Scan).where(Scan.id == body.scan_id, Scan.user_id == user.id)
            )
            scan_id = owned_scan.id if owned_scan is not None else None

        # 멱등: 같은 (user, product, action)이 이미 있으면 새로 안 만든다(§2.3 UNIQUE).
        existing = session.scalar(
            select(UserProductAction).where(
                UserProductAction.user_id == user.id,
                UserProductAction.product_id == product.id,
                UserProductAction.action == body.action,
            )
        )
        # 구매 루프 마일스톤 XP(핸드오프 §8): 구매확인/배송확인은 '신규' 적재일 때만 1회 지급
        # (UNIQUE라 중복 적재가 없어 파밍 불가). link_clicked/skipped은 0 XP.
        xp_for_action = {
            "purchase_confirmed": XP_PER_PURCHASE_CONFIRM,
            "delivery_confirmed": XP_PER_DELIVERY_CONFIRM,
        }.get(body.action, 0)

        xp_awarded = 0
        leveled_up = False
        # 설문 귀속(CP-8): 닫힌 집합 밖 instrument_id는 조용히 null(위조 라벨 방지).
        instrument_id = body.instrument_id if body.instrument_id in SURVEY_INSTRUMENTS else None

        if existing is None:
            session.add(
                UserProductAction(
                    user_id=user.id,
                    product_id=product.id,
                    scan_id=scan_id,
                    action=body.action,
                    axis=body.axis,
                    instrument_id=instrument_id,
                )
            )
            # ⑨ CP-12 관측성: 구매 루프 이벤트도 analytics_events에 남긴다(scan_complete 등과 동일 패턴).
            # A5: meta는 짧은 닫힌 집합 문자열(action)만 — 점수/이미지/PII 없음.
            log_event(
                session,
                event_type="product_action",
                user_id=user.id,
                scan_id=scan_id,
                axis=body.axis,
                meta={"action": body.action},
            )
            try:
                if xp_for_action > 0:
                    level_before = user.level
                    # 같은 트랜잭션(C3): 액션행 + 이벤트 + XP를 한 번에 commit.
                    ProgressService(session).award_action_xp(
                        user, xp=xp_for_action, commit=False
                    )
                    xp_awarded = xp_for_action
                    leveled_up = user.level > level_before
                session.commit()
            except ProgressConflict:
                return JSONResponse(status_code=409, content={"error": "progress_conflict"})

        return JSONResponse(
            content={
                "recorded": body.action,
                "product_id": product.id,
                # ⑦ XP 토스트용(핸드오프 §8). 신규 구매/배송 확인일 때만 >0.
                "xp_awarded": xp_awarded,
                "total_xp": user.total_xp,
                "level": user.level,
                "level_name": level_name(user.level),
                "leveled_up": leveled_up,
            }
        )

    @app.post("/api/report-feedback", dependencies=[Depends(enforce_write_rate_limit)])
    async def report_feedback(
        body: ReportFeedbackRequest,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """타입 리포트 마이크로 피드백(§B-3-9) — analytics_events에만 적재(테이블 신설 없음).

        기존 /api/feedback은 scan_id 필수(사진 트랙 전용)라 설문 리포트엔 못 쓴다.
        자유 텍스트 0: bool + 닫힌 집합 instrument_id만(밖이면 unknown으로 뭉갬).
        """
        user = _upsert_user(session, device_id)
        iid = body.instrument_id if body.instrument_id in SURVEY_INSTRUMENTS else "unknown"
        log_event(session, event_type="report_feedback", user_id=user.id,
                  meta={"instrument_id": iid, "helpful": body.helpful})
        session.commit()
        return JSONResponse(content={"ok": True})

    @app.get("/api/home-pickup")
    async def home_pickup(
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """홈 진입 시 재방문 픽업 카드 1개 계산(§6.2) — 없으면 {"card": null}.

        Read-only — 유저 행이 없으면 생성하지 않고 null(GET이 쓰기 유발 안 함).
        """
        user = session.scalar(select(User).where(User.device_id == device_id))
        card = _compute_pickup(session, user) if user is not None else None
        return JSONResponse(content={"card": card})

    # --- 카카오 로그인 계정 연결 (Phase 2, Supabase Auth) ---------------------
    @app.post("/api/auth/link", dependencies=[Depends(enforce_write_rate_limit)])
    async def auth_link(
        body: AuthLinkRequest,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """카카오(Supabase) 로그인 후 토큰을 검증하고 이 기기 유저를 계정에 연결.

        토큰은 Supabase로 검증만 하고 버린다(A5: 저장/로깅 0). 성공 시 User.auth_user_id 도장.
        설정 미입력(키 없음) → 503, 토큰 무효/네트워크 실패 → 401. 닉네임/아바타는 표시용으로만 반환
        (DB엔 불투명 user id만 남김).
        """
        try:
            auth_user = await verify_auth_token(body.access_token)
        except AuthNotConfigured:
            raise HTTPException(status_code=503, detail={"error": "auth_not_configured"})
        if auth_user is None:
            raise HTTPException(status_code=401, detail={"error": "invalid_token"})

        user = _upsert_user(session, device_id)
        # Idempotent for the same account (re-link is a no-op), but refuse to SILENTLY
        # rebind a device that's already linked to a DIFFERENT account — that overwrite
        # would let anyone holding a device's (spoofable) X-Device-Id re-attribute its
        # progress to their own Kakao account. Switching accounts must be explicit
        # (client clears the device id first), so it can't happen by a stray re-link.
        if user.auth_user_id is not None and user.auth_user_id != auth_user.id:
            raise HTTPException(status_code=409, detail={"error": "already_linked"})
        user.auth_user_id = auth_user.id
        session.commit()
        return JSONResponse(
            content={
                "linked": True,
                "nickname": auth_user.nickname,
                "avatar_url": auth_user.avatar_url,
            }
        )

    @app.post(
        "/api/scan",
        # Guard order (B3, G5): captcha -> rate limit run as route-level dependencies
        # BEFORE the handler body / any vision call. The cost-cap pre-check + tracker is a
        # parameter dependency so the handler can record the scan AFTER a successful call.
        dependencies=[Depends(verify_captcha), Depends(enforce_rate_limit)],
    )
    async def scan(
        req: ScanRequest,
        device_id: str = Depends(_require_device_id),
        cost: CostTracker = Depends(enforce_cost_cap),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """Real scan flow (STAGE 2 step ④): engine read -> §9.1 branch -> persist.

        Flow: validate media/size -> call engine (env-driven, mock in CI) -> record cost ->
        decide first-scan / previous-scan context -> persist DERIVED data only (#9/A5: the
        image is never stored) -> §9.1 branch -> mirror the score via ProgressService when a
        face was read. Response carries the branch + band labels + axis observations/quests;
        it deliberately does NOT make the absolute score a headline (M5/§6.3).
        """
        # 사진 트랙 스위치(F-6/CP-9): off면 vision 경로 진입 자체를 차단 — Gemini 호출 0.
        if not get_settings().photo_enabled:
            return JSONResponse(status_code=503, content={"error": "photo_disabled"})

        if req.media_type not in _ALLOWED_MEDIA_TYPES:
            return JSONResponse(status_code=400, content={"error": "unsupported_media_type"})

        # Cheap size guard. We measure base64 length, not the image bytes, to avoid
        # decoding a hostile payload just to reject it.
        if len(req.image) > _MAX_IMAGE_BYTES:
            return JSONResponse(status_code=413, content={"error": "image_too_large"})

        user = _upsert_user(session, device_id)

        # Engine is env-driven (VISION_CLIENT). Dev/CI default = mock, zero network.
        # The image is passed straight through; it is never logged or stored.
        outcome = await analyze_selfie(req.image, req.media_type)  # type: ignore[arg-type]

        # Count the (successful) vision spend AFTER the call; fires the soft alarm once/day.
        # Failed engine calls raise above (handlers below) and cost nothing.
        if get_settings().guards_enabled:
            cost.record_scan()

        result = outcome.result

        # First-scan / previous-scan context BEFORE persisting the new row. prev_scan is the
        # most recent prior scan (used for the D2 same-lighting comparison in §9.1 rows 4/5).
        prev_scan = session.scalar(
            select(Scan)
            .where(Scan.user_id == user.id)
            .order_by(Scan.created_at.desc())
        )
        is_first_scan = prev_scan is None

        # Persist DERIVED data only (no image, no confidence/signals). Does not commit.
        scan_row = persist_scan(
            session,
            user_id=user.id,
            result=result,
            prompt_version=outcome.prompt_version,
        )
        # v2.1 §5.5: 트러블 자가보고를 같은 트랜잭션(C3)에 영속(관측성·재방문 재질문 방지).
        # 요청에서 온 값이며 엔진엔 전달되지 않는다. 이미지/점수 불변식과 무관.
        scan_row.trouble_self_report = req.trouble_self_report

        decision = decide_branch(
            result, is_first_scan=is_first_scan, prev_scan=prev_scan
        )

        # ⑥ Before/after (C2): ONLY on S-Rescan-Valid, built from the SAME two scans the
        # branch decision used (prev_scan + the just-persisted scan_row). Other branches
        # carry no before_after (Hold keeps its own "comparison held" screen — we don't
        # fabricate a delta off non-comparable lighting). Deterministic, no LLM (B2); works
        # purely on derived Scan columns (#9/A5 — no image). Raw scores are stripped in the
        # serializer (M5/§6.3).
        before_after: Optional[BeforeAfter] = None
        if decision.branch == BRANCH_RESCAN_VALID and prev_scan is not None:
            before_after = build_before_after(prev_scan, scan_row)

        # ⑤ First quest: on the user's FIRST face-visible scan, generate exactly one quest
        # ROUTED BY the user's stated concern (F4.2) + its product recommendations, BEFORE the
        # record_scan commit so the scan, quest, and recommendations land in ONE transaction
        # (C3). Idempotent: a user who already has an open quest gets it back, not a second.
        # Deterministic, no LLM / no engine touch (B2).
        #
        # F4 routing fix: look up the originating Intake (the bug was the scan handler never
        # passing it, so generate_first_quest always defaulted to eyebrow). Scoped to THIS
        # device — req.intake_id only resolves when it belongs to the caller, else we fall
        # back to the user's most recent intake; selfie-only users have no intake (-> default).
        # 매 face-visible 스캔마다 '열린 퀘스트가 없으면' 하나 생성(있으면 그대로 반환 — 멱등).
        # 기존엔 is_first_scan에만 생성해, 첫 스캔 때 축 시드가 비어 퀘스트가 None이면 영영
        # 퀘스트가 안 생기는 사각지대가 있었다. 이제 시드만 채워지면 다음 스캔에서 복구된다.
        # generate_first_quest가 열린 퀘스트 유무를 검사하므로 중복 생성은 없다(M5 동시 1개 유지).
        quest_id = None
        if result.is_face_visible:
            intake = _resolve_intake(session, user, req.intake_id)
            quest = generate_first_quest(session, user, scan_row, intake=intake)
            if quest is not None:
                quest_id = quest.id

        # ⑦ Fun-loop 도감 cards (M3, §6.2). Append-only, idempotent, deterministic (D4); folded
        # into the SAME transaction (C3) before the commit below. Granted on the FIRST
        # face-visible scan; the eyebrow-quest card piggybacks on the first quest creation.
        # #9/A5: cards carry only an opaque code — never the image. No celebration is surfaced
        # on the scan response (the result screen owns its own §9.1 branch celebration).
        if result.is_face_visible:
            grant_collection_card(session, user, CARD_FIRST_SCAN)
            if quest_id is not None:
                grant_collection_card(session, user, CARD_FIRST_EYEBROW_QUEST)

        # ⑨ Retention/edu logging: one scan_complete event in the SAME transaction (C3). A5:
        # meta carries ONLY closed-set flags — never a score, never the observation text, never
        # the image. scan_id is the opaque row id.
        # CP-12 관측성(match_reason): 추천이 '왜' 매치됐는지 짧은 코드로 남긴다 — 눈썹은 룰테이블이
        # 고른 top 카테고리(band 기준), 피부는 트러블 자가보고가 분기 동인. 점수/원문 텍스트는 안 남김.
        scan_meta: dict[str, object] = {
            "branch": decision.branch,
            "is_face_visible": result.is_face_visible,
        }
        if result.is_face_visible:
            eb_band = band_for_score(
                result.eyebrow.score if result.eyebrow.score is not None else 0
            )
            eb_cats = categories_for(
                "eyebrow", eb_band, observations=result.eyebrow.observations or ""
            )
            scan_meta["match_reason"] = (
                f"eyebrow:{eb_band}:{eb_cats[0]}" if eb_cats else f"eyebrow:{eb_band}"
            )
            scan_meta["skin_trouble"] = req.trouble_self_report or "none"
        log_event(
            session,
            event_type="scan_complete",
            user_id=user.id,
            scan_id=scan_row.id,
            meta=scan_meta,
        )

        # Mirror the engine score into progress ONLY when a face was actually read (C3 single
        # transaction; this commits the Scan + cost counter + progress [+ quest] together).
        # On a face-not-visible row there is nothing to mirror — commit the minimal row.
        if result.is_face_visible:
            try:
                ProgressService(session).record_scan(
                    user, total_score=result.overall_score
                )
            except ProgressConflict:
                # Optimistic-lock collision (C3). Surface as retryable, not a 500.
                return JSONResponse(status_code=409, content={"error": "progress_conflict"})
        else:
            session.commit()

        payload = _scan_response(outcome, decision, before_after=before_after)
        # Phase 3: 피부 B-full 플랜 (face-visible일 때만). map_skin_steps 본체는 mj 영역(현재 STUB).
        # 절대점수 비노출(M5) — band 라벨 + state만 직렬화, 숫자 없음. 엔진/스캔 seam 무수정.
        if result.is_face_visible:
            # v2.1: 트러블은 자가보고(요청)로만 분기. 엔진 obs는 표시용으로만 payload에 실림.
            trouble_level = req.trouble_self_report or "none"
            skin_plan = map_skin_steps(
                result.skin.score,
                trouble_level,
                owned_categories=get_owned_categories(user),
            )
            payload["skin"] = _skin_plan_payload(
                session,
                skin_plan,
                observations=result.skin.observations or "",
                # B1: 건성↔지성/민감은 엔진 미지원 → 설문 값(있으면)이 제품 정렬을 가중(B5).
                skin_type=user.skin_type_self_report,
                sensitive_flag=user.sensitive_flag,
            )
            # 눈썹도 피부와 대칭으로: 매 face-visible 스캔 결과에 추천 제품을 실어 결과/모아보기에서
            # 바로 보이게 한다. (기존엔 첫 스캔의 routed 퀘스트에만 들어가 눈썹이 비는 비대칭이었음.)
            # rank_products는 결정적·비전 호출 0(#5: 광고/유료노출 컬럼 없음). 표시용이라 persist 안 함
            # (Recommendation 영속은 퀘스트 경로가 담당 — 중복 적재 방지).
            eb_score = result.eyebrow.score
            eb_band = band_for_score(eb_score if eb_score is not None else 0)
            eb_products = rank_products(
                session,
                axis_code="eyebrow",
                band=eb_band,
                observations=result.eyebrow.observations or "",
            )
            payload["eyebrow_products"] = [_product_card(p) for p in eb_products]
            # 눈썹 대안(T2/T3) — 피부 rest와 대칭. /picks '다른 추천템'에서만 노출(결과화면 무변경).
            # 룰상 눈썹 카테고리는 항상 trimmer. 기본(eyebrow_products)에 든 id는 제외해 중복 카드 방지.
            shown_ids = {c["id"] for c in payload["eyebrow_products"]}
            _eb_primary, _eb_alt, _eb_rest = _resolve_tiered_products(session, "eyebrow", "trimmer")
            payload["eyebrow_alternatives"] = [
                c for c in [_eb_primary, _eb_alt, *_eb_rest]
                if c and c["id"] not in shown_ids
            ]
        # 완료(done)한 축 목록 — 결과화면이 '관리된 영역'엔 제품 대신 비포/애프터만 보이게
        # 분기하는 데 쓴다(완료 안 한 축만 화장품 노출). 매 스캔 응답에 동봉(빈 배열 가능).
        payload["completed_axes"] = sorted(_completed_axes(session, user.id))

        # 첫 스캔 여부 — 프론트가 '비로그인 첫 스캔이면 결과 전 로그인 게이트'를 띄우는 데 쓴다(분기와
        # 무관하게 첫 스캔이면 항상, 이후엔 안 뜸). 저신뢰(S-LowConf) 첫 스캔도 True다(분기는 신뢰도로
        # 갈리지만 이 값은 prev_scan 유무로만 결정). A5: 점수/이미지 아님, 불리언 1개.
        payload["is_first_scan"] = is_first_scan

        # The opaque scan id is needed by the (opt-in) ⑧ share-card mint, which is device-scoped
        # server-side (POST /api/share re-checks ownership). It carries no image/PII.
        payload["scan_id"] = scan_row.id
        if quest_id is not None:
            payload["quest_id"] = quest_id
        return JSONResponse(content=payload)

    # --- Quest routes (STAGE 2 step ⑤) ---------------------------------------
    # All device-scoped (the quest's user must match the caller's X-Device-Id). Pure DB
    # reads/writes; no engine touch, no LLM (B2). The recommendation cards expose price_band
    # only (§7.3 — never an exact price) and a link-out source_url; the guide is shown inline
    # as our own GuideSteps (#7 — no external embed). No absolute score anywhere (M5/§6.3).

    @app.get("/api/quest/current")
    async def current_quest(
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """The user's current OPEN quest + inline guide steps + recommended products.

        Returns {"quest": null} when there is no open quest (not an error). `locked_axes`
        lists the other validated axes as "다음에 도전" teasers (M5 — only one quest is
        active at a time). No score is included.
        """
        user = session.scalar(select(User).where(User.device_id == device_id))
        if user is None:
            return JSONResponse(content={"quest": None, "locked_axes": [], "next_locked": None})

        quest = session.scalar(
            select(Quest).where(Quest.user_id == user.id, Quest.status == "open")
        )
        locked = _locked_axes(
            session, active_axis_id=quest.axis_id if quest else None, user_id=user.id
        )
        if quest is None:
            # 열린 퀘스트가 없고 validated 축(눈썹·피부)을 모두 완료했으면, 다음 출시예정 축(털정리)을
            # '오늘의 퀘스트'(출시 알림 받기)로 띄우도록 신호를 준다.
            next_locked = next_locked_axis(_completed_axes(session, user.id))
            return JSONResponse(
                content={"quest": None, "locked_axes": locked, "next_locked": next_locked}
            )

        return JSONResponse(
            content={
                "quest": _quest_payload(session, quest),
                "locked_axes": locked,
                "next_locked": None,
            }
        )

    @app.get("/api/guide")
    async def axis_guide(
        axis: str,
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """A specific AXIS's canonical how-to guide (first-party steps, #7), independent of the
        user's single open quest.

        Why this exists: /api/quest/current returns whatever ONE quest is open (M5 — one at a
        time). The result screen's '눈썹 따라하기 가이드 보기' and the pickup '응, 왔어' flow want
        a SPECIFIC axis's usage guide; routing them through the current quest showed the wrong
        axis (e.g. the skin routine for an eyebrow guide). This reads the seeded Guide for the
        requested axis directly. No score (M5/§6.3); same first-party content for everyone, so
        no device scoping is needed (cheap read).
        """
        if axis not in ACTION_AXES:
            raise HTTPException(status_code=400, detail={"error": "unknown_axis"})
        axis_row = session.scalar(select(Axis).where(Axis.code == axis))
        if axis_row is None:
            raise HTTPException(status_code=404, detail={"error": "axis_not_found"})
        # One guide per validated axis is seeded; order_by(code) keeps the pick deterministic
        # if more are ever added for the same axis.
        guide = session.scalar(
            select(Guide).where(Guide.axis_id == axis_row.id).order_by(Guide.code)
        )
        if guide is None:
            raise HTTPException(status_code=404, detail={"error": "guide_not_found"})
        steps = [
            {"step_no": st.step_no, "title": st.title, "body": st.body} for st in guide.steps
        ]
        return JSONResponse(content={"axis": axis, "title": guide.title, "guide_steps": steps})

    @app.post(
        "/api/quest/{quest_id}/complete",
        # Write endpoint -> same IP-only write cap as the onboarding writes (B3). A bot
        # rotating the anonymous X-Device-Id could otherwise hammer this route unthrottled;
        # this route spends no vision budget so it carries the write counter, not the vision
        # rate-limit. GET /api/quest/current stays uncapped (cheap read). See enforce_write_rate_limit.
        dependencies=[Depends(enforce_write_rate_limit)],
    )
    async def complete_quest(
        quest_id: str,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """Mark a quest done and award +50 XP (ProgressService, C3 single transaction).

        Device-scoped: the quest must belong to the caller (else 404 — we do not reveal that
        a quest exists for another device). Idempotent: completing an already-done quest is a
        success that awards nothing (no double XP). Optimistic-lock collision -> retryable 409.
        """
        quest = session.scalar(
            select(Quest)
            .join(User, Quest.user_id == User.id)
            .where(Quest.id == quest_id, User.device_id == device_id)
        )
        if quest is None:
            raise HTTPException(status_code=404, detail={"error": "quest_not_found"})

        user = session.get(User, quest.user_id)
        level_before = user.level
        axis = session.get(Axis, quest.axis_id)
        # Capture the pre-state: complete_quest() is idempotent (a re-complete awards nothing),
        # so we must only log a REAL completion transition — else a repeated POST inflates the
        # gate-④ completion cohort this event exists to measure.
        was_done = quest.status == "done"
        try:
            ProgressService(session).complete_quest(user, quest)
        except ProgressConflict:
            return JSONResponse(status_code=409, content={"error": "progress_conflict"})

        # ⑨ Gate ④ logging: quest_completed — ONLY on the first (real) completion (not a repeat).
        # complete_quest() owns its own commit (C3), so the event is appended + committed right
        # after in its own short transaction. A5: only the opaque quest id + axis enum.
        if not was_done:
            log_event(
                session,
                event_type="quest_completed",
                user_id=user.id,
                quest_id=quest.id,
                axis=axis.code if axis is not None else None,
            )
            session.commit()

        # ⑦ Level-up surfacing (§6.2 "레벨 진급 의식"): a quest completion can cross a level
        # boundary. We expose level/level_name/leveled_up so the client can play the positive
        # 진급 card (#4 additive — a level is only ever gained, never lost).
        leveled_up = user.level > level_before
        return JSONResponse(
            content={
                "quest_id": quest.id,
                "status": quest.status,
                # ⑦ XP 토스트용: 실제 완료 전환(was_done=False)에만 +50, 재완료는 0(중복 XP 없음).
                "xp_awarded": 0 if was_done else XP_PER_QUEST,
                "total_xp": user.total_xp,
                "level": user.level,
                "level_name": level_name(user.level),
                "leveled_up": leveled_up,
            }
        )

    # --- Fun-loop routes (STAGE 2 step ⑦, §6.2/§6.3, M3) ----------------------
    # Daily routine check-in (the XP drip that keeps the 4-week skin window alive) + the "내
    # 진행" surface (the ONE place the absolute groomed-state score is allowed, §6.3). Both
    # device-scoped; the write route carries the IP write cap (spends no vision budget) and the
    # whole check-in event lands in ONE transaction (C3). No LLM (B2), deterministic (D4).

    @app.post("/api/checkin", dependencies=[Depends(enforce_write_rate_limit)])
    async def checkin(
        body: CheckinRequest,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """Log a daily routine action (§6.2 루틴 인증). One transaction (C3):
        record_checkin (with the per-type daily XP cap) -> first-routine 도감 card ->
        evaluate milestone/surprise rewards -> detect a level-up -> commit.

        XP is capped: the SAME type earns XP at most once per UTC day (already_done_today=True
        on a same-day repeat — success, not an error). NO absolute groomed-state score is
        returned here (§6.3 — that lives only on /api/progress).
        """
        if body.type not in CHECKIN_TYPES:
            return JSONResponse(status_code=400, content={"error": "unknown_checkin_type"})

        user = _upsert_user(session, device_id)
        level_before = user.level
        svc = ProgressService(session)

        try:
            # commit=False: fold the card + reward grants into the SAME transaction (C3); we
            # own the single commit at the end via svc.commit().
            checkin_result = svc.record_checkin(
                user, checkin_type=body.type, commit=False
            )

            new_cards: list[CollectionCard] = []
            new_rewards: list[AwardedReward] = []
            # Only chase the fun-loop grants when XP actually landed (a same-day repeat is a
            # pure no-op — no new card/reward, no streak change to celebrate).
            if not checkin_result.already_done_today:
                if grant_collection_card(session, user, CARD_FIRST_ROUTINE):
                    card = session.scalar(
                        select(CollectionCard).where(
                            CollectionCard.user_id == user.id,
                            CollectionCard.code == CARD_FIRST_ROUTINE,
                        )
                    )
                    if card is not None:
                        new_cards.append(card)
                new_rewards = evaluate_rewards(session, user)

            # ⑨ Logging: one checkin event in the SAME transaction (C3, before commit). A5:
            # meta carries only the already_done_today boolean — no score, no content.
            log_event(
                session,
                event_type="checkin",
                user_id=user.id,
                meta={"already_done_today": checkin_result.already_done_today},
            )
            svc.commit()
        except ProgressConflict:
            return JSONResponse(status_code=409, content={"error": "progress_conflict"})

        leveled_up = user.level > level_before
        return JSONResponse(
            content={
                "xp_awarded": checkin_result.xp_awarded,
                "total_xp": user.total_xp,
                "streak_days": user.streak_days,
                "level": user.level,
                "level_name": level_name(user.level),
                "leveled_up": leveled_up,
                "already_done_today": checkin_result.already_done_today,
                "new_cards": [_card_payload(c) for c in new_cards],
                "new_rewards": [_reward_payload(r) for r in new_rewards],
            }
        )

    @app.get("/api/progress")
    async def progress(
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """The "내 진행" surface (§6.3). The ONLY place the absolute groomed-state score
        (total_score, the engine mirror) is allowed to be shown. Device-scoped read (cheap;
        no rate limit, no vision spend). Returns level/streak/score + the full 도감 collection
        + the rewards ledger. Still NO appearance text (#1/#3), NO cross-user data (#6), no
        image (#9/A5). `all_card_codes` lets the client render not-yet-earned cards as locked
        silhouettes (the user only ever compares to their own past collection).
        """
        user = session.scalar(select(User).where(User.device_id == device_id))
        if user is None:
            # Unknown device: an empty, all-locked progress view (not an error).
            return JSONResponse(
                content={
                    "level": 1,
                    "level_name": level_name(1),
                    "total_xp": 0,
                    # XP 바(핸드오프 §8): 현재 레벨 내 진척 / 레벨 폭.
                    "xp_into_level": 0,
                    "xp_per_level": level_progress(0, 0)[1],
                    "total_score": 0,
                    "streak_days": 0,
                    "collection": [],
                    "rewards": [],
                    "all_card_codes": list(COLLECTION_CARD_CODES),
                }
            )

        cards = session.scalars(
            select(CollectionCard)
            .where(CollectionCard.user_id == user.id)
            .order_by(CollectionCard.earned_at)
        ).all()
        rewards = session.scalars(
            select(AwardedReward)
            .where(AwardedReward.user_id == user.id)
            .order_by(AwardedReward.awarded_at)
        ).all()

        completed_quests = session.scalar(
            select(func.count())
            .select_from(Quest)
            .where(Quest.user_id == user.id, Quest.status == "done")
        )
        xp_into_level, xp_per_level = level_progress(user.total_xp, completed_quests or 0)

        return JSONResponse(
            content={
                "level": user.level,
                "level_name": level_name(user.level),
                "total_xp": user.total_xp,
                # XP 바(핸드오프 §8): 현재 레벨 내 진척 / 레벨 폭(레벨 공식과 동일 points 기준).
                "xp_into_level": xp_into_level,
                "xp_per_level": xp_per_level,
                # §6.3: the absolute groomed-state score is allowed HERE and only here.
                "total_score": user.total_score,
                "streak_days": user.streak_days,
                "collection": [_card_payload(c) for c in cards],
                "rewards": [_reward_payload(r) for r in rewards],
                "all_card_codes": list(COLLECTION_CARD_CODES),
            }
        )

    # --- Share card routes (STAGE 2 step ⑧, §6.3/§10 step 8, B5) ---------------
    # A share card is the user's "개선 자랑" — and ONLY an improvement brag. It carries
    # band-label deltas + level + date (M5/§6.3), never an absolute score, never an image
    # (#9/A5), never cross-user data (#6). The token is HMAC-signed; GET re-verifies it so a
    # fabricated/edited card is rejected (B5 "원본 검증"). Deterministic, no LLM (B2).

    @app.post("/api/share", dependencies=[Depends(enforce_write_rate_limit)])
    async def create_share_card(
        body: ShareRequest,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """Mint a signed improvement card from a scan the caller owns (C3 single txn).

        Device-scoped: the scan must belong to the caller (else 404 — we don't reveal another
        device's scan). The card is created ONLY when the scan is a REAL comparable improvement
        vs the user's PRIOR scan (before_after.comparable AND any_improvement); otherwise 422
        no_improvement_to_share (개선 자랑만 — we never fabricate a delta off a non-improvement
        or non-comparable lighting, C2). Deterministic, no LLM (B2).
        """
        user = session.scalar(select(User).where(User.device_id == device_id))
        if user is None:
            raise HTTPException(status_code=404, detail={"error": "scan_not_found"})

        scan_row = session.scalar(
            select(Scan).where(Scan.id == body.scan_id, Scan.user_id == user.id)
        )
        if scan_row is None:
            raise HTTPException(status_code=404, detail={"error": "scan_not_found"})

        # The "before" is the most recent scan STRICTLY prior to this one (same comparison the
        # rescan loop uses). No prior scan => nothing to compare => not shareable.
        prev_scan = session.scalar(
            select(Scan)
            .where(Scan.user_id == user.id, Scan.created_at < scan_row.created_at)
            .order_by(Scan.created_at.desc())
        )
        if prev_scan is None:
            return JSONResponse(
                status_code=422, content={"error": "no_improvement_to_share"}
            )

        before_after = build_before_after(prev_scan, scan_row)
        # 개선 자랑만 (C2/§6.3): a card exists ONLY for a comparable, true up-move. Otherwise we
        # refuse rather than invent a delta. any_improvement is already False when not comparable.
        if not before_after.any_improvement:
            return JSONResponse(
                status_code=422, content={"error": "no_improvement_to_share"}
            )

        # Build the SHAREABLE payload (band labels + level + date ONLY — M5/§6.3), sign it,
        # and persist the row in ONE transaction (C3). The secret is server-only (A4).
        payload = build_share_payload(scan_row, before_after, user)
        token = sign_payload(payload, get_settings().share_signing_secret)

        card = ShareCard(user_id=user.id, scan_id=scan_row.id, token=token, revoked=False)
        session.add(card)

        # ⑨ Logging: share_created in the SAME transaction (C3). A5: only the opaque scan id
        # — no band labels, no level, no image, no token content.
        log_event(
            session,
            event_type="share_created",
            user_id=user.id,
            scan_id=scan_row.id,
        )
        session.commit()

        return JSONResponse(content={"token": token, "card": payload})

    @app.get("/api/share/{token}")
    async def read_share_card(
        token: str,
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """Public read — a shared card is viewed by OTHERS, so no device is required.

        B5 "원본 검증": re-verify the HMAC over the token body. A forged/tampered/malformed
        token -> 404 (we don't reveal which check failed; don't help a forger). If the token
        is valid but the stored card was revoked -> 410. On success, return the verified
        payload (band deltas + level + date only — never a score, never an image; nothing here
        is PII). The verified payload comes from the TOKEN itself, not from any DB score column.
        """
        payload = verify_token(token, get_settings().share_signing_secret)
        if payload is None:
            raise HTTPException(status_code=404, detail={"error": "share_card_not_found"})

        # Optional revocation check: a valid token whose row is revoked is refused (410). A
        # token with no row (e.g. minted by an older secret-compatible env) still reads, since
        # the signature already proves authenticity — the row is a kill-switch, not the gate.
        card = session.scalar(select(ShareCard).where(ShareCard.token == token))
        if card is not None and card.revoked:
            raise HTTPException(status_code=410, detail={"error": "share_card_revoked"})

        return JSONResponse(content={"card": payload})

    # --- Locked-axis notify route (F4.4) --------------------------------------
    # A LockedAxisCard tap ("출시되면 알림 받기") for a not-yet-validated axis (shave/sideburn).
    # This is the demand signal that decides whether the locked axis is worth building. It is
    # a write that spends NO vision budget, so it carries the IP write cap (B3). #9/A5: only
    # the anonymous device_id + axis enum + timestamp are stored — no score (a locked axis has
    # none, gate ①), no image, no PII. Idempotent per (device, axis): a re-tap is a no-op
    # success so one user cannot inflate the demand count.

    @app.post(
        "/api/axis/{axis}/notify",
        dependencies=[Depends(enforce_write_rate_limit)],
    )
    async def request_axis_notify(
        axis: str,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """Register interest in a LOCKED axis's launch (F4.4 demand signal).

        `axis` must be in NOTIFIABLE_AXES (shave/sideburn) — a request for a validated axis
        (skin/eyebrow) is meaningless and rejected (400). Idempotent per (device, axis): a
        duplicate request returns the existing row's success (already_requested=True) rather
        than a second demand count or an error.
        """
        if axis not in NOTIFIABLE_AXES:
            return JSONResponse(status_code=400, content={"error": "axis_not_notifiable"})

        existing = session.scalar(
            select(AxisNotifyRequest).where(
                AxisNotifyRequest.device_id == device_id,
                AxisNotifyRequest.axis == axis,
            )
        )
        if existing is not None:
            return JSONResponse(content={"axis": axis, "already_requested": True})

        session.add(AxisNotifyRequest(device_id=device_id, axis=axis))

        # ⑨ Logging: demand signal in the SAME transaction (C3). A5: only the axis enum — no
        # device_id (the analytics meta gate forbids it), no image, no score. We log under the
        # acting user if one exists (anonymous device may have no User row yet for an early tap).
        user = session.scalar(select(User).where(User.device_id == device_id))
        if user is not None:
            log_event(
                session,
                event_type="axis_notify_requested",
                user_id=user.id,
                axis=axis,
            )
        try:
            session.commit()
        except IntegrityError:
            # Concurrent double-tap on the same (device, axis): the unique constraint fired
            # between our existence check and commit. The row exists now (the other request
            # won), so absorb it as the idempotent success — not a 500. This request's
            # log_event is rolled back with it; the winning request already logged the signal.
            session.rollback()
            return JSONResponse(content={"axis": axis, "already_requested": True})
        return JSONResponse(content={"axis": axis, "already_requested": False})

    # --- Logging routes (STAGE 2 step ⑨, §10 step 9 / §11 gate ④) --------------
    # Capture endpoints for retention/fun/edu signals. All device-scoped, IP write-rate-
    # limited (spend no vision budget), deterministic (B2), single transaction (C3). A5:
    # every event row carries metadata only (ids/enums/bools/small ints) — never an image,
    # never the engine's observation text, never a raw IP, never a score. D7/D14 are NOT
    # endpoints: they are query-time cohorts derived from users/scans.created_at by an
    # analyst, so nothing here computes or stores a retention window.

    @app.post("/api/feedback", dependencies=[Depends(enforce_write_rate_limit)])
    async def submit_feedback(
        body: FeedbackRequest,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """Persist felt-accuracy feedback on a scan the caller owns (C1, single txn).

        Device-scoped: the scan must belong to the caller (else 404). C1: felt_score_ok and
        felt_obs_ok are stored as TWO SEPARATE booleans and never collapsed; either may be
        omitted (partial feedback). C5: feedback lives on the Scan row, so re-submitting
        UPDATES it rather than double-counting (idempotent per scan). The analytics event
        fires only when felt_obs_ok (the primary gate signal) is provided. A5: the event's
        meta carries only the two booleans — no observation text, no score, no image.
        """
        user = session.scalar(select(User).where(User.device_id == device_id))
        if user is None:
            raise HTTPException(status_code=404, detail={"error": "scan_not_found"})

        scan_row = session.scalar(
            select(Scan).where(Scan.id == body.scan_id, Scan.user_id == user.id)
        )
        if scan_row is None:
            raise HTTPException(status_code=404, detail={"error": "scan_not_found"})

        # C5: the felt_obs_ok gate signal must count ONCE per scan — capture whether it was
        # still unset BEFORE this write, so a user re-submitting / flipping the answer can't
        # append extra feedback_submitted rows and self-inflate the gate-(c) metric.
        obs_first_time = scan_row.felt_obs_ok is None and body.felt_obs_ok is not None

        # C1: keep the two booleans SEPARATE. A None leaves the existing value untouched so a
        # second partial submit doesn't clobber an earlier answer (idempotent per scan, C5).
        if body.felt_score_ok is not None:
            scan_row.felt_score_ok = body.felt_score_ok
        if body.felt_obs_ok is not None:
            scan_row.felt_obs_ok = body.felt_obs_ok

        # Emit the feedback event ONLY on the first time the PRIMARY gate signal (felt_obs_ok)
        # is set for this scan; a score-only submit is C5-polluted ("score 불만") and a resubmit
        # must not double-count (gate-(c) integrity).
        if obs_first_time:
            log_event(
                session,
                event_type="feedback_submitted",
                user_id=user.id,
                scan_id=scan_row.id,
                meta={
                    "felt_score_ok": body.felt_score_ok,
                    "felt_obs_ok": body.felt_obs_ok,
                },
            )

        session.commit()
        return JSONResponse(
            content={
                "scan_id": scan_row.id,
                "felt_score_ok": scan_row.felt_score_ok,
                "felt_obs_ok": scan_row.felt_obs_ok,
            }
        )

    @app.post(
        "/api/quest/{quest_id}/guide-viewed",
        dependencies=[Depends(enforce_write_rate_limit)],
    )
    async def mark_guide_viewed(
        quest_id: str,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """Stamp the first view of a quest's inline how-to guide (gate ④, single txn).

        Device-scoped: the quest must belong to the caller (else 404). Idempotent — first
        view wins: a second call does NOT move guide_viewed_at, so "guide-viewed users vs
        not" stays a clean cohort split. The analytics event fires only on the FIRST view.
        A5: only the opaque quest id + axis enum is logged — no content.
        """
        quest = session.scalar(
            select(Quest)
            .join(User, Quest.user_id == User.id)
            .where(Quest.id == quest_id, User.device_id == device_id)
        )
        if quest is None:
            raise HTTPException(status_code=404, detail={"error": "quest_not_found"})

        if quest.guide_viewed_at is None:
            quest.guide_viewed_at = utcnow()
            axis = session.get(Axis, quest.axis_id)
            log_event(
                session,
                event_type="guide_viewed",
                user_id=quest.user_id,
                quest_id=quest.id,
                axis=axis.code if axis is not None else None,
            )
            session.commit()
        return JSONResponse(content={"guide_viewed": True})

    @app.post("/api/nps", dependencies=[Depends(enforce_write_rate_limit)])
    async def submit_nps(
        body: NpsRequest,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """Capture the D7 "재미있다" rating (M1, single txn). Capture only — the dashboard
        is analyst-side and out of scope.

        Device-scoped. The rating is bounded to 0–10 (out-of-range -> 400) so no free-form
        value lands in the log. A5: meta carries only the small-int rating — no PII, no text.

        Unlike onboarding, NPS does NOT mint a user: an unknown device is rejected (404). This
        stops a rotating X-Device-Id from creating throwaway users + ballot-stuffing the M1
        gate-③ metric (a real respondent already has a session/scan).
        """
        if body.rating < _NPS_MIN or body.rating > _NPS_MAX:
            return JSONResponse(status_code=400, content={"error": "rating_out_of_range"})

        user = session.scalar(select(User).where(User.device_id == device_id))
        if user is None:
            raise HTTPException(status_code=404, detail={"error": "session_not_found"})
        log_event(
            session,
            event_type="nps_submitted",
            user_id=user.id,
            meta={"rating": body.rating},
        )
        session.commit()
        return JSONResponse(content={"ok": True})

    return app


app = create_app()
