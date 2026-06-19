"""GET /api/instrument/{instrument_id} — 문항 렌더용 엔드포인트 테스트.

점수·types·routing 미노출. 표시 전용 필드(id, axis, order, text, options)만.
"""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.db import Base, get_session
from app.main import create_app


@pytest.fixture
def client():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, future=True, expire_on_commit=False)

    def _override_session():
        s = TestingSession()
        try:
            yield s
        finally:
            s.close()

    app = create_app()
    app.dependency_overrides[get_session] = _override_session
    try:
        yield TestClient(app), TestingSession
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


def test_get_instrument_returns_questions_without_scores(client):
    c, _ = client
    r = c.get("/api/instrument/baumann_male_64")
    assert r.status_code == 200
    body = r.json()
    assert len(body["questions"]) == 64
    q = body["questions"][0]
    assert set(q.keys()) == {"id", "axis", "order", "text", "options"}
    # 점수 미노출
    assert all(set(o.keys()) == {"id", "label"} for o in q["options"])
    assert "OD" in body["axes"]


def test_get_instrument_unknown_404(client):
    c, _ = client
    assert c.get("/api/instrument/nope").status_code == 404
