import os
import uuid
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.utils import timezone
from django.db import transaction
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework import status as http_status

from .models import (
    PersonnelTask,
    Repair,
    Incident,
    IncidentAssignment,
    MaintenanceSchedule,
    MaintenancePlanItem,
    ConstructionWork,
    ConstructionWorkAssignment,
)
from .serializers import UserSerializer


User = get_user_model()


def _env(name: str, default: str = "") -> str:
    return (os.getenv(name) or default).strip()


class TelegramGenerateTokenView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        bot_username = _env("TELEGRAM_BOT_USERNAME", "").strip()
        if not bot_username:
            return Response(
                {"detail": "Chưa cấu hình TELEGRAM_BOT_USERNAME"},
                status=http_status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        token = str(uuid.uuid4())
        User.objects.filter(pk=request.user.pk).update(
            telegram_token=token,
            telegram_token_created_at=timezone.now(),
        )

        link = f"https://t.me/{bot_username}?start={token}"
        return Response({"ok": True, "token": token, "link": link})


class TelegramAcceptTokenView(APIView):
    """
    Called by Telegram bot on /start <token>.
    Payload: { token, chat_id }
    """

    permission_classes = [AllowAny]

    def post(self, request):
        token = (request.data.get("token") or "").strip()
        chat_id = request.data.get("chat_id")
        try:
            chat_id = int(chat_id) if chat_id is not None else None
        except (TypeError, ValueError):
            chat_id = None

        if not token or chat_id is None:
            return Response(
                {"detail": "token và chat_id là bắt buộc"},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        qs = User.objects.filter(telegram_token=token)
        user = qs.first()
        if not user:
            return Response({"detail": "Token không hợp lệ hoặc đã dùng"}, status=http_status.HTTP_400_BAD_REQUEST)

        # Expire after 10 minutes (optional)
        expire_minutes = int(_env("TELEGRAM_LINK_TOKEN_EXPIRE_MINUTES", "10") or "10")
        created_at = user.telegram_token_created_at
        if created_at:
            expired_at = created_at + timedelta(minutes=expire_minutes)
            if timezone.now() > expired_at:
                return Response(
                    {"detail": "Token đã hết hạn"},
                    status=http_status.HTTP_400_BAD_REQUEST,
                )

        with transaction.atomic():
            user.telegram_chat_id = chat_id
            user.telegram_token = None
            user.telegram_token_created_at = None
            user.save(update_fields=["telegram_chat_id", "telegram_token", "telegram_token_created_at"])

        return Response({"ok": True, "detail": "Liên kết thành công"})


class TelegramUserByChatIdView(APIView):
    """
    Used by Telegram bot to map chat_id -> user.
    Protected by X-Telegram-Bot-Internal-Secret.
    """

    permission_classes = [AllowAny]

    def get(self, request, chat_id: int):
        expected = _env("TASK_TELEGRAM_INTERNAL_SECRET") or _env("TASK_SYNC_WEBHOOK_SECRET")
        got = (request.headers.get("X-Telegram-Bot-Internal-Secret") or "").strip()
        if not expected or not got or got != expected:
            return Response({"detail": "forbidden"}, status=http_status.HTTP_403_FORBIDDEN)

        user = User.objects.filter(telegram_chat_id=chat_id).first()
        if not user:
            return Response({"detail": "User chưa liên kết Telegram"}, status=http_status.HTTP_404_NOT_FOUND)

        return Response(
            {
                "user_id": user.id,
                "full_name": user.full_name,
                "role": user.role,
            },
            status=http_status.HTTP_200_OK,
        )


class TaskSyncUpdateStatusView(APIView):
    """
    Called by task-service when user completes task from Telegram.
    POST payload:
      { source, source_id, status, task_type? }
    """

    permission_classes = [AllowAny]

    def post(self, request):
        expected = _env("TASK_SYNC_WEBHOOK_SECRET", "")
        got = (request.headers.get("X-Task-Webhook-Secret") or "").strip()
        if expected and got != expected:
            return Response({"detail": "forbidden"}, status=http_status.HTTP_403_FORBIDDEN)

        payload = request.data or {}
        source = (payload.get("source") or "").strip()
        status_value = (payload.get("status") or "").strip()
        source_id = payload.get("source_id")
        task_type = payload.get("task_type")  # optional

        if source != "maintenance_ops":
            return Response({"detail": "invalid source"}, status=http_status.HTTP_400_BAD_REQUEST)
        if not status_value:
            return Response({"detail": "status is required"}, status=http_status.HTTP_400_BAD_REQUEST)
        try:
            source_id = int(source_id)
        except (TypeError, ValueError):
            return Response({"detail": "source_id must be int"}, status=http_status.HTTP_400_BAD_REQUEST)

        if status_value != "done":
            return Response({"ok": True}, status=http_status.HTTP_200_OK)

        now = timezone.now()

        # Maintenance: map source_id -> PersonnelTask(work_type=maintenance)
        if task_type in (None, "", "maintenance"):
            try:
                pt = PersonnelTask.objects.select_related("building", "system_type").get(id=source_id, work_type="maintenance")
                if pt.status != "completed":
                    pt.status = "completed"
                    pt.end_date = pt.end_date or now
                    pt.save(update_fields=["status", "end_date"])

                # Sync MaintenancePlanItem (best-effort, không phá logic core)
                if pt.building_id and pt.system_type_id and pt.so_thu_tu_dot:
                    schedule = MaintenanceSchedule.objects.filter(
                        building_id=pt.building_id,
                        system_type_id=pt.system_type_id,
                        status="active",
                    ).first()
                    if schedule and getattr(schedule, "plan", None):
                        plan = schedule.plan
                        plan_item = MaintenancePlanItem.objects.filter(plan=plan, so_thu_tu_dot=pt.so_thu_tu_dot).first()
                        if plan_item:
                            plan_item.trang_thai = "done"
                            plan_item.ngay_thuc_hien = pt.end_date or pt.execution_date
                            plan_item.save(update_fields=["trang_thai", "ngay_thuc_hien"])
                return Response({"ok": True}, status=http_status.HTTP_200_OK)
            except PersonnelTask.DoesNotExist:
                pass

        # Repair: map source_id -> Repair
        if task_type in (None, "", "repair"):
            try:
                repair = Repair.objects.get(id=source_id)
                if repair.status != "completed":
                    repair.status = "completed"
                    if hasattr(repair, "actual_return_date"):
                        repair.actual_return_date = repair.actual_return_date or now
                    repair.save()
                return Response({"ok": True}, status=http_status.HTTP_200_OK)
            except Repair.DoesNotExist:
                pass

        # Construction: map source_id -> ConstructionWork
        if task_type in (None, "", "construction"):
            try:
                work = ConstructionWork.objects.get(id=source_id)
                if work.status != "completed":
                    work.status = "completed"
                    # Các trường start_date/end_date là DateTime
                    if getattr(work, "end_date", None) is None:
                        work.end_date = now
                    work.save()

                # Best-effort: update assignment statuses
                try:
                    assignments = ConstructionWorkAssignment.objects.filter(construction_work_id=work.id)
                    for a in assignments:
                        a.status = "completed"
                        a.save(update_fields=["status"])
                except Exception:
                    pass

                return Response({"ok": True}, status=http_status.HTTP_200_OK)
            except ConstructionWork.DoesNotExist:
                pass

        # Incident: map source_id -> IncidentAssignment first, then Incident
        if task_type in (None, "", "incident"):
            try:
                assignment = IncidentAssignment.objects.get(id=source_id)
                if assignment.status != "completed":
                    assignment.status = "completed"
                    assignment.completed_at = assignment.completed_at or now
                    assignment.save(update_fields=["status", "completed_at"])

                # Best-effort update Incident
                if assignment.incident_id:
                    incident = Incident.objects.filter(id=assignment.incident_id).first()
                    if incident and incident.status in ("open", "in_progress"):
                        incident.status = "resolved"
                        if hasattr(incident, "resolved_at"):
                            incident.resolved_at = incident.resolved_at or now
                        incident.save(update_fields=["status", "resolved_at"])
                return Response({"ok": True}, status=http_status.HTTP_200_OK)
            except IncidentAssignment.DoesNotExist:
                pass

            try:
                incident = Incident.objects.get(id=source_id)
                if incident.status in ("open", "in_progress"):
                    incident.status = "resolved"
                    incident.resolved_at = incident.resolved_at or now
                    incident.save(update_fields=["status", "resolved_at"])
                return Response({"ok": True}, status=http_status.HTTP_200_OK)
            except Incident.DoesNotExist:
                pass

        return Response({"ok": False, "detail": "Not found target by source_id"}, status=http_status.HTTP_404_NOT_FOUND)

