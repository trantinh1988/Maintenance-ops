"""Khách hàng (GĐ2): tự gắn công trình / phiếu mới hoặc vừa sửa vào khách hàng theo tên; xóa bản ghi → bỏ liên kết.

Không bao giờ làm hỏng việc lưu phiếu: mọi lỗi chỉ ghi log. Chọn khách hàng trên form (CustomerFieldMixin)
ghi đè sau signal này. Luật: services/customer_links.py.
"""
import logging

from django.db import transaction
from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver

from app.models import Building, ConstructionWork, Project, Repair, WarrantyProject
from app.services import customer_links as cl

logger = logging.getLogger(__name__)
LINKED_MODELS = (Building, Repair, ConstructionWork, Project, WarrantyProject)


def _auto(kind, pk):
    try:
        obj = cl._model(kind).objects.filter(pk=pk).first()
        if obj is not None and (kind != 'building' or obj.building_type in ('building', 'site')):
            with transaction.atomic():
                cl.auto_link_one(kind, obj)
    except Exception:  # noqa: BLE001 — bảng chưa migrate / lỗi khác: không chặn lưu phiếu
        logger.warning('Không tự gắn khách hàng cho %s #%s', kind, pk, exc_info=True)


@receiver(post_save, dispatch_uid='customer_links_auto')
def customer_link_auto(sender, instance, raw=False, **kwargs):
    if raw or sender not in LINKED_MODELS:
        return
    kind = cl.kind_of(instance)
    if kind:
        _auto(kind, instance.pk)


@receiver(post_delete, dispatch_uid='customer_links_cleanup')
def customer_link_cleanup(sender, instance, **kwargs):
    if sender not in LINKED_MODELS:
        return
    kind = cl.kind_of(instance)
    try:
        if kind:
            cl.clear_link(kind, instance.pk)
        if kind in ('repair', 'construction'):  # công trình của phiếu (services/customer_sites.py)
            from app.models import WorkSite

            WorkSite.objects.filter(kind=kind, object_id=instance.pk).delete()
    except Exception:  # noqa: BLE001
        logger.warning('Không bỏ được liên kết khách hàng của %s #%s', kind, instance.pk, exc_info=True)
