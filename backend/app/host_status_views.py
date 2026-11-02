"""API đọc cấu hình máy chủ, dung lượng theo menu và tác vụ nền. Quyền system_host."""
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import HasModulePermission
from .services import job_runs
from .services.host_status import build_host_status
from .services.system_alerts import active_alerts


class HostStatusView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_host'

    def get(self, request):
        force = str(request.query_params.get('refresh') or '').lower() in ('1', 'true', 'yes')
        return Response(build_host_status(force=force))


class JobListView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_host'

    def get(self, request):
        return Response({'jobs': job_runs.job_summaries(), 'alerts': active_alerts()})


class JobRunsView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_host'

    def get(self, request, job):
        if job not in job_runs.JOBS:
            return Response({'detail': 'Không có tác vụ này'}, status=status.HTTP_404_NOT_FOUND)
        return Response({'job': job, 'results': job_runs.recent_runs(job)})


class JobRunNowView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_host'
    module_method_actions = {'POST': 'view'}

    def post(self, request, job):
        if job not in job_runs.JOBS:
            return Response({'detail': 'Không có tác vụ này'}, status=status.HTTP_404_NOT_FOUND)
        try:
            started = job_runs.start_manual_run(job)
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        if not started:
            return Response({'detail': 'Tác vụ đang chạy, đợi lần này xong'}, status=status.HTTP_409_CONFLICT)
        return Response({'detail': 'Đã bắt đầu chạy'}, status=status.HTTP_202_ACCEPTED)
