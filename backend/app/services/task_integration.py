"""
Tích hợp Task Service (FastAPI) — gọi HTTP, không coupling DB.
Lỗi mạng/timeout không được làm fail request Django; chỉ log cảnh báo.
"""
from __future__ import annotations

import json
import logging
import os
from typing import Any, Mapping, Optional

logger = logging.getLogger(__name__)

DEFAULT_TIMEOUT = float(os.getenv("TASK_SERVICE_TIMEOUT", "3"))
MAX_ATTEMPTS = int(os.getenv("TASK_SERVICE_RETRY_ATTEMPTS", "3"))


def _service_config() -> tuple[str, Optional[str]]:
    base = (os.getenv("TASK_SERVICE_BASE_URL") or "").strip().rstrip("/")
    key = (os.getenv("TASK_SERVICE_API_KEY") or "").strip() or None
    return base, key


def create_task_from_event(data: Mapping[str, Any]) -> Optional[dict]:
    """
    Gửi payload JSON sang Task service POST /tasks.
    Trả về body JSON nếu thành công, None nếu bỏ qua hoặc lỗi.
    """
    base, api_key = _service_config()
    if not base:
        logger.debug("task_integration: TASK_SERVICE_BASE_URL không set — bỏ qua.")
        return None

    url = f"{base}/tasks"
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["X-API-Key"] = api_key

    payload = dict(data)
    # Chỉ tạo task khi có người phụ trách (để Task service có thể gửi Telegram đúng người).
    # Fail-soft: nếu thiếu assignee thì bỏ qua, không làm ảnh hưởng request cốt lõi Django.
    if payload.get("assignee_id") is None:
        logger.info("task_integration: bỏ qua create_task vì thiếu assignee_id (task_type=%s, source_id=%s)", payload.get("task_type"), payload.get("source_id"))
        return None
    last_exc: Optional[BaseException] = None
    try:
        import requests
    except ImportError:
        logger.warning("task_integration: thiếu package requests — cài requests để bật tích hợp Task.")
        return None

    for attempt in range(1, MAX_ATTEMPTS + 1):
        try:
            resp = requests.post(
                url,
                headers=headers,
                data=json.dumps(payload, default=str),
                timeout=DEFAULT_TIMEOUT,
            )
            if 200 <= resp.status_code < 300:
                try:
                    return resp.json()
                except ValueError:
                    return {"raw": resp.text}
            logger.warning(
                "task_integration: Task service trả HTTP %s (lần %s/%s): %s",
                resp.status_code,
                attempt,
                MAX_ATTEMPTS,
                resp.text[:500],
            )
        except Exception as exc:  # noqa: BLE001 — chủ đích nuốt và retry
            last_exc = exc
            logger.warning(
                "task_integration: lỗi gọi Task service (lần %s/%s): %s",
                attempt,
                MAX_ATTEMPTS,
                exc,
            )

    if last_exc:
        logger.warning(
            "task_integration: hết retry, không tạo được task từ event. Lỗi cuối: %s",
            last_exc,
        )
    return None
