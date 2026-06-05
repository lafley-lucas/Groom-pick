"""FastAPI app — validation harness for the engine.

Wraps analyze_selfie() in a single POST /api/scan endpoint and serves a small static
HTML page so the engine can be exercised in a browser before the real client exists.

Spec §7 step 3: validation client logs felt_score_ok / felt_obs_ok split (C1).
The split is stored to a local JSONL file in this prototype — STAGE 2 replaces this
with the Scan table.
"""

from __future__ import annotations

import base64
import json
import logging
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from newlook_engine.engine import (
    ResponseParseError,
    SchemaValidationError,
    VisionCallError,
    analyze_selfie,
)
from newlook_engine.types import MediaType

logger = logging.getLogger("newlook_engine.server")

_STATIC_DIR = Path(__file__).resolve().parents[2] / "static"
_DEFAULT_FEEDBACK_LOG = _STATIC_DIR.parent / "logs" / "feedback.jsonl"


def _feedback_log_path() -> Path:
    """Read FEEDBACK_LOG lazily so tests can monkeypatch the env var per-fixture."""
    return Path(os.environ.get("FEEDBACK_LOG", _DEFAULT_FEEDBACK_LOG))


class ScanRequest(BaseModel):
    image: str = Field(min_length=1)
    media_type: MediaType


class FeedbackRequest(BaseModel):
    """Spec C1: score-felt-correct vs observation-felt-correct stored separately.

    A user can love their score but think the observations were wrong (or vice versa).
    Conflating them as a single 'accuracy' boolean was the v1 mistake.
    """

    scan_id: str
    prompt_version: str
    overall_score: int
    felt_score_ok: bool | None = None
    felt_obs_ok: bool | None = None


def _decode_image_size(image_b64: str) -> int:
    try:
        return len(base64.b64decode(image_b64, validate=True))
    except Exception:  # noqa: BLE001
        return 0


def create_app() -> FastAPI:
    app = FastAPI(title="NewLook Engine", version="0.1.0")

    @app.get("/api/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.post("/api/scan")
    async def scan(req: ScanRequest) -> JSONResponse:
        size_bytes = _decode_image_size(req.image)
        if size_bytes == 0:
            raise HTTPException(status_code=400, detail="image must be valid base64")
        if size_bytes > 10 * 1024 * 1024:  # 10 MB hard cap
            raise HTTPException(status_code=413, detail="image too large (>10MB)")

        try:
            outcome = await analyze_selfie(req.image, req.media_type)
        except VisionCallError as exc:
            logger.error("vision call error: %s", exc)
            raise HTTPException(status_code=502, detail="vision provider failed") from exc
        except ResponseParseError as exc:
            raise HTTPException(
                status_code=502,
                detail={"error": "parse_failed", "raw_excerpt": exc.raw_excerpt},
            ) from exc
        except SchemaValidationError as exc:
            raise HTTPException(
                status_code=502,
                detail={"error": "schema_invalid", "raw_excerpt": exc.raw_excerpt},
            ) from exc

        scan_id = f"scan_{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S%f')}"
        body = {
            "scan_id": scan_id,
            "prompt_version": outcome.prompt_version,
            "model": outcome.model,
            "result": outcome.result.model_dump(),
            "overall_score": outcome.result.overall_score,
        }
        return JSONResponse(body)

    @app.post("/api/feedback")
    async def feedback(req: FeedbackRequest, request: Request) -> dict[str, str]:
        log_path = _feedback_log_path()
        log_path.parent.mkdir(parents=True, exist_ok=True)
        record = {
            "received_at": datetime.now(timezone.utc).isoformat(),
            **req.model_dump(),
            "user_agent": request.headers.get("user-agent", ""),
        }
        with log_path.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(record, ensure_ascii=False) + "\n")
        return {"status": "logged"}

    app.mount("/", StaticFiles(directory=_STATIC_DIR, html=True), name="static")

    return app


app = create_app()
