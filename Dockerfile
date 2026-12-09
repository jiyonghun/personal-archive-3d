FROM python:3.13-slim@sha256:168d3a5d10f2152f8e8d77b6843ac82c22a846cfefeef7afdf9aa630404e82a7 AS base
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
FROM base AS slide-renderer
RUN apt-get update && apt-get install -y --no-install-recommends libreoffice-impress fonts-nanum \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 10001 --no-create-home archive \
    && install -d -m 0700 -o archive -g archive /run/archive-slides
COPY server/slide_renderer.py server/slide_renderer.py
USER archive
CMD ["python", "-m", "server.slide_renderer"]

FROM base AS web
COPY requirements.lock .
RUN apt-get update && apt-get install -y --no-install-recommends catdoc=1:0.95-6 fonts-nanum \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir --disable-pip-version-check -r requirements.lock \
    && useradd --uid 10001 --no-create-home archive \
    && install -d -m 0700 -o archive -g archive /auth /data /run/archive-slides
COPY server/ server/
COPY web/ web/
USER archive
CMD ["uvicorn", "server.app:production", "--factory", "--host", "0.0.0.0", "--port", "8000", "--no-access-log", "--no-proxy-headers"]
