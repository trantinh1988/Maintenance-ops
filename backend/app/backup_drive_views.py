"""API Google Drive cho trang Backup. Quyền system_backup: xem = Xem, cấu hình / đẩy / tải về = Sửa."""
import logging
import os

from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Backup
from .permissions import HasModulePermission
from .serializers import BackupSerializer
from .services import gdrive_backup, job_runs

logger = logging.getLogger(__name__)


def _bad_request(exc):
    return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class DriveSettingsView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_backup'

    def get(self, request):
        return Response(gdrive_backup.settings_payload(gdrive_backup.get_settings()))

    def put(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        row = gdrive_backup.get_settings()
        try:
            row = gdrive_backup.apply_settings(row, data)
        except (ValueError, gdrive_backup.DriveError) as exc:
            payload = gdrive_backup.settings_payload(gdrive_backup.get_settings())
            return Response({'detail': str(exc), **payload}, status=status.HTTP_400_BAD_REQUEST)
        return Response(gdrive_backup.settings_payload(row))


class DriveCheckView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_backup'

    def post(self, request):
        try:
            row = gdrive_backup.check_connection()
        except gdrive_backup.DriveError as exc:
            payload = gdrive_backup.settings_payload(gdrive_backup.get_settings())
            return Response({'detail': str(exc), **payload}, status=status.HTTP_400_BAD_REQUEST)
        return Response(gdrive_backup.settings_payload(row))


class DriveOAuthStartView(APIView):
    """Kết nối tài khoản Google, bước 1: trả địa chỉ đăng nhập Google để mở ở tab mới."""
    permission_classes = [HasModulePermission]
    module_key = 'system_backup'

    def post(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        try:
            result = gdrive_backup.oauth_start(data.get('client_id'), data.get('client_secret'))
        except ValueError as exc:
            return _bad_request(exc)
        return Response(result)


class DriveOAuthFinishView(APIView):
    """Bước 2: nhận địa chỉ trình duyệt sau khi đồng ý (http://127.0.0.1/?code=...), lưu refresh token."""
    permission_classes = [HasModulePermission]
    module_key = 'system_backup'

    def post(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        try:
            row = gdrive_backup.oauth_finish(
                gdrive_backup.get_settings(),
                data.get('client_id'),
                data.get('client_secret'),
                data.get('redirect_url'),
            )
        except (ValueError, gdrive_backup.DriveError) as exc:
            return _bad_request(exc)
        return Response(gdrive_backup.settings_payload(row))


class DriveSyncView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_backup'

    def post(self, request):
        if not job_runs.start_manual_run('drive_sync'):
            return Response({'detail': 'Đang đồng bộ, đợi lần này xong'}, status=status.HTTP_409_CONFLICT)
        return Response({'detail': 'Đã bắt đầu đồng bộ lên Google Drive'}, status=status.HTTP_202_ACCEPTED)


class DriveUploadView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_backup'

    def post(self, request, backup_id):
        backup = Backup.objects.filter(pk=backup_id).first()
        if backup is None:
            return Response({'detail': 'Không tìm thấy bản backup'}, status=status.HTTP_404_NOT_FOUND)
        row = gdrive_backup.get_settings()
        if not (row.is_active and gdrive_backup.is_configured(row)):
            return _bad_request('Chưa bật hoặc chưa cấu hình Google Drive')
        try:
            gdrive_backup.queue_upload(backup)
        except ValueError as exc:
            return _bad_request(exc)
        started = job_runs.start_manual_run('drive_sync')
        detail = 'Đang đẩy lên Google Drive' if started else 'Đã xếp hàng, sẽ đẩy sau lần đồng bộ đang chạy'
        return Response({'detail': detail}, status=status.HTTP_202_ACCEPTED)


class DriveFilesView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_backup'

    def get(self, request):
        try:
            files = gdrive_backup.list_backups()
        except gdrive_backup.DriveError as exc:
            return _bad_request(exc)
        local = {
            backup.filename: backup
            for backup in Backup.objects.filter(status='completed', filename__in=[f.get('name') for f in files])
        }
        rows = []
        for item in files:
            backup = local.get(item.get('name'))
            rows.append({
                'id': item.get('id'),
                'name': item.get('name'),
                'size': int(item.get('size') or 0),
                'created_time': item.get('createdTime'),
                'on_server': bool(backup and backup.file_path and os.path.isfile(backup.file_path)),
                'backup_id': backup.id if backup else None,
            })
        return Response({'results': rows})


class DriveDownloadView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_backup'

    def post(self, request, file_id):
        try:
            backup, downloaded = gdrive_backup.download_to_server(file_id)
        except gdrive_backup.DriveError as exc:
            return _bad_request(exc)
        except OSError:
            logger.exception('[DRIVE] Không ghi được file tải về')
            return Response(
                {'detail': 'Không ghi được file vào máy chủ'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return Response({'downloaded': downloaded, 'backup': BackupSerializer(backup).data})


class MediaBackupView(APIView):
    """Sao lưu ảnh / file (media) lên Drive: GET số liệu · PUT {is_active} (Sửa)."""
    permission_classes = [HasModulePermission]
    module_key = 'system_backup'

    def get(self, request):
        from .services import gdrive_media

        return Response(gdrive_media.summary())

    def put(self, request):
        from .services import gdrive_media

        data = request.data if isinstance(request.data, dict) else {}
        if 'is_active' not in data:
            return _bad_request('Thiếu is_active')
        if data.get('is_active'):
            row = gdrive_backup.get_settings()
            if not (row.is_active and gdrive_backup.is_configured(row)):
                return _bad_request('Bật và kết nối Google Drive cho bản backup trước')
        try:
            gdrive_media.set_active(bool(data.get('is_active')))
        except gdrive_media.MediaBackupUnavailable as exc:
            return _bad_request(exc)
        return Response(gdrive_media.summary())


class MediaBackupSyncView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_backup'

    def post(self, request):
        if not job_runs.start_manual_run('media_sync'):
            return Response({'detail': 'Đang sao lưu ảnh / file, đợi lần này xong'}, status=status.HTTP_409_CONFLICT)
        return Response({'detail': 'Đã bắt đầu sao lưu ảnh / file lên Google Drive'}, status=status.HTTP_202_ACCEPTED)
