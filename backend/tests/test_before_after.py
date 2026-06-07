"""before/after '관리 완료'(managed) 판정 — 애프터 관대/상대 기준 (mj 요청). 순수 함수, no DB.

기준(쉽게 조절): 눈썹 after>=65 / 피부 after>=(before-5). 변화 체감을 위해 첫 판독(75컷)보다 관대.
"""

from __future__ import annotations

from app.models.scan import Scan
from app.services.before_after import build_before_after


def _scan(eyebrow: int, skin: int) -> Scan:
    # 깨끗한 조명(comparable=True)으로 — managed 판정만 보기 위해.
    return Scan(
        eyebrow_score=eyebrow,
        skin_score=skin,
        lighting_note="",
        partial_occlusion="",
        is_face_visible=True,
    )


def _managed_by_axis(ba):
    return {d.axis: d.managed for d in ba.axes}


def test_eyebrow_managed_at_65_not_below():
    ba = build_before_after(_scan(60, 50), _scan(65, 50))
    assert _managed_by_axis(ba)["eyebrow"] is True
    ba2 = build_before_after(_scan(60, 50), _scan(64, 50))
    assert _managed_by_axis(ba2)["eyebrow"] is False


def test_skin_managed_within_5_of_before():
    # before 70 -> after 65 (= before-5) 면 관리 완료.
    ba = build_before_after(_scan(50, 70), _scan(50, 65))
    assert _managed_by_axis(ba)["skin"] is True
    # before 70 -> after 64 (< before-5) 면 아직.
    ba2 = build_before_after(_scan(50, 70), _scan(50, 64))
    assert _managed_by_axis(ba2)["skin"] is False


def test_skin_managed_on_improvement():
    # 올랐으면 당연히 관리 완료.
    ba = build_before_after(_scan(50, 60), _scan(50, 80))
    assert _managed_by_axis(ba)["skin"] is True


def test_any_managed_flag():
    ba = build_before_after(_scan(60, 50), _scan(70, 50))  # eyebrow 70>=65
    assert any(d.managed for d in ba.axes) is True
