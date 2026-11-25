"""Chuyến nhiều chặng (services/ot_travel.py): việc vừa Hoàn thành mà đội còn ở công trình đó → Telegram hỏi người
phụ trách «Tiếp theo?» (🏠 Về công ty / 🚐 Đi tiếp / Để sau). Chạy sau commit, lỗi không chặn lưu StaffTask."""
import logging

from django.db import transaction
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

from app.models import StaffTask

logger = logging.getLogger(__name__)


@receiver(pre_save, sender=StaffTask, dispatch_uid='ot_travel_task_pre')
def _remember_status(sender, instance, **kwargs):
    instance._travel_prev_status = (
        StaffTask.objects.filter(pk=instance.pk).values_list('status', flat=True).first() if instance.pk else None
    )


@receiver(post_save, sender=StaffTask, dispatch_uid='ot_travel_task_post')
def _after_done(sender, instance, created=False, **kwargs):
    if instance.status != StaffTask.STATUS_DONE or getattr(instance, '_travel_prev_status', None) == StaffTask.STATUS_DONE:
        return
    task_id = instance.pk

    def send():
        try:
            from app.services.telegram_travel import prompt_after_done
            prompt_after_done(task_id)
        except Exception:
            logger.warning('travel after-done prompt failed task=%s', task_id, exc_info=True)

    transaction.on_commit(send)
