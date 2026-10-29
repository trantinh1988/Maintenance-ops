"""Nhân sự bận việc khác — GET /api/staffing-busy/?user_ids=1,2&from=&to=&exclude_kind=&exclude_id="""
from datetime import date

from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView


class StaffingBusyView(APIView):
    """Dùng khi đang soạn lưới phân công (chưa lưu) để đánh dấu người đã có việc khác cùng ngày."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .services.project_staffing_conflicts import busy_for_users

        params = request.query_params
        try:
            user_ids = [int(x) for x in str(params.get('user_ids') or '').split(',') if x.strip()]
            date_from = date.fromisoformat(params.get('from') or '')
            date_to = date.fromisoformat(params.get('to') or params.get('from') or '')
        except ValueError:
            return Response({'detail': 'Cần user_ids, from, to (YYYY-MM-DD)'}, status=400)
        exclude_kind = params.get('exclude_kind') or None
        exclude_id = None
        if params.get('exclude_id'):
            try:
                exclude_id = int(params['exclude_id'])
            except ValueError:
                return Response({'detail': 'exclude_id không hợp lệ'}, status=400)
        return Response({
            'busy': busy_for_users(
                user_ids, date_from, date_to, exclude_kind=exclude_kind, exclude_id=exclude_id,
            ),
        })
