# syntax=docker/dockerfile:1
FROM python:3.12-slim

# PyPI can be slow; avoid default 15s read timeouts on large wheels.
ENV PIP_DEFAULT_TIMEOUT=300 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    DEBIAN_FRONTEND=noninteractive

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc \
    default-libmysqlclient-dev \
    default-mysql-client \
    pkg-config \
    curl \
    libglib2.0-0 \
    tesseract-ocr \
    tesseract-ocr-vie \
    tesseract-ocr-eng \
    fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

# sharing=locked: backend, backup-cron và plan-cache-warmer build song song
# cùng mount /root/.cache/pip. sharing=shared (mặc định) ghi cache đồng thời
# và làm pip đứt stream (BrokenPipeError 32).
# Không dùng $() / $$ — BuildKit trên VPS giữ nguyên $$ rồi dash báo "(" unexpected.
RUN --mount=type=cache,target=/root/.cache/pip,sharing=locked \
    pip install --timeout=300 --retries=10 setuptools==69.5.1 \
    || (echo "pip setuptools retry 2" && sleep 8 && pip install --timeout=300 --retries=10 setuptools==69.5.1) \
    || (echo "pip setuptools retry 3" && sleep 16 && pip install --timeout=300 --retries=10 setuptools==69.5.1) \
    || (echo "pip setuptools retry 4" && sleep 24 && pip install --timeout=300 --retries=10 setuptools==69.5.1) \
    || (echo "pip setuptools retry 5" && sleep 32 && pip install --timeout=300 --retries=10 setuptools==69.5.1)

COPY requirements.txt .

RUN --mount=type=cache,target=/root/.cache/pip,sharing=locked \
    pip install --timeout=300 --retries=10 -r requirements.txt \
    || (echo "pip requirements retry 2" && sleep 8 && pip install --timeout=300 --retries=10 -r requirements.txt) \
    || (echo "pip requirements retry 3" && sleep 16 && pip install --timeout=300 --retries=10 -r requirements.txt) \
    || (echo "pip requirements retry 4" && sleep 24 && pip install --timeout=300 --retries=10 -r requirements.txt) \
    || (echo "pip requirements retry 5" && sleep 32 && pip install --timeout=300 --retries=10 -r requirements.txt)

COPY . .

EXPOSE 8000

# Không migrate ở đây: docker-compose.yml chạy migrate một lần trong service `migrator`
# (backend / worker chờ nó xong). CMD này chỉ dùng khi chạy image không qua compose.
CMD ["sh", "-c", "python manage.py collectstatic --noinput -v 0 && exec gunicorn maintenance_ops.wsgi:application --bind 0.0.0.0:8000 --workers 4 --worker-class sync --timeout 120 --graceful-timeout 120 --keep-alive 5 --max-requests 2000 --max-requests-jitter 200 --worker-tmp-dir /dev/shm --preload --log-level info"]
