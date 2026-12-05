"""Nhật ký công trình: % Công việc lá đổi → ghi % trước → sau vào dòng nhật ký hôm nay
(services/project_daily_log.record_progress). Đổi từ Bảng tiến độ hoặc nút Telegram / Zalo đều qua save().
Lỗi không bao giờ chặn việc lưu Công việc."""
import logging

from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

logger = logging.getLogger(__name__)


@receiver(pre_save, sender='app.ProjectTask')
def _remember_progress(sender, instance, **kwargs):
    if not instance.pk:
        instance._log_prev_progress = None
        return
    try:
        instance._log_prev_progress = (
            sender.objects.filter(pk=instance.pk).values_list('progress_percent', flat=True).first()
        )
    except Exception:
        instance._log_prev_progress = None


@receiver(post_save, sender='app.ProjectTask')
def _record_progress(sender, instance, created, **kwargs):
    if created:
        return
    before = getattr(instance, '_log_prev_progress', None)
    after = instance.progress_percent
    if before is None or after is None or int(before) == int(after):
        return
    try:
        if sender.objects.filter(parent_task_id=instance.pk).exists():
            return  # việc cha: % do rollup tính
        from app.middleware.current_user import get_current_user
        from app.services.project_daily_log import record_progress

        user = get_current_user()
        if user is not None and not getattr(user, 'is_authenticated', False):
            user = None
        record_progress(instance, int(before), int(after), user)
    except Exception:
        logger.warning('project log progress failed task=%s', instance.pk, exc_info=True)
