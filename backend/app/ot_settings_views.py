"""Trang Nhân sự → Cài đặt OT (đặc tả OT mục 11). Quyền module ot_settings:
view = xem · edit = thông số vận hành (11.1–11.6) · edit_pay = hệ số lương (11.7, Nhân sự / Kế toán).
"""
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import PublicHoliday, User
from .permissions import HasModulePermission, user_has_module_action
from .services import ot_policy


def _flags(user):
    return {
        'view': user_has_module_action(user, 'ot_settings', 'view'),
        'edit': user_has_module_action(user, 'ot_settings', 'edit'),
        'edit_pay': user_has_module_action(user, 'ot_settings', 'edit_pay'),
        'edit_holidays': user_has_module_action(user, 'hr_attendance', 'create'),
    }


def _payload(request):
    flags = _flags(request.user)
    try:
        year = int(request.query_params.get('year') or timezone.localdate().year)
    except (TypeError, ValueError):
        year = timezone.localdate().year
    data = {
        'today': timezone.localdate().isoformat(),
        'permissions': flags,
        'policy': ot_policy.versions(ot_policy.OvertimePolicy, ot_policy.POLICY_FIELDS),
        'pay': ot_policy.versions(ot_policy.OvertimePayRate, ot_policy.PAY_FIELDS),
        'history': ot_policy.history(),
        'holidays': {
            'year': year,
            'items': [
                {'id': row.id, 'date': row.date.isoformat(), 'name': row.name}
                for row in PublicHoliday.objects.filter(date__year=year).order_by('date')
            ],
        },
        'options': {
            'kinds': [{'value': key, 'label': label} for key, label in ot_policy.KIND_LABEL.items()],
            'weekdays': [{'value': index, 'label': label} for index, label in enumerate(ot_policy.WEEKDAY_LABEL)],
            'labels': {
                **{name: label for name, (label, _kind) in ot_policy.POLICY_FIELDS.items()},
                **{name: label for name, (label, _kind) in ot_policy.PAY_FIELDS.items()},
            },
        },
    }
    if flags['edit']:
        data['options']['escalate_candidates'] = [
            {'id': user.id, 'name': user.full_name or user.username}
            for user in User.objects.filter(status='active', is_terminated=False)
            .exclude(role='technician').order_by('full_name', 'username')
        ]
    return data


class OvertimeSettingsPageView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'ot_settings'
    module_method_actions = {'GET': 'view'}

    def get(self, request):
        return Response(_payload(request))


class _SaveVersionView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'ot_settings'
    action_name = 'edit'
    saver = None
    kind = ''

    def post(self, request):
        if not user_has_module_action(request.user, 'ot_settings', self.action_name):
            return Response({'detail': 'Bạn không có quyền sửa mục này'}, status=status.HTTP_403_FORBIDDEN)
        data = request.data if isinstance(request.data, dict) else {}
        effective_from = parse_date(str(data.get('effective_from') or ''))
        try:
            type(self).saver(request.user, effective_from, data)
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(_payload(request))

    def delete(self, request):
        if not user_has_module_action(request.user, 'ot_settings', self.action_name):
            return Response({'detail': 'Bạn không có quyền sửa mục này'}, status=status.HTTP_403_FORBIDDEN)
        effective_from = parse_date(str(request.query_params.get('effective_from') or ''))
        if effective_from is None:
            return Response({'detail': 'Thiếu ngày áp dụng'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            ot_policy.delete_version(request.user, self.kind, effective_from)
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(_payload(request))


class OvertimePolicySaveView(_SaveVersionView):
    module_method_actions = {'POST': 'edit', 'DELETE': 'edit'}
    action_name = 'edit'
    saver = staticmethod(ot_policy.save_policy)
    kind = ot_policy.OvertimePolicyChange.KIND_POLICY


class OvertimePayRateSaveView(_SaveVersionView):
    module_method_actions = {'POST': 'edit_pay', 'DELETE': 'edit_pay'}
    action_name = 'edit_pay'
    saver = staticmethod(ot_policy.save_pay_rate)
    kind = ot_policy.OvertimePolicyChange.KIND_PAY
