"""Share-card tests (STAGE 2 step ⑧, B5). Network-free (VISION_CLIENT=mock).

Covers both layers:
  * app.services.share — the signing core: round-trip, tamper/forgery rejection, and the
    NO-absolute-score / NO-image / NO-PII guarantee on the payload (M5/§6.3, #9/A5).
  * POST /api/share + GET /api/share/{token} — device-scoped mint (개선 자랑만: 422 when
    there is no real comparable improvement), public read with HMAC re-verification (B5), and
    the constraint negative-checks on both responses.
"""

from __future__ import annotations

import base64

import pytest
from fastapi.testclient import TestClient

from tests.conftest import file_backed_db
from app.db import get_session
from app.main import create_app
from app.models.scan import Scan
from app.models.share import ShareCard
from app.models.user import User
from app.services.before_after import build_before_after
from app.services.share import (
    SHARE_KIND,
    build_share_payload,
    sign_payload,
    verify_token,
)

_SECRET = "test-share-secret"


# --- signing core (unit) -----------------------------------------------------------


def _scan(user_id: str, *, eyebrow: int, skin: int, created_at) -> Scan:
    return Scan(
        user_id=user_id,
        is_face_visible=True,
        lighting_note="",
        partial_occlusion="",
        prompt_version="v2.2.0",
        eyebrow_score=eyebrow,
        skin_score=skin,
        overall_note="",
        created_at=created_at,
    )


def _make_payload():
    from datetime import datetime, timezone

    t0 = datetime(2026, 1, 1, tzinfo=timezone.utc)
    t1 = datetime(2026, 1, 8, tzinfo=timezone.utc)
    prev = _scan("u1", eyebrow=20, skin=20, created_at=t0)   # start band
    new = _scan("u1", eyebrow=70, skin=70, created_at=t1)    # ongoing band (up-move)
    ba = build_before_after(prev, new)
    user = User(device_id="u1", level=2)
    return build_share_payload(new, ba, user, issued_at="2026-01-08"), ba


def test_payload_has_band_deltas_level_date_only():
    payload, ba = _make_payload()
    assert payload["kind"] == SHARE_KIND
    assert payload["issued_at"] == "2026-01-08"
    assert payload["level"] == 2
    assert payload["level_name"]  # growth-journey stage name present
    assert ba.any_improvement is True
    # band-label transition present
    axis = next(a for a in payload["axes"] if a["axis"] == "eyebrow")
    assert axis["band_before"] == "start"
    assert axis["band_after"] == "ongoing"
    assert axis["direction"] == "up"
    assert axis["improvement"] is True


def test_payload_carries_no_absolute_score():
    """M5/§6.3: a share payload must never contain a raw score anywhere."""
    payload, _ = _make_payload()
    import json

    flat = json.dumps(payload)
    for banned in ("score_before", "score_after", "total_score", "overall_score"):
        assert banned not in flat
    # and no axis dict leaks a numeric score key
    for axis in payload["axes"]:
        assert "score" not in axis
        assert all(not k.endswith("score") for k in axis)


def test_payload_carries_no_pii():
    """#9/A5: no device_id, no user id, no image anywhere in the payload."""
    payload, _ = _make_payload()
    import json

    flat = json.dumps(payload)
    assert "u1" not in flat       # device_id
    assert "device" not in flat
    assert "image" not in flat
    assert "base64" not in flat


def test_sign_verify_roundtrip():
    payload, _ = _make_payload()
    token = sign_payload(payload, _SECRET)
    assert verify_token(token, _SECRET) == payload


def test_tampered_body_is_rejected():
    """B5: editing the body (e.g. inventing a higher level) breaks the HMAC -> None."""
    payload, _ = _make_payload()
    token = sign_payload(payload, _SECRET)
    body, sig = token.split(".")
    forged = base64.urlsafe_b64encode(b'{"level":99}').decode().rstrip("=")
    assert verify_token(f"{forged}.{sig}", _SECRET) is None


def test_wrong_secret_is_rejected():
    """A token signed with a different secret (forgery) does not verify."""
    payload, _ = _make_payload()
    token = sign_payload(payload, _SECRET)
    assert verify_token(token, "some-other-secret") is None


@pytest.mark.parametrize("bad", ["", "no-dot", "a.b.c", "....", "@@@.@@@"])
def test_malformed_tokens_return_none(bad):
    assert verify_token(bad, _SECRET) is None


# --- endpoints (integration) -------------------------------------------------------

_FAKE_IMAGE_B64 = base64.b64encode(b"not-a-real-image").decode("ascii")


@pytest.fixture
def client_and_factory(monkeypatch):
    # Pin a known share secret for the endpoint so signing/verification are deterministic.
    monkeypatch.setenv("SHARE_SIGNING_SECRET", _SECRET)
    from app.config import get_settings

    get_settings.cache_clear()
    with file_backed_db() as (override, factory):
        app = create_app()
        app.dependency_overrides[get_session] = override
        try:
            yield TestClient(app), factory
        finally:
            app.dependency_overrides.clear()
    get_settings.cache_clear()


def _seed_two_scans(factory, device_id: str, *, improve: bool, comparable: bool = True):
    """Create a user + two scans (prev lower, new higher when improve=True). Returns the new
    scan id. When comparable=False the new scan carries a lighting_note so C2 blocks it."""
    from datetime import datetime, timezone

    s = factory()
    try:
        user = User(device_id=device_id, level=2)
        s.add(user)
        s.flush()
        t0 = datetime(2026, 1, 1, tzinfo=timezone.utc)
        t1 = datetime(2026, 1, 8, tzinfo=timezone.utc)
        prev = _scan(user.id, eyebrow=20, skin=20, created_at=t0)
        new_eb = 70 if improve else 20
        new = _scan(user.id, eyebrow=new_eb, skin=20, created_at=t1)
        if not comparable:
            new.lighting_note = "backlit"
        s.add_all([prev, new])
        s.commit()
        return new.id
    finally:
        s.close()


def test_create_share_card_on_improvement(client_and_factory):
    client, factory = client_and_factory
    device_id = "dev-share-ok"
    scan_id = _seed_two_scans(factory, device_id, improve=True)

    resp = client.post(
        "/api/share", json={"scan_id": scan_id}, headers={"X-Device-Id": device_id}
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["token"]
    card = body["card"]
    assert card["kind"] == "before_after"
    assert card["level"] == 2
    # band transition present; no score anywhere
    assert any(a["direction"] == "up" for a in card["axes"])
    assert "total_score" not in resp.text
    assert "score_before" not in resp.text
    assert _FAKE_IMAGE_B64 not in resp.text

    # a row was persisted with the opaque token (no score/image columns exist on it)
    s = factory()
    try:
        rows = s.query(ShareCard).all()
        assert len(rows) == 1
        assert rows[0].token == body["token"]
    finally:
        s.close()


def test_no_improvement_returns_422(client_and_factory):
    client, factory = client_and_factory
    device_id = "dev-share-noimp"
    scan_id = _seed_two_scans(factory, device_id, improve=False)

    resp = client.post(
        "/api/share", json={"scan_id": scan_id}, headers={"X-Device-Id": device_id}
    )
    assert resp.status_code == 422
    assert resp.json()["error"] == "no_improvement_to_share"


def test_non_comparable_returns_422(client_and_factory):
    """C2: an up-move under different lighting is NOT a true improvement -> 422 (no fake brag)."""
    client, factory = client_and_factory
    device_id = "dev-share-noncomp"
    scan_id = _seed_two_scans(factory, device_id, improve=True, comparable=False)

    resp = client.post(
        "/api/share", json={"scan_id": scan_id}, headers={"X-Device-Id": device_id}
    )
    assert resp.status_code == 422
    assert resp.json()["error"] == "no_improvement_to_share"


def test_first_scan_has_no_prior_returns_422(client_and_factory):
    """A scan with no prior scan can't be a before/after -> 422."""
    client, factory = client_and_factory
    device_id = "dev-share-first"
    from datetime import datetime, timezone

    s = factory()
    try:
        user = User(device_id=device_id, level=1)
        s.add(user)
        s.flush()
        only = _scan(user.id, eyebrow=70, skin=70,
                     created_at=datetime(2026, 1, 1, tzinfo=timezone.utc))
        s.add(only)
        s.commit()
        scan_id = only.id
    finally:
        s.close()

    resp = client.post(
        "/api/share", json={"scan_id": scan_id}, headers={"X-Device-Id": device_id}
    )
    assert resp.status_code == 422


def test_create_is_device_scoped(client_and_factory):
    """Another device cannot mint a card off someone else's scan -> 404."""
    client, factory = client_and_factory
    owner = "dev-share-owner"
    scan_id = _seed_two_scans(factory, owner, improve=True)

    resp = client.post(
        "/api/share", json={"scan_id": scan_id}, headers={"X-Device-Id": "dev-attacker"}
    )
    assert resp.status_code == 404
    assert resp.json()["error"] == "scan_not_found"


def test_read_share_card_public(client_and_factory):
    client, factory = client_and_factory
    device_id = "dev-share-read"
    scan_id = _seed_two_scans(factory, device_id, improve=True)
    token = client.post(
        "/api/share", json={"scan_id": scan_id}, headers={"X-Device-Id": device_id}
    ).json()["token"]

    # No device header — a shared card is viewed by others (public read).
    resp = client.get(f"/api/share/{token}")
    assert resp.status_code == 200
    card = resp.json()["card"]
    assert card["kind"] == "before_after"
    assert any(a["direction"] == "up" for a in card["axes"])
    # constraint negative-checks on the public read
    assert "total_score" not in resp.text
    assert "score_before" not in resp.text
    assert "image" not in resp.text
    assert device_id not in resp.text


def test_read_tampered_token_is_404(client_and_factory):
    client, factory = client_and_factory
    device_id = "dev-share-tamper"
    scan_id = _seed_two_scans(factory, device_id, improve=True)
    token = client.post(
        "/api/share", json={"scan_id": scan_id}, headers={"X-Device-Id": device_id}
    ).json()["token"]

    body, sig = token.split(".")
    forged = base64.urlsafe_b64encode(b'{"level":99,"kind":"before_after"}').decode().rstrip("=")
    resp = client.get(f"/api/share/{forged}.{sig}")
    assert resp.status_code == 404
    assert resp.json()["error"] == "share_card_not_found"


def test_read_revoked_token_is_410(client_and_factory):
    client, factory = client_and_factory
    device_id = "dev-share-revoke"
    scan_id = _seed_two_scans(factory, device_id, improve=True)
    token = client.post(
        "/api/share", json={"scan_id": scan_id}, headers={"X-Device-Id": device_id}
    ).json()["token"]

    s = factory()
    try:
        row = s.query(ShareCard).filter(ShareCard.token == token).one()
        row.revoked = True
        s.commit()
    finally:
        s.close()

    resp = client.get(f"/api/share/{token}")
    assert resp.status_code == 410
    assert resp.json()["error"] == "share_card_revoked"
