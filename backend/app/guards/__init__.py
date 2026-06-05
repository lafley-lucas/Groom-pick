"""Infra guards (STAGE 2 step ②, B3): rate limit + captcha + cost alarm.

Scope boundary: this package is ONLY pre-flight abuse/cost control. It does NOT do
content guarding (B4 malicious-input / liveness) or the neck-down hardline (#10) —
those belong to step ③ and must not leak in here.

A5 discipline for every guard in this package: rejection paths log/return metadata
only (key hash, error code, count, date). No image bytes, no observation text, ever.
"""

from __future__ import annotations

from app.guards.captcha import (
    CaptchaError,
    CaptchaVerifier,
    NoOpCaptchaVerifier,
    build_captcha_verifier,
)
from app.guards.cost import AlarmSink, CostTracker, LogAlarmSink, WebhookAlarmSink
from app.guards.ratelimit import (
    RateLimitExceeded,
    RateLimiter,
    RateLimitStore,
    SqliteRateLimitStore,
    hash_ip,
)

__all__ = [
    "CaptchaError",
    "CaptchaVerifier",
    "NoOpCaptchaVerifier",
    "build_captcha_verifier",
    "AlarmSink",
    "CostTracker",
    "LogAlarmSink",
    "WebhookAlarmSink",
    "RateLimitExceeded",
    "RateLimiter",
    "RateLimitStore",
    "SqliteRateLimitStore",
    "hash_ip",
]
