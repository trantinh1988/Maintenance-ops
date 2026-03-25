from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

TaskTypeLiteral = Literal["maintenance", "repair", "incident", "construction"]
StatusLiteral = Literal["pending", "in_progress", "done"]


class TaskCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=500)
    description: Optional[str] = None
    task_type: TaskTypeLiteral
    building_id: Optional[int] = None
    # Legacy: sử dụng system_type_id (1 hệ) và due_time (deadline).
    system_type_id: Optional[int] = None
    assignee_id: Optional[int] = None
    assignee_display: Optional[str] = Field(None, max_length=255)
    building_display: Optional[str] = Field(None, max_length=255)
    system_type_display: Optional[str] = Field(None, max_length=255)
    due_time: Optional[datetime] = None
    start_time: Optional[datetime] = None
    end_time: Optional[datetime] = None
    source: str = Field(default="maintenance_ops", max_length=64)
    source_id: Optional[int] = None

    @field_validator("description", mode="before")
    @classmethod
    def empty_to_none(cls, v):
        if v == "":
            return None
        return v

    @field_validator("assignee_display", "building_display", mode="before")
    @classmethod
    def strip_optional(cls, v):
        if v is None or v == "":
            return None
        s = str(v).strip()
        return s if s else None


class TaskUpdate(BaseModel):
    status: Optional[StatusLiteral] = None


class TaskRead(BaseModel):
    id: int
    title: str
    description: Optional[str]
    task_type: str
    building_id: Optional[int]
    system_type_id: Optional[int] = None
    assignee_id: Optional[int]
    assignee_display: Optional[str] = None
    building_display: Optional[str] = None
    system_type_display: Optional[str] = None
    source: str
    source_id: Optional[int]
    due_time: Optional[datetime]
    start_time: Optional[datetime] = None
    end_time: Optional[datetime] = None
    status: str
    created_at: datetime
    updated_at: datetime
    telegram_sent_at: Optional[datetime] = None
    telegram_last_error: Optional[str] = None
    telegram_try_count: int = 0
    reminder_sent_at: Optional[datetime] = None
    systems: Optional[list[dict]] = None

    model_config = {"from_attributes": True}


class DlqItem(BaseModel):
    id: int
    task_id: int
    error_message: str
    resolved: bool
    created_at: datetime
    task_title: Optional[str] = None

    model_config = {"from_attributes": True}


class DlqSummary(BaseModel):
    unresolved_count: int
    recent: list[DlqItem]


class TaskCreateV2(BaseModel):
    title: str = Field(..., min_length=1, max_length=500)
    description: Optional[str] = None
    task_type: TaskTypeLiteral
    building_id: int
    system_ids: list[int] = Field(..., min_length=1)
    # Optional: nếu frontend có sẵn tên hệ để hiển thị Telegram.
    system_names: Optional[list[str]] = None
    start_time: datetime
    end_time: datetime
    assignee_id: int
    source: str = Field(default="maintenance_ops", max_length=64)
    source_id: Optional[int] = None

    @field_validator("system_names", mode="before")
    @classmethod
    def normalize_system_names(cls, v):
        if v is None:
            return None
        if isinstance(v, list):
            return [str(x).strip() for x in v if str(x).strip()]
        return None

    @field_validator("end_time")
    @classmethod
    def validate_times(cls, v, info):
        st = info.data.get("start_time")
        if st is None:
            return v
        if v <= st:
            raise ValueError("end_time phải lớn hơn start_time")
        return v
