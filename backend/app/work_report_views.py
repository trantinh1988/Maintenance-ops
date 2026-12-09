"""Báo cáo tổng hợp cho lãnh đạo — GET /api/work-report/?from=&to=&kinds=&compare= (services/work_report.py)."""
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import user_has_module_action


class WorkReportView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .services.work_report import ReportError, build_work_report, parse_kinds, parse_range

        user = request.user
        if not user_has_module_action(user, 'work_report', 'view'):
            return Response({'detail': 'Bạn chưa có quyền xem Báo cáo tổng hợp.'}, status=403)
        try:
            d_from, d_to = parse_range(request.query_params)
        except ReportError as exc:
            return Response({'detail': str(exc)}, status=400)
        kinds = parse_kinds(request.query_params.get('kinds'))
        compare = str(request.query_params.get('compare', '1')).lower() not in ('0', 'false', 'no')
        return Response(build_work_report(user, d_from=d_from, d_to=d_to, kinds=kinds, compare=compare))
