"""Thông tin công ty — services/company_profile.py.

- GET  /api/public/company/          công khai (trang Đăng nhập, favicon, đầu báo cáo)
- GET  /api/public/company/logo/     công khai, ảnh PNG; `?v=` đúng phiên bản → cache 1 năm
- GET/PUT /api/system/company/       Hệ thống → Cài đặt → Liên hệ (system_settings: Xem / Sửa)
- POST/DELETE /api/system/company/logo/   tải logo mới / về logo mặc định (Sửa)
"""
from django.http import HttpResponse, HttpResponseNotModified
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import HasModulePermission
from .services import company_profile as cp

NOT_MIGRATED = 'Máy chủ chưa cập nhật CSDL cho tab Liên hệ. Báo quản trị viên chạy migrate.'


class PublicCompanyView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        response = Response(cp.public_payload())
        response['Cache-Control'] = 'no-cache'
        return response


class PublicCompanyLogoView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        data, version = cp.logo_bytes()
        if data is None:
            return HttpResponse(status=404)
        etag = f'"{version}"'
        if request.headers.get('If-None-Match') == etag:
            return HttpResponseNotModified()
        response = HttpResponse(data, content_type='image/png')
        response['ETag'] = etag
        response['X-Content-Type-Options'] = 'nosniff'
        if request.query_params.get('v') == version:
            response['Cache-Control'] = 'public, max-age=31536000, immutable'
        else:
            response['Cache-Control'] = 'no-cache'
        return response


class SystemCompanyView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_settings'

    def get(self, request):
        return Response(cp.admin_payload(cp.get_profile()))

    def put(self, request):
        row = cp.get_profile()
        if row is None:
            return Response({'detail': NOT_MIGRATED}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        data = request.data if isinstance(request.data, dict) else {}
        try:
            cp.apply_text(row, data, request.user)
        except cp.CompanyProfileError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(cp.admin_payload(row))


class SystemCompanyLogoView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_settings'
    # Module Cài đặt chỉ có Xem / Sửa: gỡ logo cũng là Sửa
    module_method_actions = {'POST': 'edit', 'DELETE': 'edit'}
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def post(self, request):
        row = cp.get_profile()
        if row is None:
            return Response({'detail': NOT_MIGRATED}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        upload = request.FILES.get('logo')
        if upload is None:
            return Response({'detail': 'Chưa chọn ảnh logo.'}, status=status.HTTP_400_BAD_REQUEST)
        if upload.size > cp.MAX_UPLOAD_BYTES:
            return Response({'detail': 'Ảnh logo tối đa 2 MB.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            cp.set_logo(row, upload.read(), request.user)
        except cp.CompanyProfileError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(cp.admin_payload(row))

    def delete(self, request):
        row = cp.get_profile()
        if row is None:
            return Response({'detail': NOT_MIGRATED}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        cp.clear_logo(row, request.user)
        return Response(cp.admin_payload(row))
