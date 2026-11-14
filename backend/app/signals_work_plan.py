"""Kế hoạch gốc: chụp tự động ở lần lưu đầu tiên sau khi việc bắt đầu (services/work_plan.py)."""
from django.db.models.signals import post_save, pre_save

from app.services import work_plan

_LABELS = ('app.PersonnelTask', 'app.Incident', 'app.Repair', 'app.ConstructionWork', 'app.ProjectTask')

for _label in _LABELS:
    pre_save.connect(work_plan.capture_before_save, sender=_label, dispatch_uid=f'work_plan_pre_{_label}')
    post_save.connect(work_plan.capture_after_create, sender=_label, dispatch_uid=f'work_plan_post_{_label}')
