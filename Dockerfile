# groom·pick 백엔드 컨테이너 (Railway 등 PaaS).
#
# 빌드 컨텍스트 = repo 루트. 이유: backend/requirements.txt 가 `-e ../engine` 로 엔진을 설치하므로
# 빌드 시 engine/ 과 backend/ 가 같은 상대 레이아웃(/app/engine, /app/backend)으로 있어야 한다.
# 엔진은 블랙박스(수정 0) — 그대로 복사만 한다. 런타임 의존성은 backend/requirements.txt 단일 출처
# (엔진 pyproject 는 deps 미선언이라 `-e ../engine` 는 패키지만 설치).
#
# Railway/Render: Dockerfile 경로 = 루트, $PORT 주입 → 0.0.0.0:$PORT 바인딩.
# 마이그레이션(alembic upgrade head)·seed 는 이미지에 넣지 않고 배포 후 별도 1회 실행(README/브리프).
FROM python:3.11-slim

# 파이썬 런타임 위생: .pyc 미생성, 로그 즉시 플러시(컨테이너 로그가 바로 보이게), pip 캐시 off.
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=8000

WORKDIR /app

# 1) 엔진 먼저 복사(거의 안 바뀜 → 레이어 캐시 유리). 블랙박스, 그대로 둔다.
COPY engine/ /app/engine/

# 2) 의존성 설치. 두 매니페스트를 함께 깐다:
#    - engine/requirements.txt: 엔진은 pyproject 에 deps 를 선언하지 않으므로(`-e ../engine` 는 패키지만
#      설치) 엔진이 런타임에 쓰는 라이브러리(특히 `import yaml` → engine/config/rubric.yaml 로드용
#      pyyaml, python-multipart 등)는 여기서만 나온다. 로컬은 scripts/setup 이 이걸 깔아 가려졌지만,
#      컨테이너에서 빠지면 첫 스캔 import 에서 ModuleNotFoundError 로 죽는다(블랙박스 계약).
#    - backend/requirements.txt: 서비스 deps + `-e ../engine`(패키지). `-e ../engine` 는 pip 실행 CWD
#      기준 상대경로라 /app/backend 에서 실행해야 ../engine == /app/engine 으로 해석된다.
COPY backend/requirements.txt /app/backend/requirements.txt
WORKDIR /app/backend
RUN pip install --upgrade pip \
 && pip install -r /app/engine/requirements.txt \
 && pip install -r requirements.txt

# 3) 백엔드 소스 복사(가장 자주 바뀜 → 마지막 레이어).
COPY backend/ /app/backend/

# Railway/PaaS 는 $PORT 를 주입한다. 0.0.0.0 바인딩 필수(컨테이너 외부 접근). 셸 형식으로 $PORT 확장.
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]
