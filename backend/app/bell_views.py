"""Chuông thông báo — `GET /api/bell-feed/`.

- `?recent=1&limit=` : sự kiện gần nhất người dùng được nghe (mở app / F5), mới nhất cuối.
- `?after_id=&limit=`: sự kiện mới hơn mốc (poll).
- `?bootstrap=1`     : chỉ trả mốc mới nhất (bản cũ của giao diện).

Luôn bỏ sự kiện do chính người dùng tạo; lọc theo ma trận quyền ở
`filter_bell_queryset_for_user`. `cursor_id` = mốc poll tiếp theo.
"""
from django.db.models import Q
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from app.models import BellEvent
from app.serializers import BellEventSerializer
from app.services.bell_events import filter_bell_queryset_for_user

RECENT_LIMIT = 30
POLL_LIMIT = 20
MAX_LIMIT = 50


def _int_param(request, name, default, low, high):
    try:
        value = int(request.query_params.get(name, default))
    except (TypeError, ValueError):
        value = default
    return min(max(low, value), high)


def _latest_id():
    return BellEvent.objects.order_by('-id').values_list('id', flat=True).first() or 0


def _serialize(rows, user):
    from app.services.staff_task_service import task_subject_ids

    subject_ids = task_subject_ids(user)
    data = BellEventSerializer(rows, many=True).data
    for row in data:
        leader_id = (row.get('metadata') or {}).get('leader_id')
        row['mine'] = bool(leader_id) and leader_id in subject_ids
    return data


class BellFeedView(APIView):
    permission_classes = [IsAuthenticated]
    # Poll nhẹ — không chiếm UserRateThrottle toàn cục.
    throttle_classes = []

    def get(self, request):
        user = request.user
        if request.query_params.get('bootstrap') == '1':
            return Response({'latest_id': _latest_id(), 'results': []})

        not_mine = Q(actor_id__isnull=True) | ~Q(actor_id=user.id)

        if request.query_params.get('recent') == '1':
            limit = _int_param(request, 'limit', RECENT_LIMIT, 1, MAX_LIMIT)
            latest_id = _latest_id()
            base = BellEvent.objects.filter(id__lte=latest_id).filter(not_mine)
            rows = list(filter_bell_queryset_for_user(base, user).order_by('-id')[:limit])
            rows.reverse()
            return Response({
                'results': _serialize(rows, user),
                'cursor_id': latest_id,
                'latest_id': latest_id,
            })

        after_id = _int_param(request, 'after_id', 0, 0, 2**63 - 1)
        limit = _int_param(request, 'limit', POLL_LIMIT, 1, MAX_LIMIT)
        # Chốt mốc trước khi đọc: sự kiện ghi xen giữa sẽ vào lượt poll sau, không bị nhảy qua.
        latest_id = _latest_id()
        base = BellEvent.objects.filter(id__gt=after_id, id__lte=latest_id).filter(not_mine)
        visible = list(filter_bell_queryset_for_user(base, user).order_by('id')[:limit])
        # Hết trang kết quả thì nhảy mốc qua sự kiện không thuộc mình,
        # để phiếu giao sau đó vẫn phát chuông mới.
        if len(visible) < limit:
            cursor_id = max(latest_id, after_id)
        else:
            cursor_id = visible[-1].id
        return Response({'results': _serialize(visible, user), 'cursor_id': cursor_id})
