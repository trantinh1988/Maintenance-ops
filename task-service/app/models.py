from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Index, Integer, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


def utcnow():
    return datetime.now(timezone.utc)


class Task(Base):
    __tablename__ = "tasks"
    __table_args__ = (
        Index(
            "ux_task_natural_key",
            "source",
            "task_type",
            "source_id",
            unique=True,
            sqlite_where=text("source_id IS NOT NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    title: Mapped[str] = mapped_column(String(500), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    task_type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    building_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    system_type_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    assignee_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    # Nhãn hiển thị do Django gửi kèm (tránh Task service gọi ngược API)
    assignee_display: Mapped[str | None] = mapped_column(String(255), nullable=True)
    building_display: Mapped[str | None] = mapped_column(String(255), nullable=True)
    system_type_display: Mapped[str | None] = mapped_column(String(255), nullable=True)

    source: Mapped[str] = mapped_column(String(64), nullable=False, default="maintenance_ops", index=True)
    source_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    # Legacy deadline support (được một số luồng cũ dùng).
    due_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Chuẩn hoá Task trung tâm
    start_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    end_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    telegram_chat_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)

    status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending", index=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utcnow,
        onupdate=lambda: datetime.now(timezone.utc),
    )

    telegram_last_error: Mapped[str | None] = mapped_column(String(500), nullable=True)
    telegram_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    telegram_try_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    reminder_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class FailedNotification(Base):
    """Dead-letter: gửi Telegram thất bại sau hết retry."""

    __tablename__ = "failed_notifications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    task_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    error_message: Mapped[str] = mapped_column(String(500), nullable=False)
    resolved: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class IdempotencyKey(Base):
    """Ánh xạ Idempotency-Key (client) → task đã tạo."""

    __tablename__ = "idempotency_keys"

    idempotency_key: Mapped[str] = mapped_column(String(128), primary_key=True)
    task_id: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class TaskSystem(Base):
    __tablename__ = "task_systems"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    task_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    system_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    system_name: Mapped[str | None] = mapped_column(String(255), nullable=True)

