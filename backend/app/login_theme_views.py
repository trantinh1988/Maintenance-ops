"""Chủ đề trang Đăng nhập theo ngày lễ — services/login_theme.py.

- GET  /api/public/login-theme/                     công khai: chủ đề đang chạy (hoặc null)
- GET  /api/public/login-theme/image/<key>/?v=      công khai: ảnh nền WebP (đúng phiên bản → cache 1 năm)
- GET/PUT /api/system/login-theme/                  Cài đặt → Đăng nhập (system_settings: Xem / Sửa)
- POST /api/system/login-theme/themes/              thêm chủ đề riêng
- DELETE /api/system/login-theme/themes/<key>/      xóa chủ đề riêng
- POST/DELETE /api/system/login-theme/themes/<key>/image/   ảnh nền
"""
from django.http import HttpResponse, HttpResponseNotModified
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import HasModulePermission
from .services import login_theme as lt

NOT_MIGRATED = 'Máy chủ chưa cập nhật CSDL cho chủ đề trang Đăng nhập. Báo quản trị viên chạy migrate.'


def _bad(exc):
    return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)


def _not_ready():
    return Response({'detail': NOT_MIGRATED}, status=status.HTTP_503_SERVICE_UNAVAILABLE)


class PublicLoginThemeView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        response = Response(lt.active_payload())
        response['Cache-Control'] = 'no-cache'
        return response


class PublicLoginThemeImageView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request, key):
        data, version = lt.image_bytes(key)
        if data is None:
            return HttpResponse(status=404)
        etag = f'"{version}"'
        if request.headers.get('If-None-Match') == etag:
            return HttpResponseNotModified()
        response = HttpResponse(data, content_type='image/webp')
        response['ETag'] = etag
        response['X-Content-Type-Options'] = 'nosniff'
        response['Cache-Control'] = (
            'public, max-age=31536000, immutable' if request.query_params.get('v') == version else 'no-cache'
        )
        return response


class _SettingsBase(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_settings'
    # Module Cài đặt chỉ có Xem / Sửa
    module_method_actions = {'POST': 'edit', 'PUT': 'edit', 'DELETE': 'edit'}

    def payload(self):
        return lt.admin_payload(lt.get_settings())


class SystemLoginThemeView(_SettingsBase):
    def get(self, request):
        return Response(self.payload())

    def put(self, request):
        settings = lt.get_settings()
        if settings is None:
            return _not_ready()
        data = request.data if isinstance(request.data, dict) else {}
        try:
            lt.save_all(settings, data, request.user)
        except lt.LoginThemeError as exc:
            return _bad(exc)
        return Response(self.payload())


class SystemLoginThemeCreateView(_SettingsBase):
    def post(self, request):
        if lt.get_settings() is None:
            return _not_ready()
        data = request.data if isinstance(request.data, dict) else {}
        try:
            row = lt.create_custom(data, request.user)
        except lt.LoginThemeError as exc:
            return _bad(exc)
        return Response({**self.payload(), 'created_key': row.key}, status=status.HTTP_201_CREATED)


class SystemLoginThemeDetailView(_SettingsBase):
    def delete(self, request, key):
        if lt.get_settings() is None:
            return _not_ready()
        try:
            lt.delete_custom(key)
        except lt.LoginThemeError as exc:
            return _bad(exc)
        return Response(self.payload())


class SystemLoginThemeImageView(_SettingsBase):
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def post(self, request, key):
        if lt.get_settings() is None:
            return _not_ready()
        upload = request.FILES.get('image')
        if upload is None:
            return Response({'detail': 'Chưa chọn ảnh.'}, status=status.HTTP_400_BAD_REQUEST)
        if upload.size > lt.MAX_IMAGE_BYTES:
            return Response({'detail': 'Ảnh nền tối đa 6 MB.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            lt.set_image(key, upload.read())
        except lt.LoginThemeError as exc:
            return _bad(exc)
        return Response(self.payload())

    def delete(self, request, key):
        if lt.get_settings() is None:
            return _not_ready()
        lt.clear_image(key)
        return Response(self.payload())
