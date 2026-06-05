"""Integration tests for POST /api/scan — branches the walking skeleton doesn't cover.

test_walking_skeleton.py already proves the happy S-First path + media-type rejection +
A5 (no image echo). Here we add the cases that need a USER row (progress update, rescan
transitions) and the face-not-visible branch (which needs the engine to report
is_face_visible=false — we monkeypatch the gateway call for that one, since the default
mock engine always returns a visible face).

All network-free: VISION_CLIENT=mock (conftest) for the real-engine cases, and a stubbed
analyze_selfie for the reject case. DB is the file-backed SQLite from conftest (the real
handler awaits the vision call then resumes DB work, which in-memory StaticPool mishandles).
"""

from __future__ import annotations

import base64

import pytest
from fastapi.testclient import TestClient

from tests.conftest import file_backed_db
from app.db import get_session
from app.main import create_app
from app.models.scan import Scan
from app.models.user import User
from newlook_engine import ScanResult
from newlook_engine.engine import AnalyzeOutcome
from newlook_engine.types import AxisResult

_FAKE_IMAGE_B64 = base64.b64encode(b"not-a-real-image").decode("ascii")


@pytest.fixture
def client_and_factory():
    with file_backed_db() as (override, factory):
        app = create_app()
        app.dependency_overrides[get_session] = override
        try:
            yield TestClient(app), factory
        finally:
            app.dependency_overrides.clear()


def _seed_user(factory, device_id: str) -> int:
    """Create the anonymous subject directly via the session factory (no /api/session)."""
    s = factory()
    try:
        user = User(device_id=device_id, entry_mode="unsure", entry_path="selfie")
        s.add(user)
        s.commit()
        return user.id
    finally:
        s.close()


def _scan(client: TestClient, device_id: str):
    return client.post(
        "/api/scan",
        json={"image": _FAKE_IMAGE_B64, "media_type": "image/jpeg"},
        headers={"X-Device-Id": device_id},
    )


# --- face-not-visible -> S-Reject (stub the engine) -------------------------------


def _reject_outcome() -> AnalyzeOutcome:
    """An AnalyzeOutcome whose result reports no visible face (a NORMAL engine outcome)."""
    result = ScanResult(
        is_face_visible=False,
        # Axes are required by the schema even when the face isn't visible; the branch +
        # persistence layers ignore the scores on the reject path.
        eyebrow=AxisResult(score=0, observations="", quest=""),
        skin=AxisResult(score=0, observations="", quest=""),
    )
    return AnalyzeOutcome(result=result, prompt_version="test-vX", model="mock")


def test_face_not_visible_returns_reject_and_persists_minimal_row(
    client_and_factory, monkeypatch
) -> None:
    client, factory = client_and_factory
    device_id = "dev-reject"
    user_id = _seed_user(factory, device_id)

    async def _stub_analyze(image_b64, media_type, **_kw):  # noqa: ANN001
        return _reject_outcome()

    # The scan handler calls analyze_selfie via the name imported INTO app.main
    # (`from app.engine_gateway import ... analyze_selfie`), so patch it there.
    monkeypatch.setattr("app.main.analyze_selfie", _stub_analyze)

    resp = _scan(client, device_id)
    assert resp.status_code == 200
    body = resp.json()
    assert body["branch"] == "S-Reject"
    assert body["is_face_visible"] is False
    # #1/#10: no score is surfaced.
    assert body["overall_score"] is None
    assert body["axes"] == []
    # A5: image never echoed.
    assert _FAKE_IMAGE_B64 not in resp.text

    # A minimal Scan row is persisted (telemetry for abuse analytics) but with NO score.
    s = factory()
    try:
        rows = s.query(Scan).filter(Scan.user_id == user_id).all()
        assert len(rows) == 1
        assert rows[0].is_face_visible is False
        assert rows[0].eyebrow_score is None
        assert rows[0].skin_score is None
        # The reject path must NOT bump the user's running total (stays at the default 0).
        user = s.query(User).filter(User.id == user_id).one()
        assert user.total_score == 0
        assert user.last_scan_at is None
    finally:
        s.close()


# --- happy scan updates the user's running total (ProgressService) ------------------


def test_successful_scan_updates_user_total_score(client_and_factory) -> None:
    client, factory = client_and_factory
    device_id = "dev-progress"
    user_id = _seed_user(factory, device_id)

    resp = _scan(client, device_id)
    assert resp.status_code == 200
    body = resp.json()
    assert body["branch"] == "S-First"
    overall = body["overall_score"]
    assert overall is not None

    s = factory()
    try:
        user = s.query(User).filter(User.id == user_id).one()
        # ProgressService.record_scan set total_score to the scan's overall_score (C3).
        assert user.total_score == overall
        assert user.last_scan_at is not None
    finally:
        s.close()


# --- rescan transition: S-First -> rescan branch -----------------------------------


def test_second_scan_transitions_off_first(client_and_factory) -> None:
    client, factory = client_and_factory
    device_id = "dev-rescan"
    _seed_user(factory, device_id)

    first = _scan(client, device_id)
    assert first.status_code == 200
    assert first.json()["branch"] == "S-First"

    second = _scan(client, device_id)
    assert second.status_code == 200
    branch = second.json()["branch"]
    # The mock engine returns clean lighting both times, so this+prev comparison is valid
    # -> S-Rescan-Valid. The key invariant is that the second scan left S-First.
    assert branch != "S-First"
    assert branch == "S-Rescan-Valid"

    # Two Scan rows now exist for this device.
    s = factory()
    try:
        user = s.query(User).filter(User.device_id == device_id).one()
        rows = s.query(Scan).filter(Scan.user_id == user.id).all()
        assert len(rows) == 2
    finally:
        s.close()


# --- ⑥ before/after on S-Rescan-Valid (C2: band-up = real improvement) -------------


def _scored_outcome(*, eyebrow: int, skin: int) -> AnalyzeOutcome:
    """A clean (no lighting/occlusion note) AnalyzeOutcome with the given axis scores.

    Clean lighting both times => the rescan comparison is comparable (D2/C2), so an upward
    band move counts as a true improvement.
    """
    result = ScanResult(
        is_face_visible=True,
        eyebrow=AxisResult(score=eyebrow, observations="brows", quest="brush up"),
        skin=AxisResult(score=skin, observations="skin", quest="add spf"),
        overall_note="ok",
        lighting_note="",
        partial_occlusion="",
    )
    return AnalyzeOutcome(result=result, prompt_version="test-vX", model="mock")


def test_rescan_valid_returns_before_after_with_band_up_improvement(
    client_and_factory, monkeypatch
) -> None:
    """A second comparable scan whose eyebrow band moved start->ongoing returns
    S-Rescan-Valid with before_after.comparable=true and the eyebrow axis up+improvement.

    Also asserts the constraints: NO raw score appears inside before_after (M5/§6.3) and
    suppress_score stays True on the rescan screen.
    """
    client, factory = client_and_factory
    device_id = "dev-ba"
    _seed_user(factory, device_id)

    # First scan: eyebrow in the "start" band (<=54). Second: eyebrow climbs into "ongoing".
    outcomes = iter(
        [
            _scored_outcome(eyebrow=40, skin=60),  # eyebrow=start, skin=ongoing
            _scored_outcome(eyebrow=65, skin=60),  # eyebrow=ongoing (UP), skin unchanged
        ]
    )

    async def _stub_analyze(image_b64, media_type, **_kw):  # noqa: ANN001
        return next(outcomes)

    monkeypatch.setattr("app.main.analyze_selfie", _stub_analyze)

    first = _scan(client, device_id)
    assert first.status_code == 200
    assert first.json()["branch"] == "S-First"
    # No before_after on the first scan.
    assert "before_after" not in first.json()

    second = _scan(client, device_id)
    assert second.status_code == 200
    body = second.json()
    assert body["branch"] == "S-Rescan-Valid"
    # Rescan screen still must not headline the absolute score.
    assert body["suppress_score"] is True

    ba = body["before_after"]
    assert ba["comparable"] is True
    assert ba["any_improvement"] is True

    by_axis = {a["axis"]: a for a in ba["axes"]}
    # eyebrow moved start -> ongoing: up + true improvement (comparable).
    assert by_axis["eyebrow"]["band_before"] == "start"
    assert by_axis["eyebrow"]["band_after"] == "ongoing"
    assert by_axis["eyebrow"]["direction"] == "up"
    assert by_axis["eyebrow"]["improvement"] is True
    # skin stayed in "ongoing": same, not an improvement.
    assert by_axis["skin"]["direction"] == "same"
    assert by_axis["skin"]["improvement"] is False

    # M5/§6.3 + A5: no raw score leaks into the before_after block, and no key named *score*.
    for axis in ba["axes"]:
        assert "score_before" not in axis
        assert "score_after" not in axis
        assert "40" not in str(axis)
        assert "65" not in str(axis)


def test_rescan_hold_carries_no_before_after(client_and_factory, monkeypatch) -> None:
    """S-Rescan-Hold (lighting differed) must NOT carry a before_after block.

    We don't fabricate a delta off non-comparable lighting; Hold keeps its own screen.
    """
    client, factory = client_and_factory
    device_id = "dev-hold"
    _seed_user(factory, device_id)

    # First scan clean; second scan has a lighting note on the PREVIOUS row would be needed
    # for Hold, but the simpler trigger: the second scan itself is clean while prev is dirty.
    # Here we make the FIRST scan dirty so the rescan comparison can't validate -> Hold.
    outcomes = iter(
        [
            AnalyzeOutcome(
                result=ScanResult(
                    is_face_visible=True,
                    eyebrow=AxisResult(score=40, observations="b", quest="q"),
                    skin=AxisResult(score=60, observations="s", quest="q"),
                    overall_note="",
                    lighting_note="backlit",  # candor flag -> first scan is S-LowConf
                    partial_occlusion="",
                ),
                prompt_version="test-vX",
                model="mock",
            ),
            _scored_outcome(eyebrow=65, skin=60),  # clean second scan, but prev was dirty
        ]
    )

    async def _stub_analyze(image_b64, media_type, **_kw):  # noqa: ANN001
        return next(outcomes)

    monkeypatch.setattr("app.main.analyze_selfie", _stub_analyze)

    first = _scan(client, device_id)
    assert first.status_code == 200
    assert first.json()["branch"] == "S-LowConf"

    second = _scan(client, device_id)
    assert second.status_code == 200
    body = second.json()
    assert body["branch"] == "S-Rescan-Hold"
    assert "before_after" not in body
