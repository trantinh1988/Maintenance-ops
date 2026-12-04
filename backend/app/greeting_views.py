"""API thiệp chúc mừng — tab «Thiệp chúc mừng» của trang Sự kiện (module quyền `events`). Luật: services/greetings.py.

- `greetings/settings/` GET (Xem) / PUT (Sửa): bật / tắt, giờ gửi, mẫu, lời chúc từng loại, tên + logo công ty.
- `greetings/upcoming/?days=30&start=` (Xem): lịch thiệp sắp gửi (thiệp sinh nhật chỉ hiện cho người xem được ngày sinh).
- `greetings/history/?year=` (Xem): thiệp đã gửi / lỗi / bỏ qua.
- `greetings/override/` POST (Sửa): sửa / bỏ qua thiệp tự động trước giờ gửi.
- `greetings/cards/?kind=` GET (Xem): thiệp lập tay chưa gửi · POST (Tạo): «Tạo thiệp» 4 loại (`send_now`,
  `repeat_yearly`); `greetings/cards/<id>/` PATCH (Sửa) / DELETE (Xóa; thiệp đã gửi = xóa khỏi lịch sử).
- `greetings/person-dates/?person_id=` GET (Xem): ngày sinh nhật / kỷ niệm / vào làm kế tiếp để điền sẵn.
- `greetings/cards/<id>/send-now/` POST (Sửa) · `greetings/cards/<id>/image/` GET (Xem, ảnh đã gửi).
- `greetings/preview/?size=thumb` POST (Xem) → image/jpeg (thumb = ảnh nhỏ cho thư viện mẫu) · `greetings/test/` POST (Sửa) → gửi thử cho chính mình.
"""
from django.http import HttpResponse
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import HasModulePermission
from .services import greetings as gs


class _Base(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'events'

    @staticmethod
    def error(exc, code=status.HTTP_400_BAD_REQUEST):
        return Response({'detail': str(exc)}, status=code)

    def ready(self):
        if not gs.tables_ready():
            return Response({'detail': 'Máy chủ chưa cập nhật CSDL (chạy migrator).'}, status=503)
        return None


class GreetingSettingsView(_Base):
    module_method_actions = {'GET': 'view', 'PUT': 'edit'}

    def get(self, request):
        return self.ready() or Response(gs.settings_payload(gs.get_settings()))

    def put(self, request):
        if self.ready():
            return self.ready()
        data = request.data if isinstance(request.data, dict) else {}
        try:
            row = gs.save_settings(gs.get_settings(), data, request.user)
        except gs.GreetingError as exc:
            return self.error(exc)
        return Response(gs.settings_payload(row))


class GreetingUpcomingView(_Base):
    module_method_actions = {'GET': 'view'}

    def get(self, request):
        if self.ready():
            return self.ready()
        from datetime import date

        from django.utils import timezone

        raw = request.query_params.get('start') or ''
        try:
            start = date.fromisoformat(raw) if raw else timezone.localdate()
        except ValueError:
            start = timezone.localdate()
        try:
            days = int(request.query_params.get('days') or 30)
        except ValueError:
            days = 30
        return Response(gs.upcoming(start, days, viewer=request.user))


class GreetingHistoryView(_Base):
    module_method_actions = {'GET': 'view'}

    def get(self, request):
        if self.ready():
            return self.ready()
        raw = request.query_params.get('year') or ''
        year = int(raw) if raw.isdigit() else None
        return Response({'items': gs.history(year=year, viewer=request.user)})


class GreetingOverrideView(_Base):
    module_method_actions = {'POST': 'edit'}

    def post(self, request):
        if self.ready():
            return self.ready()
        data = request.data if isinstance(request.data, dict) else {}
        if data.get('kind') == 'birthday' and not gs.can_see_birthdays(request.user):
            return self.error('Bạn không có quyền xem / sửa thiệp sinh nhật.', status.HTTP_403_FORBIDDEN)
        try:
            card = gs.save_override(data, request.user)
        except gs.GreetingError as exc:
            return self.error(exc)
        return Response({'id': card.pk, 'status': card.status})


class GreetingCardsView(_Base):
    module_method_actions = {'GET': 'view', 'POST': 'create'}

    def get(self, request):
        if self.ready():
            return self.ready()
        return Response({'items': gs.manual_cards(kind=request.query_params.get('kind') or None, viewer=request.user)})

    def post(self, request):
        if self.ready():
            return self.ready()
        data = request.data if isinstance(request.data, dict) else {}
        if data.get('kind') == 'birthday' and not gs.can_see_birthdays(request.user):
            return self.error('Bạn không có quyền xem / lập thiệp sinh nhật.', status.HTTP_403_FORBIDDEN)
        try:
            card = gs.create_card(data, request.user, send_now=bool(data.get('send_now')))
        except gs.GreetingError as exc:
            return self.error(exc)
        if gs.RUN_INLINE or data.get('send_now'):
            gs.send_card(card.pk)
            card.refresh_from_db()
        return Response({'id': card.pk, 'status': card.status}, status=status.HTTP_201_CREATED)


def _card(request, pk):
    from .models import GreetingCard

    card = GreetingCard.objects.select_related('person').defer('image').filter(pk=pk).first()
    if card is None or (card.kind == 'birthday' and not gs.can_see_birthdays(request.user)):
        return None
    return card


class GreetingCardDetailView(_Base):
    module_method_actions = {'PATCH': 'edit', 'DELETE': 'delete'}

    def patch(self, request, pk):
        card = _card(request, pk)
        if card is None:
            return self.error('Không tìm thấy thiệp.', status.HTTP_404_NOT_FOUND)
        data = request.data if isinstance(request.data, dict) else {}
        try:
            gs.update_card(card, data)
        except gs.GreetingError as exc:
            return self.error(exc)
        return Response({'id': card.pk, 'status': card.status})

    def delete(self, request, pk):
        card = _card(request, pk)
        if card is None:
            return self.error('Không tìm thấy thiệp.', status.HTTP_404_NOT_FOUND)
        if card.status == 'sending':
            return self.error('Thiệp đang gửi, thử lại sau ít giây.')
        card.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class GreetingSendNowView(_Base):
    module_method_actions = {'POST': 'edit'}

    def post(self, request, pk):
        from .models import GreetingCard
        from .services.invite_telegram import can_deliver

        card = _card(request, pk)
        if card is None:
            return self.error('Không tìm thấy thiệp.', status.HTTP_404_NOT_FOUND)
        if card.status in ('sent', 'sending'):
            return self.error('Thiệp đã gửi.')
        if not can_deliver():
            return self.error('Bot nhắn tin đang tắt hoặc chưa có token (Hệ thống → Bot nhắn tin).')
        GreetingCard.objects.filter(pk=card.pk).update(status='scheduled', error='')
        ok = gs.send_card(card.pk)
        card.refresh_from_db()
        if not ok:
            return self.error(card.error or 'Chưa gửi được.')
        return Response({'id': card.pk, 'status': card.status, 'channel': card.channel})


class GreetingCardImageView(_Base):
    module_method_actions = {'GET': 'view'}

    def get(self, request, pk):
        from .models import GreetingCard

        card = _card(request, pk)
        image = GreetingCard.objects.filter(pk=pk).values_list('image', flat=True).first() if card else None
        if not image:
            return HttpResponse(status=404)
        response = HttpResponse(bytes(image), content_type='image/jpeg')
        response['Cache-Control'] = 'private, max-age=3600'
        return response


class GreetingPreviewView(_Base):
    module_method_actions = {'POST': 'view'}

    def post(self, request):
        if self.ready():
            return self.ready()
        from .services import greeting_render

        data = request.data if isinstance(request.data, dict) else {}
        if data.get('kind') == 'birthday' and data.get('person_id') and not gs.can_see_birthdays(request.user):
            return self.error('Bạn không có quyền xem thiệp sinh nhật.', status.HTTP_403_FORBIDDEN)
        try:
            *_, preview = gs.preview_data(data)
        except gs.GreetingError as exc:
            return self.error(exc)
        thumb = request.query_params.get('size') == 'thumb'
        image = greeting_render.render_thumb(preview) if thumb else greeting_render.render(preview)
        response = HttpResponse(image, content_type='image/jpeg')
        response['Cache-Control'] = 'private, max-age=600' if thumb else 'no-store'
        return response


class GreetingPersonDatesView(_Base):
    module_method_actions = {'GET': 'view'}

    def get(self, request):
        if self.ready():
            return self.ready()
        try:
            return Response(gs.person_dates(request.query_params.get('person_id'), viewer=request.user))
        except gs.GreetingError as exc:
            return self.error(exc)


class GreetingTestView(_Base):
    module_method_actions = {'POST': 'edit'}

    def post(self, request):
        if self.ready():
            return self.ready()
        data = request.data if isinstance(request.data, dict) else {}
        if data.get('kind') == 'birthday' and data.get('person_id') and not gs.can_see_birthdays(request.user):
            return self.error('Bạn không có quyền xem thiệp sinh nhật.', status.HTTP_403_FORBIDDEN)
        try:
            gs.send_test(request.user, data)
        except gs.GreetingError as exc:
            return self.error(exc)
        return Response({'ok': True})
