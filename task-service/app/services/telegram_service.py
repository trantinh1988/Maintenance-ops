"""
Gửi thông báo Telegram — không raise ra ngoài; chỉ log lỗi.
"""
from __future__ import annotations

import logging
from datetime import datetime
from typing import Any, Mapping

import httpx

logger = logging.getLogger(__name__)

TYPE_VI = {
    "maintenance": "Bảo trì",
    "repair": "Sửa chữa",
    "incident": "Sự cố",
    "construction": "Thi công",
}


def _format_dt(value: Any) -> str:
    if value is None:
        return "-"
    if isinstance(value, datetime):
        return value.isoformat()
    return str(value)


def send_task_notification(task: Mapping[str, Any], bot_token: str, chat_id: str) -> bool:
    """
    Định dạng theo spec. Trả True nếu Telegram API 200.
    """
    if not bot_token or not chat_id:
        logger.warning("telegram_service: thiếu TELEGRAM_BOT_TOKEN hoặc TELEGRAM_CHAT_ID — bỏ qua gửi.")
        return False

    title = task.get("title") or "-"
    raw_type = task.get("task_type") or "-"
    task_type = TYPE_VI.get(str(raw_type), raw_type)
    task_id = task.get("id") or "-"

    building_id = task.get("building_id")
    b_disp = task.get("building_display")
    building_line = b_disp if b_disp else (str(building_id) if building_id is not None else "-")

    assignee_id = task.get("assignee_id")
    a_disp = task.get("assignee_display")
    assignee_line = a_disp if a_disp else (str(assignee_id) if assignee_id is not None else "-")

    due_time = task.get("due_time")
    start_time = task.get("start_time")
    end_time = task.get("end_time")

    systems = task.get("systems")  # list[str] | list[dict]
    system_line = "-"
    if isinstance(systems, list) and systems:
        parts = []
        for s in systems:
            if isinstance(s, dict):
                v = s.get("system_name") or s.get("name") or str(s.get("system_id") or "")
                v = str(v).strip() if v is not None else ""
                if v:
                    parts.append(v)
            else:
                v = str(s).strip()
                if v:
                    parts.append(v)
        if parts:
            system_line = ", ".join(parts[:6]) + ("..." if len(parts) > 6 else "")
    else:
        # Fallback legacy
        system_type_id = task.get("system_type_id")
        s_disp = task.get("system_type_display")
        system_line = s_disp if s_disp else (str(system_type_id) if system_type_id is not None else "-")

    systems_section = system_line
    if start_time and end_time:
        time_section = f"{_format_dt(start_time)} → {_format_dt(end_time)}"
    else:
        time_section = f"Deadline: {_format_dt(due_time)}"

    text = (
        f"📌 Task: {title}\n"
        f"🆔 ID: {task_id}\n"
        f"\n"
        f"🏢 Công trình: {building_line}\n"
        f"⚙️ Hệ: {systems_section}\n"
        f"📂 Loại: {task_type}\n"
        f"\n"
        f"⏰ {time_section}\n"
        f"\n"
        f"👷 Người: {assignee_line}\n"
        f"\n"
        f"👉 /done {task_id}"
    )

    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    payload = {"chat_id": chat_id, "text": text}

    try:
        with httpx.Client(timeout=15.0) as client:
            resp = client.post(url, json=payload)
        if resp.status_code == 200:
            return True
        logger.error(
            "telegram_service: Telegram HTTP %s — %s",
            resp.status_code,
            resp.text[:500],
        )
        return False
    except Exception as exc:  # noqa: BLE001
        logger.error("telegram_service: lỗi gửi Telegram: %s", exc, exc_info=True)
        return False


def send_plain_text_message(text: str, bot_token: str, chat_id: str) -> tuple[bool, str]:
    """Gửi một chuỗi tùy ý. Trả (True, '') hoặc (False, lỗi ngắn)."""
    if not bot_token or not chat_id:
        return False, "Thiếu TELEGRAM_BOT_TOKEN hoặc TELEGRAM_CHAT_ID"
    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    try:
        with httpx.Client(timeout=15.0) as client:
            resp = client.post(url, json={"chat_id": chat_id, "text": text})
        if resp.status_code == 200:
            return True, ""
        return False, f"HTTP {resp.status_code}: {resp.text[:200]}"
    except Exception as exc:  # noqa: BLE001
        logger.error("telegram_service send_plain: %s", exc, exc_info=True)
        return False, str(exc)[:200]
