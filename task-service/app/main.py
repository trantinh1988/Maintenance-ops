"""
Task microservice API. POST /tasks chỉ lưu DB + enqueue; không gọi Telegram đồng bộ.
"""
from __future__ import annotations

import logging
import logging.config
import os
from contextlib import asynccontextmanager

import httpx
import jwt
from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException, Query, status
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.database import SessionLocal, engine, get_db, ping_db
from app.metrics_redis import incr_tasks_created, render_prometheus_text
from app.models import Base, FailedNotification, IdempotencyKey, Task, TaskSystem
from app.queue import enqueue_send_telegram
from app.schema_migrate import ensure_sqlite_schema
from app.schemas import DlqItem, DlqSummary, TaskCreate, TaskCreateV2, TaskRead, TaskUpdate

LOG_PATH = settings.log_path

security = HTTPBearer(auto_error=False)
logger = logging.getLogger(__name__)

CONTENT_TYPE_LATEST = "text/plain; version=0.0.4; charset=utf-8"


def setup_logging() -> None:
    try:
        os.makedirs(os.path.dirname(LOG_PATH), exist_ok=True)
    except OSError:
        pass
    logging.config.dictConfig(
        {
            "version": 1,
            "disable_existing_loggers": False,
            "formatters": {
                "json": {
                    "()": "pythonjsonlogger.jsonlogger.JsonFormatter",
                    "fmt": "%(asctime)s %(name)s %(levelname)s %(message)s",
                },
                "simple": {"format": "%(levelname)s %(message)s"},
            },
            "handlers": {
                "file": {
                    "class": "logging.FileHandler",
                    "filename": LOG_PATH,
                    "formatter": "json",
                    "level": "INFO",
                },
                "console": {"class": "logging.StreamHandler", "formatter": "simple", "level": "INFO"},
            },
            "root": {"handlers": ["console", "file"], "level": "INFO"},
            "loggers": {"uvicorn": {"level": "INFO"}, "app": {"level": "INFO"}},
        }
    )


@asynccontextmanager
async def lifespan(app: FastAPI):
    setup_logging()
    Base.metadata.create_all(bind=engine)
    ensure_sqlite_schema()
    yield


app = FastAPI(title="Maintenance-Ops Task Service", version="1.0.0", lifespan=lifespan)

# Allow browser XHR from frontend container (localhost:3000).
_origins = [o.strip() for o in (settings.task_cors_allow_origins or "").split(",") if o.strip()]
if not _origins:
    _origins = ["http://localhost:3000"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def require_create_api_key(x_api_key: str | None = Header(None, alias="X-API-Key")) -> None:
    expected = (settings.task_api_key or "").strip()
    if not expected:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "TASK_API_KEY chưa cấu hình")
    if not x_api_key or x_api_key.strip() != expected:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid API key")


def _decode_jwt(token: str) -> dict:
    return jwt.decode(
        token,
        settings.jwt_secret,
        algorithms=[settings.jwt_algorithm],
        options={"verify_aud": False},
    )


def auth_jwt_or_api(
    x_api_key: str | None = Header(None, alias="X-API-Key"),
    creds: HTTPAuthorizationCredentials | None = Depends(security),
) -> dict:
    """Đọc danh sách / cập nhật: JWT (frontend) hoặc X-API-Key (service)."""
    exp = (settings.task_api_key or "").strip()
    if x_api_key and exp and x_api_key.strip() == exp:
        return {"sub": "service", "auth": "api_key"}
    if creds and creds.scheme.lower() == "bearer" and creds.credentials:
        try:
            payload = _decode_jwt(creds.credentials)
            return {**payload, "auth": "jwt"}
        except jwt.PyJWTError as exc:
            logger.warning("JWT không hợp lệ: %s", exc)
    raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Authentication required")


def notify_django_webhook(task_id: int) -> None:
    url = (settings.django_webhook_url or "").strip()
    secret = (settings.django_webhook_secret or "").strip()
    if not url or not secret:
        return
    db = SessionLocal()
    try:
        task = db.get(Task, task_id)
        if not task:
            return
        payload = {
            "task_id": task.id,
            "status": task.status,
            "source": task.source,
            "source_id": task.source_id,
            "task_type": task.task_type,
        }
        with httpx.Client(timeout=5.0) as client:
            r = client.post(
                url,
                json=payload,
                headers={"X-Task-Webhook-Secret": secret},
            )
        if r.status_code >= 400:
            logger.warning("webhook Django HTTP %s: %s", r.status_code, r.text[:300])
    except Exception as exc:  # noqa: BLE001
        logger.warning("webhook Django lỗi: %s", exc, exc_info=True)
    finally:
        db.close()


def _task_read_response(row: Task, status_code: int = status.HTTP_201_CREATED) -> JSONResponse:
    data = jsonable_encoder(TaskRead.model_validate(row))
    return JSONResponse(content=data, status_code=status_code)


def _fetch_telegram_chat_id(user_id: int) -> int | None:
    """
    Lấy chat_id từ Django qua GET /api/users/{id}/.
    Fail-soft: lỗi/mất mạng chỉ trả None (không enqueue Telegram).
    """
    if not user_id:
        return None
    internal_secret = (settings.task_service_django_internal_secret or "").strip()
    if not internal_secret:
        return None

    base = (settings.django_internal_base_url or "").strip().rstrip("/")
    if not base:
        return None
    url = f"{base}/users/{user_id}/"

    try:
        with httpx.Client(timeout=3.0) as client:
            r = client.get(url, headers={"X-Task-Service-Secret": internal_secret})
        if 200 <= r.status_code < 300:
            body = r.json() if r.text else {}
            chat_id = body.get("telegram_chat_id")
            try:
                return int(chat_id) if chat_id is not None else None
            except (TypeError, ValueError):
                return None
        logger.warning("task-service: GET %s HTTP %s", url, r.status_code)
        return None
    except Exception as exc:  # noqa: BLE001
        logger.warning("task-service: fetch telegram_chat_id failed: %s", exc, exc_info=True)
        return None


def _route_task_to_module_via_django_router(task_payload: dict) -> dict | None:
    """
    Task service gọi Django để tạo record module tương ứng.
    Trả về dict chứa ít nhất: { "source_id": int, "systems": [ {system_id, system_name}, ... ] }.
    """
    base = (settings.django_internal_base_url or "").strip().rstrip("/")
    if not base:
        return None

    url = f"{base}/task-router/route-task-to-module/"
    headers = {"Content-Type": "application/json"}
    secret = (settings.task_router_internal_secret or "").strip()
    if secret:
        headers["X-Task-Router-Secret"] = secret

    try:
        with httpx.Client(timeout=10.0) as client:
            r = client.post(url, json=task_payload, headers=headers)
        if 200 <= r.status_code < 300:
            return r.json() if r.text else {}
        # Non-2xx: trả về detail để caller (và UI) có thể nhìn thấy lỗi thật.
        logger.warning("task-service: router HTTP %s: %s", r.status_code, r.text[:300])
        if not r.text:
            return {"detail": f"router_http_{r.status_code}"}
        try:
            body = r.json()
            if isinstance(body, dict):
                return body
        except Exception:
            pass
        return {"detail": r.text[:500]}
    except Exception as exc:  # noqa: BLE001
        logger.warning("task-service: call django router failed: %s", exc, exc_info=True)
        return None


@app.get("/health")
def health():
    from redis import Redis

    redis_ok = False
    try:
        Redis.from_url(settings.redis_url).ping()
        redis_ok = True
    except Exception as exc:  # noqa: BLE001
        logger.warning("health: redis fail %s", exc)
    return {
        "status": "ok" if redis_ok and ping_db() else "degraded",
        "redis": redis_ok,
        "database": ping_db(),
    }


@app.post("/telegram/test")
def telegram_test(_: None = Depends(require_create_api_key)):
    """Gửi một tin nhắn thử — dùng nút Test trên trang cấu hình hệ thống."""
    from app.services.telegram_service import send_plain_text_message

    text = "✅ Maintenance-Ops: Kiểm tra Bot Telegram thành công."
    ok, err = send_plain_text_message(text, settings.telegram_bot_token, settings.telegram_chat_id)
    if not ok:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail=err or "Gửi thất bại")
    return {"ok": True, "detail": "Đã gửi tin thử nghiệm tới Telegram."}


@app.get("/metrics", response_class=Response)
def prometheus_metrics():
    """Prometheus scrape (mạng nội bộ / firewall)."""
    body = render_prometheus_text()
    return Response(content=body, media_type=CONTENT_TYPE_LATEST)


@app.get("/dlq/summary", response_model=DlqSummary)
def dlq_summary(
    db: Session = Depends(get_db),
    _auth: dict = Depends(auth_jwt_or_api),
    limit: int = Query(15, ge=1, le=50),
):
    unresolved_count = (
        db.query(FailedNotification).filter(FailedNotification.resolved.is_(False)).count()
    )
    recent_rows = (
        db.query(FailedNotification)
        .filter(FailedNotification.resolved.is_(False))
        .order_by(FailedNotification.created_at.desc())
        .limit(limit)
        .all()
    )
    items: list[DlqItem] = []
    for fn in recent_rows:
        t = db.get(Task, fn.task_id)
        items.append(
            DlqItem(
                id=fn.id,
                task_id=fn.task_id,
                error_message=fn.error_message,
                resolved=fn.resolved,
                created_at=fn.created_at,
                task_title=t.title if t else None,
            )
        )
    return DlqSummary(unresolved_count=unresolved_count, recent=items)


@app.patch("/dlq/{dlq_id}/resolve", response_model=DlqItem)
def dlq_resolve(
    dlq_id: int,
    db: Session = Depends(get_db),
    _auth: dict = Depends(auth_jwt_or_api),
):
    fn = db.get(FailedNotification, dlq_id)
    if not fn:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    fn.resolved = True
    db.add(fn)
    db.commit()
    db.refresh(fn)
    t = db.get(Task, fn.task_id)
    return DlqItem(
        id=fn.id,
        task_id=fn.task_id,
        error_message=fn.error_message,
        resolved=fn.resolved,
        created_at=fn.created_at,
        task_title=t.title if t else None,
    )


@app.post("/tasks")
def create_task(
    body: TaskCreate,
    db: Session = Depends(get_db),
    _: None = Depends(require_create_api_key),
    idempotency_key: str | None = Header(None, alias="Idempotency-Key"),
):
    idem = (idempotency_key or "").strip()[:128] or None
    if idem:
        link = db.query(IdempotencyKey).filter(IdempotencyKey.idempotency_key == idem).first()
        if link:
            existing = db.get(Task, link.task_id)
            if existing:
                changed = False
                if body.system_type_id is not None and existing.system_type_id != body.system_type_id:
                    existing.system_type_id = body.system_type_id
                    changed = True
                if body.system_type_display is not None and existing.system_type_display != body.system_type_display:
                    existing.system_type_display = body.system_type_display
                    changed = True
                if existing.telegram_chat_id is None and body.assignee_id is not None:
                    chat_id = _fetch_telegram_chat_id(body.assignee_id)
                    if chat_id is not None:
                        existing.telegram_chat_id = chat_id
                        changed = True
                if changed:
                    db.add(existing)
                    db.commit()
                    db.refresh(existing)
                return _task_read_response(existing, status.HTTP_200_OK)

    if body.source_id is not None:
        hit = (
            db.query(Task)
            .filter(
                Task.source == body.source,
                Task.task_type == body.task_type,
                Task.source_id == body.source_id,
            )
            .first()
        )
        if hit:
            changed = False
            if body.system_type_id is not None and hit.system_type_id != body.system_type_id:
                hit.system_type_id = body.system_type_id
                changed = True
            if body.system_type_display is not None and hit.system_type_display != body.system_type_display:
                hit.system_type_display = body.system_type_display
                changed = True
            if hit.telegram_chat_id is None and body.assignee_id is not None:
                chat_id = _fetch_telegram_chat_id(body.assignee_id)
                if chat_id is not None:
                    hit.telegram_chat_id = chat_id
                    changed = True
            if changed:
                db.add(hit)
                db.commit()
                db.refresh(hit)
            return _task_read_response(hit, status.HTTP_200_OK)

    telegram_chat_id: int | None = None
    if body.assignee_id is not None:
        telegram_chat_id = _fetch_telegram_chat_id(body.assignee_id)

    row = Task(
        title=body.title,
        description=body.description,
        task_type=body.task_type,
        building_id=body.building_id,
        system_type_id=body.system_type_id,
        assignee_id=body.assignee_id,
        assignee_display=body.assignee_display,
        building_display=body.building_display,
        system_type_display=body.system_type_display,
        source=body.source,
        source_id=body.source_id,
        due_time=body.due_time,
        telegram_chat_id=telegram_chat_id,
        status="pending",
    )
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        hit = (
            db.query(Task)
            .filter(
                Task.source == body.source,
                Task.task_type == body.task_type,
                Task.source_id == body.source_id,
            )
            .first()
        )
        if hit:
            return _task_read_response(hit, status.HTTP_200_OK)
        raise
    db.refresh(row)

    if idem:
        try:
            db.add(IdempotencyKey(idempotency_key=idem, task_id=row.id))
            db.commit()
        except IntegrityError:
            db.rollback()

    incr_tasks_created()
    if row.telegram_chat_id is not None:
        try:
            enqueue_send_telegram(row.id)
        except Exception as exc:  # noqa: BLE001 — không rollback task đã tạo
            logger.error("enqueue_send_telegram lỗi: %s", exc, exc_info=True)
    else:
        logger.info("task-service: skip enqueue telegram task_id=%s (no linked chat_id)", row.id)

    return _task_read_response(row, status.HTTP_201_CREATED)


@app.post("/tasks/v2", response_model=TaskRead, status_code=status.HTTP_201_CREATED)
def create_task_v2(
    body: TaskCreateV2,
    db: Session = Depends(get_db),
    _auth: dict = Depends(auth_jwt_or_api),
    idempotency_key: str | None = Header(None, alias="Idempotency-Key"),
):
    """
    Task trung tâm (chuẩn hoá):
    - building_id bắt buộc
    - system_ids (>=1) bắt buộc
    - start_time < end_time bắt buộc
    - task_type có thể gồm: maintenance|incident|construction|repair
    """
    idem = (idempotency_key or "").strip()[:128] or None
    if idem:
        link = db.query(IdempotencyKey).filter(IdempotencyKey.idempotency_key == idem).first()
        if link:
            existing = db.get(Task, link.task_id)
            if existing:
                return _task_read_response(existing, status.HTTP_200_OK)

    # Router module record (Django) trước, để Task có source_id liên kết.
    router_payload = {
        "title": body.title,
        "description": body.description,
        "task_type": body.task_type,
        "building_id": body.building_id,
        "system_ids": body.system_ids,
        "start_time": body.start_time.isoformat(),
        "end_time": body.end_time.isoformat(),
        "assignee_id": body.assignee_id,
        "source": body.source,
        "idempotency_key": idem,
    }
    router_res = _route_task_to_module_via_django_router(router_payload)
    if not router_res or not router_res.get("source_id"):
        detail = ""
        if isinstance(router_res, dict):
            detail = str(router_res.get("detail") or "")
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY,
            detail=f"Django router tạo module thất bại{(': ' + detail) if detail else ''}",
        )

    source_id = int(router_res["source_id"])

    systems = router_res.get("systems") or []
    systems_map = {int(s.get("system_id")): s.get("system_name") for s in systems if s.get("system_id") is not None}
    first_system_id = body.system_ids[0]
    first_system_name = systems_map.get(first_system_id) or (body.system_names[0] if body.system_names else None) or str(first_system_id)

    telegram_chat_id = _fetch_telegram_chat_id(body.assignee_id)

    # Task service lưu thêm fields hiển thị nếu Django router trả về.
    building_display = router_res.get("building_display")
    assignee_display = router_res.get("assignee_display")

    row = Task(
        title=body.title,
        description=body.description,
        task_type=body.task_type,
        building_id=body.building_id,
        system_type_id=first_system_id,
        system_type_display=first_system_name,
        assignee_id=body.assignee_id,
        assignee_display=assignee_display,
        building_display=building_display,
        source=body.source,
        source_id=source_id,
        start_time=body.start_time,
        end_time=body.end_time,
        telegram_chat_id=telegram_chat_id,
        status="pending",
    )
    db.add(row)
    db.commit()
    db.refresh(row)

    # Bổ sung bảng task_systems
    for sid in body.system_ids:
        sid_int = int(sid)
        s_name = systems_map.get(sid_int) or (body.system_names[body.system_ids.index(sid)] if body.system_names else None) or str(sid_int)
        db.add(TaskSystem(task_id=row.id, system_id=sid_int, system_name=s_name))
    db.commit()

    if idem:
        try:
            db.add(IdempotencyKey(idempotency_key=idem, task_id=row.id))
            db.commit()
        except IntegrityError:
            db.rollback()

    incr_tasks_created()
    if telegram_chat_id is not None:
        try:
            enqueue_send_telegram(row.id)
        except Exception as exc:  # noqa: BLE001
            logger.error("enqueue_send_telegram lỗi: %s", exc, exc_info=True)

    # Trả về kèm hệ thống để client/telegram service dễ hiển thị
    sys_rows = (
        db.query(TaskSystem)
        .filter(TaskSystem.task_id == row.id)
        .all()
    )
    sys_payload = [{"system_id": s.system_id, "system_name": s.system_name} for s in sys_rows]
    data = jsonable_encoder(TaskRead.model_validate(row))
    data["systems"] = sys_payload
    return JSONResponse(content=data, status_code=status.HTTP_201_CREATED)


@app.get("/tasks", response_model=list[TaskRead])
def list_tasks(
    db: Session = Depends(get_db),
    _auth: dict = Depends(auth_jwt_or_api),
    task_type: str | None = Query(None),
    status_filter: str | None = Query(None, alias="status"),
    limit: int = Query(100, ge=1, le=500),
):
    q = db.query(Task).order_by(Task.id.desc())
    if task_type:
        q = q.filter(Task.task_type == task_type)
    if status_filter:
        q = q.filter(Task.status == status_filter)
    return q.limit(limit).all()


@app.get("/tasks/{task_id}", response_model=TaskRead)
def get_task(
    task_id: int,
    db: Session = Depends(get_db),
    _auth: dict = Depends(auth_jwt_or_api),
):
    row = db.get(Task, task_id)
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    return row


@app.patch("/tasks/{task_id}", response_model=TaskRead)
def patch_task(
    task_id: int,
    body: TaskUpdate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    _auth: dict = Depends(auth_jwt_or_api),
):
    row = db.get(Task, task_id)
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    if body.status is not None:
        row.status = body.status
    db.add(row)
    db.commit()
    db.refresh(row)
    background_tasks.add_task(notify_django_webhook, row.id)
    return row
