"""Xác nhận hoàn thành: áp luật «Hoàn thành lúc» + ghi WorkCompletion cho mọi đường lưu (services/work_completion.py).

pre_save: phiếu vừa vào trạng thái xong →
  - giờ kết thúc do người dùng gửi kèm (khác DB) hoặc giờ đã nhập qua `completion_override` → giữ (kẹp ≤ bây giờ, ≥ bắt đầu);
  - không gửi → giờ sớm hơn giữa bây giờ và giờ kết thúc kế hoạch.
  Giờ được đặt lên instance trước khi signal lưới (prune / fit trong signals.py) chạy ở post_save.
post_save: lưu bằng update_fields không gồm cột giờ kết thúc (vd. Bảng công việc) → ghi bổ sung bằng update();
  ghi WorkCompletion (người xác nhận = current user, Telegram đặt trong handle_callback). Mở lại → xóa dòng.
"""
from __future__ import annotations

import logging

from django.db.models.signals import post_save, pre_save

from app.services import work_completion as wc

logger = logging.getLogger(__name__)

_MODELS = {
    'app.Incident': 'incident',
    'app.Repair': 'repair',
    'app.ConstructionWork': 'construction',
    'app.PersonnelTask': None,  # theo work_type
}


def _kind(sender_label, instance):
    kind = _MODELS.get(sender_label)
    if kind:
        return kind
    work_type = getattr(instance, 'work_type', None)
    if work_type == 'maintenance':
        return 'maintenance'
    if work_type == 'incident':
        return wc.INCIDENT_TASK
    return None


def _spec(kind):
    return wc.KINDS['incident' if kind == wc.INCIDENT_TASK else kind]


def _done_set(kind):
    if kind == wc.INCIDENT_TASK:
        return wc.KINDS['maintenance']['done']
    return _spec(kind)['done']


def _fields(kind):
    if kind == wc.INCIDENT_TASK:
        return 'execution_date', 'end_date', 'end_date'
    spec = _spec(kind)
    return spec['start'], spec['end'], spec['planned']


def before_save(sender, instance, **kwargs):
    instance.__dict__.pop('_wc_ctx', None)
    instance.__dict__.pop('_wc_reopen', None)
    if kwargs.get('raw') or not getattr(instance, 'pk', None):
        return
    kind = _kind(sender._meta.label, instance)
    if not kind:
        return
    start_f, end_f, planned_f = _fields(kind)
    done = _done_set(kind)
    new_status = getattr(instance, 'status', '') or ''
    update_fields = kwargs.get('update_fields')
    if update_fields is not None and 'status' not in update_fields:
        return
    try:
        columns = {'status', end_f, planned_f}
        old = sender.objects.filter(pk=instance.pk).values(*columns).first()
    except Exception:
        logger.exception('[work completion] read previous failed %s#%s', kind, instance.pk)
        return
    if not old:
        return
    old_status = old.get('status') or ''
    if new_status in done and old_status not in done:
        current = getattr(instance, end_f, None)
        override = wc.current_override(kind if kind != wc.INCIDENT_TASK else 'incident',
                                       getattr(instance, 'incident_id', None) if kind == wc.INCIDENT_TASK else instance.pk)
        requested = None
        entered = False
        if override and override.get('at') is not None:
            requested, entered = override['at'], True
        elif current is not None and current != old.get(end_f) and (
            update_fields is None or end_f in update_fields
        ):
            requested, entered = current, True
        planned = old.get(planned_f) if planned_f != end_f else old.get(end_f)
        if kind == 'repair':
            planned = getattr(instance, planned_f, None) or old.get(planned_f)
        try:
            actual = wc.resolve_completed_at(getattr(instance, start_f, None), planned, requested)
        except wc.CompletionError:
            return
        setattr(instance, end_f, actual)
        instance._wc_ctx = {
            'kind': kind,
            'end_field': end_f,
            'actual': actual,
            'planned': planned,
            'entered': entered,
            'note': (override or {}).get('note', ''),
            'persist': update_fields is not None and end_f not in update_fields,
        }
    elif old_status in done and new_status not in done and kind != wc.INCIDENT_TASK:
        instance._wc_reopen = kind


def after_save(sender, instance, created, **kwargs):
    if kwargs.get('raw') or created:
        return
    ctx = instance.__dict__.pop('_wc_ctx', None)
    reopen = instance.__dict__.pop('_wc_reopen', None)
    try:
        if ctx:
            if ctx['persist']:
                sender.objects.filter(pk=instance.pk).update(**{ctx['end_field']: ctx['actual']})
            if ctx['kind'] != wc.INCIDENT_TASK:
                from app.middleware.current_user import get_current_user

                wc.record_completion(
                    ctx['kind'], instance,
                    completed_at=ctx['actual'],
                    planned_end=ctx['planned'],
                    actor=get_current_user(),
                    time_entered=ctx['entered'],
                    note=ctx['note'],
                )
        elif reopen:
            wc.clear_completion(reopen, instance.pk)
    except Exception:
        logger.exception('[work completion] after save failed %s#%s', sender._meta.label, instance.pk)


for _label in _MODELS:
    pre_save.connect(before_save, sender=_label, dispatch_uid=f'work_completion_pre_{_label}')
    post_save.connect(after_save, sender=_label, dispatch_uid=f'work_completion_post_{_label}')
