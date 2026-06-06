"""SQLAlchemy ORM models for the NewLook service (STAGE 2 step ①).

Spec: files/newlook_mvp_prd_v0.4.md §8 (data model is canonical there).

Import side effect: importing this package registers every mapped class on
`app.db.Base.metadata`, which is what Alembic's autogenerate and the test
fixtures rely on. Keep every model importable from here.

Hard-constraint reminders enforced structurally by these models:
  * #9 / A5  — no column anywhere stores image bytes/base64. Scan.image_ref is a
               non-persistent reference slot only (nullable, never the payload).
  * #5       — there is deliberately NO ad/sponsorship/pay-to-play weight column on
               Product or Recommendation. If it does not exist it cannot be turned
               on in v1.
  * #3       — axes describe *groomed state*, never innate bone structure.
  * #7       — Guide/GuideStep bodies are first-party text; no external embed url field.
  * §7.3     — Product stores price_band only, never an exact price.
"""

from __future__ import annotations

from app.models.analytics import AnalyticsEvent
from app.models.catalog import Product, Recommendation
from app.models.guards import CostCounter, RateCounter
from app.models.guide import Guide, GuideStep
from app.models.notify import AxisNotifyRequest
from app.models.product_action import UserProductAction
from app.models.progress import RoutineCheckin
from app.models.quest import Quest
from app.models.rewards import AwardedReward, CollectionCard
from app.models.scan import Scan
from app.models.share import ShareCard
from app.models.taxonomy import Axis, Sector
from app.models.user import Intake, User

__all__ = [
    "User",
    "Intake",
    "Sector",
    "Axis",
    "Scan",
    "Quest",
    "Guide",
    "GuideStep",
    "Product",
    "Recommendation",
    "RoutineCheckin",
    "CollectionCard",
    "AwardedReward",
    "ShareCard",
    "RateCounter",
    "CostCounter",
    "AnalyticsEvent",
    "AxisNotifyRequest",
    "UserProductAction",
]
