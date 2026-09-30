"""
DRF exception handler: lỗi database trả JSON, không kèm message của driver.
"""
import logging

from django.db.utils import InterfaceError, OperationalError, ProgrammingError
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import exception_handler

logger = logging.getLogger(__name__)


def api_exception_handler(exc, context):
    if isinstance(exc, (OperationalError, InterfaceError)):
        logger.exception('Database unavailable during API request')
        return Response(
            {
                'detail': 'Cơ sở dữ liệu tạm thời không khả dụng. Vui lòng thử lại sau.',
                'code': 'database_unavailable',
            },
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    if isinstance(exc, ProgrammingError):
        logger.exception('Database schema error during API request')
        return Response(
            {
                'detail': 'Cấu trúc dữ liệu chưa sẵn sàng. Vui lòng thử lại sau hoặc liên hệ quản trị viên.',
                'code': 'database_schema',
            },
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    return exception_handler(exc, context)
