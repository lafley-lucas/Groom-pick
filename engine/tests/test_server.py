"""Server smoke tests — use mock client so no real API call happens."""

import base64
import json
import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(monkeypatch, tmp_path):
    monkeypatch.setenv("VISION_CLIENT", "mock")
    monkeypatch.setenv("FEEDBACK_LOG", str(tmp_path / "feedback.jsonl"))
    # build_default_client() reads VISION_CLIENT at call time so importing the app is fine.
    from newlook_engine.server import create_app

    return TestClient(create_app())


def _tiny_image_b64() -> str:
    # 1x1 transparent PNG — enough to satisfy base64 sanity check.
    raw = bytes.fromhex(
        "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4"
        "890000000d49444154789c6300010000000500010d0a2db40000000049454e44"
        "ae426082"
    )
    return base64.b64encode(raw).decode()


def test_health(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_scan_happy_path(client):
    res = client.post(
        "/api/scan",
        json={"image": _tiny_image_b64(), "media_type": "image/png"},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["prompt_version"].startswith("v2")
    assert "overall_score" in body
    assert body["result"]["eyebrow"]["score"] >= 0


def test_scan_rejects_bad_base64(client):
    res = client.post(
        "/api/scan",
        json={"image": "!!not base64!!", "media_type": "image/png"},
    )
    assert res.status_code == 400


def test_feedback_logs_split_fields(client, tmp_path):
    log_path = Path(os.environ["FEEDBACK_LOG"])
    res = client.post(
        "/api/feedback",
        json={
            "scan_id": "scan_test",
            "prompt_version": "v2.0.0",
            "overall_score": 65,
            "felt_score_ok": True,
            "felt_obs_ok": False,
        },
    )
    assert res.status_code == 200
    line = log_path.read_text(encoding="utf-8").strip().splitlines()[-1]
    record = json.loads(line)
    assert record["felt_score_ok"] is True
    assert record["felt_obs_ok"] is False  # C1: split, not conflated
