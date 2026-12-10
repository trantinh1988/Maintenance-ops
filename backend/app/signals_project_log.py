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
        return  # tạo mới đã 100% (nhập dữ liệu cũ, sao chép dự án) → không đóng ngày hôm nay
    try:
        instance._log_prev_progress = (
            sender.objects.filter(pk=instance.pk).values_list('progress_percent', flat=True).first()
        )
    except Exception:
        instance._log_prev_progress = None
    _stamp_completed_date(instance)


def _stamp_completed_date(instance):
    """«Ngày hoàn thành» Công việc tự ghi khi đạt 100% (chủ app chốt 2026-12-10: Báo cáo tổng hợp tính dự án xong
    theo ngày thi công xong = ngày Công việc lá cuối cùng đạt 100%). Đã có ngày (nhập tay) thì giữ; tụt dưới 100%
    từ 100% thì xóa. Chỉ khi % ĐỔI (Công việc đã có) — tạo mới ở 100% là dữ liệu cũ, ghi hôm nay sẽ sai ngày
    (CI 2026-12-10: test đóng góp nhân sự). Mọi đường đổi % (Bảng tiến độ, Bảng công việc, Telegram / Zalo)
    đều qua save()."""
    try:
        progress = int(instance.progress_percent or 0)
        before = getattr(instance, '_log_prev_progress', None)
        if before is None:
            return
        if progress >= 100 and int(before) < 100 and not instance.completed_date:
            from django.utils import timezone

            instance.completed_date = timezone.localdate()
        elif progress < 100 and instance.completed_date and int(before) >= 100:
            instance.completed_date = None
    except Exception:
        logger.warning('stamp completed_date failed task=%s', getattr(instance, 'pk', None), exc_info=True)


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
