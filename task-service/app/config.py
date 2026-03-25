"""Cấu hình từ biến môi trường (production-ready)."""
from functools import lru_cache

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = Field(default="sqlite:////data/tasks.db", validation_alias=AliasChoices("DATABASE_URL"))
    redis_url: str = Field(default="redis://redis:6379/2", validation_alias=AliasChoices("REDIS_URL"))

    # Django gọi POST /tasks với header này
    task_api_key: str = Field(default="", validation_alias=AliasChoices("TASK_API_KEY"))

    # Cùng SECRET_KEY với Django để verify JWT (simplejwt HS256)
    jwt_secret: str = Field(
        default="your-secret-key-change-in-production",
        validation_alias=AliasChoices("JWT_SECRET", "SECRET_KEY"),
    )
    jwt_algorithm: str = "HS256"

    # Đồng bộ ngược (tùy chọn)
    django_webhook_url: str = Field(default="", validation_alias=AliasChoices("DJANGO_WEBHOOK_URL"))
    django_webhook_secret: str = Field(default="", validation_alias=AliasChoices("TASK_SYNC_WEBHOOK_SECRET"))

    telegram_bot_token: str = Field(default="", validation_alias=AliasChoices("TELEGRAM_BOT_TOKEN"))
    telegram_chat_id: str = Field(default="", validation_alias=AliasChoices("TELEGRAM_CHAT_ID"))

    log_path: str = Field(default="/var/log/task-service/app.log", validation_alias=AliasChoices("TASK_APP_LOG_PATH"))

    # Worker scheduler: đọc cấu hình từ Django (đường dẫn gồm /api)
    django_internal_base_url: str = Field(
        default="http://backend:8000/api",
        validation_alias=AliasChoices("DJANGO_INTERNAL_BASE_URL"),
    )
    task_worker_secret: str = Field(default="", validation_alias=AliasChoices("TASK_WORKER_INTERNAL_SECRET"))
    task_telegram_internal_secret: str = Field(
        default="",
        validation_alias=AliasChoices("TASK_TELEGRAM_INTERNAL_SECRET"),
    )

    task_service_internal_base_url: str = Field(
        default="http://task-backend:8080",
        validation_alias=AliasChoices("TASK_SERVICE_INTERNAL_BASE_URL"),
    )
    task_service_django_internal_secret: str = Field(
        default="",
        validation_alias=AliasChoices("TASK_SERVICE_DJANGO_INTERNAL_SECRET"),
    )

    # Task service -> Django (router/create module record) internal secret
    task_router_internal_secret: str = Field(
        default="",
        validation_alias=AliasChoices("TASK_ROUTER_INTERNAL_SECRET"),
    )

    # CORS: cho phép frontend (http://localhost:3000) gọi task-service (qua nginx /task-api).
    # Default đặt cho local dev, production nên cấu hình bằng env.
    task_cors_allow_origins: str = Field(
        default="http://localhost:3000,http://127.0.0.1:3000",
        validation_alias=AliasChoices("TASK_CORS_ALLOW_ORIGINS"),
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
