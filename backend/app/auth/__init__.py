"""인증 seam (Phase 1: 자리표시자 — 어떤 엔드포인트도 수정하지 않음).

현재(Phase 1):
    요청 주체 = 익명 device_id (X-Device-Id 헤더). 기존 엔드포인트의
    `app.main._require_device_id` 의존성이 사실상 이 역할을 한다. 무오류 이주
    원칙에 따라 Phase 1에서는 그 흐름을 건드리지 않는다.

다음(Phase 2):
    Supabase Auth(JWT, 카카오 포함) 검증을 이 모듈의 `resolve_principal`로
    구현하고, 엔드포인트를 점진적으로 device_id 의존성 → 이 인터페이스로 이행한다.
    그러면 인증 공급자가 바뀌어도 핸들러 본문은 바뀌지 않는다.

이 모듈은 그 이행 지점을 명시하는 '계약'일 뿐, 지금은 import되지 않는다.
"""

from __future__ import annotations

from typing import Protocol


class Principal(Protocol):
    """요청 주체. Phase 1=device_id, Phase 2=인증된 사용자(+device_id)."""

    device_id: str
    user_id: str | None
