"""Cấp mã phiếu Sửa chữa khi tạo phiếu (services/repair_code.py).

on_commit: sau khi serializer gắn công trình / khách hàng (tên dùng để viết tắt đã chốt). `RepairViewSet.perform_create`
gọi `ensure_code` ngay để API trả mã trong cùng response; đường tạo khác (lệnh, Sự cố → Sửa chữa…) nhận mã ở đây.
Lỗi không bao giờ chặn lưu phiếu."""
from django.db import transaction
from django.db.models.signals import post_save
from django.dispatch import receiver

from app.models import Repair


@receiver(post_save, sender=Repair, dispatch_uid='repair_code_on_create')
def _repair_code_on_create(sender, instance, created, raw=False, **kwargs):
    if raw or not created:
        return
    from app.services.repair_code import ensure_code

    repair_id = instance.pk
    transaction.on_commit(lambda: ensure_code(repair_id))
