"""Ảnh đại diện — services/user_avatar.py.

- POST/DELETE /api/users/me/avatar/          tự đổi / gỡ ảnh của mình (mọi tài khoản đăng nhập)
- GET /api/public/avatar/<user_id>/<version>/  ảnh WEBP, không JWT (thẻ <img>); sai version = 404
- GET /api/avatars/?ids=1,2,3                 {id: avatar_url} (đã đăng nhập) cho cột người của các danh sách
"""
from django.http import HttpResponse
from rest_framework import status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .services import user_avatar as ua


class MyAvatarView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        upload = request.FILES.get('file')
        if upload is None:
            return Response({'detail': 'Chưa chọn ảnh.'}, status=status.HTTP_400_BAD_REQUEST)
        if upload.size > ua.MAX_UPLOAD_BYTES:
            return Response({'detail': 'Ảnh tối đa 5 MB.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            url = ua.set_avatar(request.user, upload.read())
        except ua.AvatarError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'avatar_url': url})

    def delete(self, request):
        ua.clear_avatar(request.user)
        return Response({'avatar_url': None})


class PublicAvatarView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request, user_id, version):
        data = ua.avatar_bytes(user_id, version)
        if data is None:
            return HttpResponse(status=404)
        response = HttpResponse(data, content_type='image/webp')
        response['X-Content-Type-Options'] = 'nosniff'
        # URL chứa mã băm ảnh: đổi ảnh = URL mới → cache lâu được
        response['Cache-Control'] = 'private, max-age=31536000, immutable'
        return response


class AvatarLookupView(APIView):
    """Ảnh đại diện theo danh sách id (người phụ trách / thực hiện trên các danh sách việc)."""

    permission_classes = [IsAuthenticated]
    MAX_IDS = 500

    def get(self, request):
        raw = request.query_params.get('ids', '')
        ids = []
        for part in raw.split(','):
            part = part.strip()
            if part.isdigit():
                ids.append(int(part))
        ids = ids[: self.MAX_IDS]
        urls = ua.urls_for(ids)
        return Response({'avatars': {str(k): v for k, v in urls.items()}})
