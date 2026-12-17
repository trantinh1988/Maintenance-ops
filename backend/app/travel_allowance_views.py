"""Công tác phí — trang Nhân sự → Công tác phí (services/travel_allowance.py).

Quyền module `travel_allowance`: view = xem phiếu tuần / bảng km / cài đặt, edit = nhập km công trình,
sửa km một ngày, thêm công trình vào bảng km; edit_rate = lưu / xóa bản Cài đặt công tác phí.
"""
from datetime import date

from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import user_has_module_action

MODULE = 'travel_allowance'


def _denied(user, action):
    if user_has_module_action(user, MODULE, action):
        return None
    labels = {'view': 'xem', 'edit': 'sửa km', 'edit_rate': 'sửa cài đặt'}
    return Response({'detail': f'Bạn chưa có quyền {labels.get(action, action)} Công tác phí.'}, status=403)


def _parse_date(value, label='ngày'):
    try:
        return date.fromisoformat(str(value)[:10])
    except (TypeError, ValueError):
        raise ValueError(f'Sai {label}')


def _bad(exc):
    return Response({'detail': str(exc)}, status=400)


class TravelSheetView(APIView):
    """GET travel-allowance/sheet/?from=&to=&team=tech|external&user_id=1,2"""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .services.travel_allowance import build_sheet

        if (resp := _denied(request.user, 'view')):
            return resp
        qp = request.query_params
        try:
            d_from = _parse_date(qp.get('from'), 'ngày bắt đầu')
            d_to = _parse_date(qp.get('to'), 'ngày kết thúc')
        except ValueError as exc:
            return _bad(exc)
        user_ids = [int(x) for x in str(qp.get('user_id') or '').split(',') if x.strip().isdigit()] or None
        team = qp.get('team') or 'tech'
        data = build_sheet(date_from=d_from, date_to=d_to, team=team, user_ids=user_ids)
        data['can_edit'] = user_has_module_action(request.user, MODULE, 'edit')
        return Response(data)


class TravelSitesView(APIView):
    """GET travel-allowance/sites/ · POST {name, mode, km_from_company} · PUT travel-allowance/sites/<id>/"""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .services.travel_allowance import site_rows

        if (resp := _denied(request.user, 'view')):
            return resp
        return Response({
            'sites': site_rows(),
            'can_edit': user_has_module_action(request.user, MODULE, 'edit'),
        })

    def post(self, request):
        """{name, mode, km_from_company} — thêm công trình (tên trên lịch) vào bảng km."""
        from .services.travel_allowance import add_site

        if (resp := _denied(request.user, 'edit')):
            return resp
        try:
            building, created = add_site(request.data.get('name'), mode=request.data.get('mode') or 'city',
                                         km_from_company=request.data.get('km_from_company'), user=request.user)
        except (ValueError, ArithmeticError) as exc:
            return _bad(exc if isinstance(exc, ValueError) else 'Km không hợp lệ')
        return Response({'id': building.id, 'name': building.name, 'created': created})


class TravelSiteDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def put(self, request, pk):
        from .models import Building
        from .services.travel_allowance import save_profile

        if (resp := _denied(request.user, 'edit')):
            return resp
        building = Building.objects.filter(pk=pk).first()
        if building is None:
            return Response({'detail': 'Không tìm thấy công trình'}, status=404)
        try:
            profile = save_profile(building, mode=request.data.get('mode') or 'city',
                                   km_from_company=request.data.get('km_from_company'), user=request.user)
        except (ValueError, ArithmeticError) as exc:
            return _bad(exc if isinstance(exc, ValueError) else 'Km không hợp lệ')
        return Response({
            'id': building.id, 'mode': profile.mode,
            'km_from_company': None if profile.km_from_company is None else float(profile.km_from_company),
        })


class TravelOverrideView(APIView):
    """POST travel-allowance/overrides/ {user_id, date, mode km|province, km, note} · DELETE ?user_id=&date="""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        from .models import User
        from .services.travel_allowance import save_override

        if (resp := _denied(request.user, 'edit')):
            return resp
        try:
            work_date = _parse_date(request.data.get('date'))
            uid = int(request.data.get('user_id'))
            if not User.objects.filter(pk=uid).exists():
                raise ValueError('Không tìm thấy nhân viên')
            row = save_override(uid, work_date, request.data.get('km'), request.data.get('note'), by=request.user,
                                mode=request.data.get('mode') or 'km')
        except (ValueError, ArithmeticError, TypeError) as exc:
            return _bad(exc if isinstance(exc, ValueError) else 'Km không hợp lệ')
        return Response({'user_id': row.user_id, 'date': row.work_date.isoformat(), 'mode': row.mode,
                         'km': float(row.km) if row.km is not None else None, 'note': row.note})

    def delete(self, request):
        from .models import TravelDayOverride

        if (resp := _denied(request.user, 'edit')):
            return resp
        try:
            work_date = _parse_date(request.query_params.get('date'))
            uid = int(request.query_params.get('user_id'))
        except (ValueError, TypeError):
            return _bad('Sai tham số')
        TravelDayOverride.objects.filter(user_id=uid, work_date=work_date).delete()
        return Response(status=204)


class TravelRatesView(APIView):
    """GET travel-allowance/rates/ · POST {effective_from, …} · DELETE ?effective_from="""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from django.utils import timezone

        from .services.travel_allowance import load_rates, rate_payload

        if (resp := _denied(request.user, 'view')):
            return resp
        rows = load_rates()
        today = timezone.localdate()
        current = next((r for r in rows if r.effective_from <= today), None)
        return Response({
            'versions': [rate_payload(r) for r in rows],
            'current': rate_payload(current),
            'current_from': current.effective_from.isoformat() if current else None,
            'today': today.isoformat(),
            'can_edit': user_has_module_action(request.user, MODULE, 'edit_rate'),
            'has_versions': bool(rows),
            'example': {k: v for k, v in rate_payload(None).items() if k != 'effective_from'},
        })

    def post(self, request):
        from .services.travel_allowance import rate_payload, save_rate

        if (resp := _denied(request.user, 'edit_rate')):
            return resp
        try:
            row = save_rate(request.user, _parse_date(request.data.get('effective_from'), 'ngày áp dụng'), request.data)
        except ValueError as exc:
            return _bad(exc)
        return Response(rate_payload(row), status=201)

    def delete(self, request):
        from .services.travel_allowance import delete_rate

        if (resp := _denied(request.user, 'edit_rate')):
            return resp
        try:
            delete_rate(_parse_date(request.query_params.get('effective_from'), 'ngày áp dụng'))
        except ValueError as exc:
            return _bad(exc)
        return Response(status=204)


class TravelBotView(APIView):
    """GET / PUT travel-allowance/bot/ — cài đặt tự gửi phiếu tuần qua bot (PUT = quyền Sửa cài đặt)."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .services.travel_allowance_bot import get_settings, serialize

        if (resp := _denied(request.user, 'view')):
            return resp
        data = serialize(get_settings())
        data['can_edit'] = user_has_module_action(request.user, MODULE, 'edit_rate')
        return Response(data)

    def put(self, request):
        from .services.travel_allowance_bot import apply, get_settings, serialize

        if (resp := _denied(request.user, 'edit_rate')):
            return resp
        row = get_settings()
        if row is None:
            return Response({'detail': 'Chưa cập nhật cơ sở dữ liệu (migrate).'}, status=503)
        try:
            apply(row, request.data, request.user)
        except ValueError as exc:
            return _bad(exc)
        data = serialize(row)
        data['can_edit'] = True
        return Response(data)


class TravelSendView(APIView):
    """POST travel-allowance/send/ {from, to, team, user_ids?, dry_run?} — gửi ảnh phiếu qua bot cho nhân viên."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        from .services.travel_allowance_bot import plan_send, queue_send

        if (resp := _denied(request.user, 'edit')):
            return resp
        data = request.data
        try:
            d_from = _parse_date(data.get('from'), 'ngày bắt đầu')
            d_to = _parse_date(data.get('to'), 'ngày kết thúc')
        except ValueError as exc:
            return _bad(exc)
        raw = data.get('user_ids') or []
        user_ids = [int(x) for x in raw if str(x).isdigit()] or None
        team = data.get('team') if data.get('team') in ('tech', 'external') else 'tech'
        if data.get('dry_run'):
            _sheet, ready, missing, _tg = plan_send(d_from, d_to, team, user_ids)
            return Response({'queued': 0, 'names': [p['full_name'] for p in ready], 'missing': missing})
        return Response(queue_send(d_from, d_to, team, user_ids))


class TravelAmountView(APIView):
    """POST travel-allowance/amounts/ {user_id, date, item, amount, note} · DELETE ?user_id=&date=&item="""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        from .models import User
        from .services.travel_allowance import save_amount

        if (resp := _denied(request.user, 'edit')):
            return resp
        try:
            work_date = _parse_date(request.data.get('date'))
            uid = int(request.data.get('user_id'))
            if not User.objects.filter(pk=uid).exists():
                raise ValueError('Không tìm thấy nhân viên')
            row = save_amount(uid, work_date, request.data.get('item'), request.data.get('amount'),
                              request.data.get('note'), by=request.user)
        except (ValueError, TypeError) as exc:
            return _bad(exc if isinstance(exc, ValueError) else 'Sai tham số')
        return Response({'user_id': row.user_id, 'date': row.work_date.isoformat(), 'item': row.item,
                         'amount': row.amount, 'note': row.note})

    def delete(self, request):
        from .models import TravelDayAmount

        if (resp := _denied(request.user, 'edit')):
            return resp
        qp = request.query_params
        try:
            work_date = _parse_date(qp.get('date'))
            uid = int(qp.get('user_id'))
        except (ValueError, TypeError):
            return _bad('Sai tham số')
        TravelDayAmount.objects.filter(user_id=uid, work_date=work_date, item=qp.get('item')).delete()
        return Response(status=204)


class TravelLabelsView(APIView):
    """GET / PUT travel-allowance/labels/ — tên các mục phụ cấp (PUT = quyền Sửa cài đặt)."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .services.travel_allowance import ITEM_LABELS, item_labels

        if (resp := _denied(request.user, 'view')):
            return resp
        return Response({'labels': item_labels(), 'defaults': ITEM_LABELS,
                         'can_edit': user_has_module_action(request.user, MODULE, 'edit_rate')})

    def put(self, request):
        from .services.travel_allowance import ITEM_LABELS, save_labels

        if (resp := _denied(request.user, 'edit_rate')):
            return resp
        try:
            labels = save_labels(request.data.get('labels') or request.data, request.user)
        except ValueError as exc:
            return _bad(exc)
        return Response({'labels': labels, 'defaults': ITEM_LABELS, 'can_edit': True})
