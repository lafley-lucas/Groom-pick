"""Analytics logging (STAGE 2 step ⑨, PRD §10 step 9 / §11 gate ④).

A single thin `log_event()` that appends one AnalyticsEvent row inside the CALLER's
transaction (no commit — C3: the endpoint owns the single commit so the event lands
atomically with the state change it records). 얇은 코드: this is the whole service.

A5 / constraint #9 — this function is the GATEKEEPER for the most leak-prone table in the
app (it exists to be exported to an analyst). It accepts only:
  * event_type  — validated against the closed EVENT_TYPES set (unknown -> ValueError).
  * scan_id / quest_id / axis — opaque ids / an axis enum, never content.
  * meta        — a tiny dict of SAFE flags only. We defensively reject anything that looks
    like an image / observation text / raw IP so a careless caller cannot smuggle content
    into the log (negative-check is structural here, not just convention).

It NEVER logs (via the stdlib logger) or serializes an image or observation text. B2: no
LLM, deterministic.
"""

from __future__ import annotations

from typing import Any, Mapping, Optional

from sqlalchemy.orm import Session

from app.models.analytics import AnalyticsEvent

# Closed set of loggable actions (PRD §10 step 9). Anything else -> ValueError.
EVENT_TYPES = (
    "scan_complete",
    "quest_completed",
    "checkin",
    "feedback_submitted",
    "guide_viewed",
    "share_created",
    "nps_submitted",
    "axis_notify_requested",
    "product_action",  # 구매 루프 이벤트(link_clicked/purchase/delivery/skipped) — CP-12 관측성
    "skin_type_survey",  # 피부타입 자가 설문 판정(PART B) — 닫힌 집합 결과 코드 2개만
    "baumann_report",   # 바우만 빠른 진단 판정(2026-06-16 spec) — 닫힌 집합 결과 코드만
    "precision_report_view",  # 64문항 정밀 진단 리포트 조회(2026-06-18 spec §3.3)
    "baumann_report_v2",  # 리커트 v2 제출(quick_male_12_v2 | baumann_male_64_v2) — 코드·게이트·confidence만
    "report_feedback",    # 타입 리포트 마이크로 피드백(§B-3-9) — instrument_id + bool만
)

# Keys that must NEVER appear in `meta` — a defensive A5 backstop so no caller can smuggle
# image bytes, the engine's observation text, or a raw IP into the analyst-facing log.
_FORBIDDEN_META_KEYS = frozenset(
    {
        "image",
        "image_b64",
        "base64",
        "observations",
        "obs",
        "observation",
        "ip",
        "raw_ip",
        "device_id",
        "token",
    }
)
# Safe scalar types for a meta VALUE (bool/int/str enum/None). Reject anything bigger
# (no nested blobs, no long free text) — a hard A5 ceiling, not a guess.
_MAX_META_STR = 64


def _assert_meta_safe(meta: Mapping[str, Any]) -> None:
    """A5: reject meta that could carry an image, observation text, or PII.

    Allowed values: bool, int, None, or a SHORT enum-like string (<=64 chars). Anything
    else (a forbidden key, a nested dict/list, a long string) raises ValueError so the
    leak fails loudly at write time instead of silently landing in the export.
    """
    for key, value in meta.items():
        if key.lower() in _FORBIDDEN_META_KEYS:
            raise ValueError(f"forbidden meta key: {key!r}")
        if isinstance(value, bool) or value is None:
            continue
        if isinstance(value, int):
            continue
        if isinstance(value, str):
            if len(value) > _MAX_META_STR:
                raise ValueError(f"meta value for {key!r} too long for an analytics flag")
            continue
        raise ValueError(f"unsafe meta value type for {key!r}: {type(value).__name__}")


def log_event(
    session: Session,
    *,
    event_type: str,
    user_id: str,
    scan_id: Optional[str] = None,
    quest_id: Optional[str] = None,
    axis: Optional[str] = None,
    meta: Optional[Mapping[str, Any]] = None,
) -> AnalyticsEvent:
    """Append one analytics event in the caller's transaction (no commit).

    Validates `event_type` against EVENT_TYPES and `meta` against the A5 safety rules,
    then adds (and flushes) the row so its id is available to the caller. The single
    commit is the endpoint's responsibility (C3).
    """
    if event_type not in EVENT_TYPES:
        raise ValueError(f"unknown event_type: {event_type!r}")
    if meta is not None:
        _assert_meta_safe(meta)

    event = AnalyticsEvent(
        user_id=user_id,
        event_type=event_type,
        scan_id=scan_id,
        quest_id=quest_id,
        axis=axis,
        meta=dict(meta) if meta is not None else None,
    )
    session.add(event)
    session.flush()
    return event
