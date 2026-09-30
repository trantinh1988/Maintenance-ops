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
    && rm -rf /var/lib/apt/lists/*

# sharing=locked: backend, backup-cron và plan-cache-warmer build song song
# cùng mount /root/.cache/pip. sharing=shared (mặc định) ghi cache đồng thời
# và làm pip đứt stream (BrokenPipeError 32).
# Vòng lặp bắt lỗi mạng tạm tới PyPI — --retries của pip không luôn retry OSError này.
RUN --mount=type=cache,target=/root/.cache/pip,sharing=locked \
    n=0; \
    until pip install --timeout=300 --retries=10 setuptools==69.5.1; do \
      n=$$((n+1)); \
      if [ "$$n" -ge 5 ]; then exit 1; fi; \
      echo "pip setuptools failed (attempt $$n), retrying..."; \
      sleep $$((n*8)); \
    done

COPY requirements.txt .

RUN --mount=type=cache,target=/root/.cache/pip,sharing=locked \
    n=0; \
    until pip install --timeout=300 --retries=10 -r requirements.txt; do \
      n=$$((n+1)); \
      if [ "$$n" -ge 5 ]; then exit 1; fi; \
      echo "pip requirements failed (attempt $$n), retrying..."; \
      sleep $$((n*8)); \
    done

COPY . .

RUN chmod +x /app/entrypoint.sh

EXPOSE 8000

#ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["sh", "-c", "python manage.py sync_migrations && python manage.py init_db && python manage.py ensure_default_admin && python manage.py collectstatic --noinput && gunicorn maintenance_ops.wsgi:application --bind 0.0.0.0:8000 --workers 4 --worker-class sync --timeout 120 --graceful-timeout 120 --keep-alive 5 --max-requests 2000 --max-requests-jitter 200 --worker-tmp-dir /dev/shm --preload --log-level info"]
