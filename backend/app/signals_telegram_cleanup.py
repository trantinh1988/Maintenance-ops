"""Phiếu nguồn sang trạng thái xong → dọn tin Telegram của việc đó (services/telegram_cleanup.py).

Dùng cùng mốc với chuông (`signals_bell.DONE_STATUSES`) và trạng thái trước khi lưu do pre_save của
signals_bell ghi vào instance (`_bell_prev_status`), nên file này phải nạp sau signals_bell.
Mở lại phiếu (rời trạng thái xong) trước khi dọn → hủy lệnh dọn.
"""
from __future__ import annotations

import logging

from django.db.models.signals import post_save
from django.dispatch import receiver

from app.signals_bell import DONE_STATUSES

logger = logging.getLogger(__name__)


def _changed(instance, created, entity, kind):
    if created or not getattr(instance, 'pk', None):
        return
    done = DONE_STATUSES[entity]
    now_done = (getattr(instance, 'status', None) or '') in done
    was_done = (getattr(instance, '_bell_prev_status', None) or '') in done
    if now_done == was_done:
        return
    try:
        from app.services import telegram_cleanup
        if now_done:
            telegram_cleanup.source_done(kind, instance.pk)
        else:
            telegram_cleanup.source_reopened(kind, instance.pk)
    except Exception:
        logger.warning('telegram cleanup signal failed %s#%s', kind, instance.pk, exc_info=True)


@receiver(post_save, sender='app.Incident')
def incident_cleanup(sender, instance, created, **kwargs):
    if not kwargs.get('raw'):
        _changed(instance, created, 'incident', 'incident')


@receiver(post_save, sender='app.Repair')
def repair_cleanup(sender, instance, created, **kwargs):
    if not kwargs.get('raw'):
        _changed(instance, created, 'repair', 'repair')


@receiver(post_save, sender='app.ConstructionWork')
def construction_cleanup(sender, instance, created, **kwargs):
    if not kwargs.get('raw'):
        _changed(instance, created, 'construction_work', 'construction')


@receiver(post_save, sender='app.PersonnelTask')
def maintenance_cleanup(sender, instance, created, **kwargs):
    if not kwargs.get('raw') and getattr(instance, 'work_type', None) == 'maintenance':
        _changed(instance, created, 'maintenance', 'maintenance')


@receiver(post_save, sender='app.Project')
def project_cleanup(sender, instance, created, **kwargs):
    if not kwargs.get('raw'):
        _changed(instance, created, 'project', 'project')
