from __future__ import annotations

import os
import logging

from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework import status as http_status

from .services.task_router import route_task_to_module

logger = logging.getLogger(__name__)


class TaskRouterInternalCreateView(APIView):
    """
    Internal endpoint: Task service /task-router/route-task-to-module/
    tạo record module tương ứng trong Django để sync 2 chiều.
    """

    permission_classes = [AllowAny]

    def post(self, request):
        expected = (os.getenv("TASK_ROUTER_INTERNAL_SECRET") or "").strip()
        got = (request.headers.get("X-Task-Router-Secret") or "").strip()
        if not expected:
            return Response({"detail": "router secret not configured"}, status=http_status.HTTP_503_SERVICE_UNAVAILABLE)
        if got != expected:
            return Response({"detail": "forbidden"}, status=http_status.HTTP_403_FORBIDDEN)

        try:
            result = route_task_to_module(request.data or {})
            return Response(result, status=http_status.HTTP_201_CREATED)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)
        except Exception as exc:  # noqa: BLE001
            logger.warning("task-router: %s", exc, exc_info=True)
            # Trả thêm detail lỗi để dễ debug luồng task trung tâm.
            # (Không phải secret; chỉ là tên lớp lỗi + thông điệp.)
            return Response(
                {"detail": f"{type(exc).__name__}: {exc}"},
                status=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

