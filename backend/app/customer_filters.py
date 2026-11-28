"""Lọc danh sách việc theo khách hàng / nhóm khách hàng (GĐ4a, 2026-11-28).

Tham số (mọi API danh sách gắn `CustomerFilterBackend`):
  ?customer=<id>[,<id>…]        khách hàng; `none` = chưa gắn / không thuộc khách hàng nào
  ?customer_group=<id>[,<id>…]  nhóm khách hàng; `none` = khách hàng chưa có nhóm
Viewset khai báo `customer_filter = ('repair', None)` (liên kết trực tiếp kind repair) hoặc
`('building', 'building_id')` (Sự cố, Điều phối bảo trì: theo khách hàng của công trình).
Là filter backend (không phải override filter_queryset) để IncidentViewSet — tự chạy từng backend khi có
từ khóa — vẫn áp. Bảng chưa migrate → bỏ qua, không làm hỏng danh sách.
"""
import logging

from rest_framework.filters import BaseFilterBackend
from rest_framework.settings import api_settings

logger = logging.getLogger(__name__)


def _ids(raw):
    out, none = [], False
    for part in str(raw or '').split(','):
        part = part.strip()
        if part == 'none':
            none = True
        elif part.isdigit():
            out.append(int(part))
    return out, none


def apply_customer_filter(queryset, params, kind, via=None):
    from app.models import CustomerLink
    from django.db.models import Q

    customers, customer_none = _ids(params.get('customer'))
    groups, group_none = _ids(params.get('customer_group'))
    if not (customers or customer_none or groups or group_none):
        return queryset
    field = f'{via}__in' if via else 'pk__in'
    links = CustomerLink.objects.filter(kind=kind, customer__isnull=False)

    if customers or customer_none:
        cond = Q()
        if customers:
            cond |= Q(**{field: links.filter(customer_id__in=customers).values('object_id')})
        if customer_none:
            cond |= ~Q(**{field: links.values('object_id')})
        queryset = queryset.filter(cond)
    if groups or group_none:
        sel = Q(customer__group_id__in=groups) if groups else Q(pk__in=[])
        if group_none:
            sel |= Q(customer__group__isnull=True)
        queryset = queryset.filter(**{field: links.filter(sel).values('object_id')})
    return queryset


class CustomerFilterBackend(BaseFilterBackend):
    def filter_queryset(self, request, queryset, view):
        spec = getattr(view, 'customer_filter', None)
        if not spec:
            return queryset
        try:
            return apply_customer_filter(queryset, request.query_params, spec[0], spec[1])
        except Exception:  # noqa: BLE001 — bảng chưa migrate
            logger.warning('Không lọc được theo khách hàng', exc_info=True)
            return queryset


def with_customer_filter():
    """filter_backends mặc định + lọc khách hàng."""
    return [*api_settings.DEFAULT_FILTER_BACKENDS, CustomerFilterBackend]
