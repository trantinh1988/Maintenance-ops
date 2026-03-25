"""
Telegram bot for task binding (/start) and completion (/done).

Không truy cập trực tiếp DB Django; bot gọi Django API:
- POST /api/telegram/accept-token/
- GET  /api/telegram/user-by-chat-id/<chat_id>/

Bot cập nhật task qua Task service API:
- PATCH /tasks/{task_id} (X-API-Key)

Sau khi Task service đổi status, Task service sẽ sync ngược Django qua webhook/sync endpoint.
"""

from __future__ import annotations

import logging
import re
from typing import Optional

import httpx
from telegram import Update
from telegram.ext import Application, CommandHandler, ContextTypes

from app.config import settings

logger = logging.getLogger(__name__)


def _django_api_base() -> str:
    return (settings.django_internal_base_url or "").strip().rstrip("/")


def _task_api_base() -> str:
    return (settings.task_service_internal_base_url or "").strip().rstrip("/")


def _bot_internal_secret() -> str:
    return (settings.task_telegram_internal_secret or "").strip()


def _headers() -> dict[str, str]:
    return {"X-API-Key": settings.task_api_key}


async def start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not update.effective_chat or update.effective_chat.id is None:
        return
    chat_id = int(update.effective_chat.id)
    text = (update.message.text or "").strip() if update.message else ""

    # /start <token>
    # Telegram dùng cú pháp: /start <payload> (có dấu cách). Regex cần dùng '\s' (whitespace),
    # không dùng '\\s' (ký tự backslash + s).
    m = re.match(r"^/start\s+(.+)$", text, flags=re.IGNORECASE)
    token = m.group(1).strip() if m else ""

    if not token:
        await update.message.reply_text("Vui lòng dùng link liên kết Telegram để kích hoạt.", quote=True)
        return

    base = _django_api_base()
    url = f"{base}/telegram/accept-token/"

    payload = {"token": token, "chat_id": chat_id}
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            r = await client.post(url, json=payload)
        if 200 <= r.status_code < 300:
            body = r.json() if r.text else {}
            detail = body.get("detail") or "Liên kết thành công"
            await update.message.reply_text(detail, quote=True)
        else:
            detail = None
            try:
                detail = r.json().get("detail")
            except Exception:
                detail = r.text[:200]
            await update.message.reply_text(detail or "Liên kết thất bại", quote=True)
    except Exception as exc:  # noqa: BLE001
        logger.exception("telegram bot /start error: %s", exc)
        await update.message.reply_text("Lỗi hệ thống khi liên kết. Thử lại sau.", quote=True)


async def done(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not update.effective_chat or update.effective_chat.id is None or not update.message:
        return
    chat_id = int(update.effective_chat.id)

    # /done <task_id>
    text = (update.message.text or "").strip()
    parts = text.split()
    if len(parts) < 2:
        await update.message.reply_text("Cú pháp: /done <task_id>", quote=True)
        return

    try:
        task_id = int(parts[1].strip())
    except (TypeError, ValueError):
        await update.message.reply_text("task_id không hợp lệ.", quote=True)
        return

    # 1) map chat_id -> user_id (Django)
    user_id = await _resolve_user_id_by_chat_id(chat_id)
    if not user_id:
        await update.message.reply_text("Bạn chưa liên kết Telegram với tài khoản hệ thống.", quote=True)
        return

    # 2) load task (Task service)
    task = await _get_task(task_id)
    if not task:
        await update.message.reply_text("Không tìm thấy task.", quote=True)
        return

    # 3) kiểm tra đúng người
    assignee_id = task.get("assignee_id")
    if assignee_id is None:
        await update.message.reply_text("Task này không có người phụ trách.", quote=True)
        return
    if int(assignee_id) != int(user_id):
        await update.message.reply_text("Bạn không có quyền cập nhật task này.", quote=True)
        return

    # 4) update task DONE (Task service)
    try:
        await _patch_task_status(task_id, "done")
        await update.message.reply_text(f"Đã đánh dấu DONE cho task #{task_id}.", quote=True)
    except Exception as exc:  # noqa: BLE001
        logger.exception("telegram bot /done patch error: %s", exc)
        await update.message.reply_text("Cập nhật DONE thất bại. Thử lại sau.", quote=True)


async def _resolve_user_id_by_chat_id(chat_id: int) -> Optional[int]:
    secret = _bot_internal_secret()
    base = _django_api_base()
    url = f"{base}/telegram/user-by-chat-id/{chat_id}/"
    headers = {"X-Telegram-Bot-Internal-Secret": secret} if secret else {}
    async with httpx.AsyncClient(timeout=8.0) as client:
        r = await client.get(url, headers=headers)
    if 200 <= r.status_code < 300:
        body = r.json() if r.text else {}
        uid = body.get("user_id")
        try:
            return int(uid) if uid is not None else None
        except (TypeError, ValueError):
            return None
    return None


async def _get_task(task_id: int) -> Optional[dict]:
    base = _task_api_base()
    url = f"{base}/tasks/{task_id}"
    async with httpx.AsyncClient(timeout=8.0) as client:
        r = await client.get(url, headers=_headers())
    if 200 <= r.status_code < 300:
        return r.json() if r.text else None
    return None


async def _patch_task_status(task_id: int, status: str) -> None:
    base = _task_api_base()
    url = f"{base}/tasks/{task_id}"
    async with httpx.AsyncClient(timeout=8.0) as client:
        r = await client.patch(url, headers=_headers(), json={"status": status})
    if not (200 <= r.status_code < 300):
        detail = None
        try:
            detail = r.json().get("detail")
        except Exception:
            detail = r.text[:200]
        raise RuntimeError(detail or f"HTTP {r.status_code}")


def main() -> None:
    token = settings.telegram_bot_token
    if not token:
        # Fail-soft để container không crash/restart loop khi cấu hình chưa sẵn sàng.
        # Khi thiếu token thì bot không thể polling Telegram, nhưng các service khác vẫn chạy được.
        logger.error("TELEGRAM_BOT_TOKEN chưa được cấu hình — task-bot sẽ bị tắt.")
        import time

        while True:
            time.sleep(3600)

    app = Application.builder().token(token).build()

    app.add_handler(CommandHandler("start", start))
    app.add_handler(CommandHandler("done", done))

    logger.info("telegram bot starting (polling)")
    app.run_polling(allowed_updates=Update.ALL_TYPES, close_loop=False)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()

