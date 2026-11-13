"""Chuyển dữ liệu ghi nhầm vào tài khoản đăng nhập về hồ sơ nhân viên (services/people, 2026-11-13).

Tài khoản đăng nhập của nhân viên trỏ tới hồ sơ qua `User.staff_profile`. Mọi «người làm» phải là hồ sơ;
dữ liệu cũ từng ghi vào tài khoản (ô chấm công khởi tạo cho cả tài khoản, ô lưới, việc trên Bảng công việc,
danh sách người làm…). Lệnh này:
- bảng có khóa người: đổi sang hồ sơ; nếu hồ sơ đã có bản ghi cùng khóa (cùng ngày / việc…) thì xóa bản của
  tài khoản (giữ bản của hồ sơ — vd. ô chấm công hồ sơ đã có cho ngày đó);
- danh sách người làm (JSON id): quy về hồ sơ, bỏ trùng;
- người phụ trách (leader / project_manager): quy về hồ sơ.
Ghi thẳng bằng queryset.update / delete (không chạy signal, không gửi Telegram).

    python manage.py merge_account_records           # chạy thử: chỉ báo cáo
    python manage.py merge_account_records --apply   # sửa thật (một transaction)
"""
from collections import Counter

from django.apps import apps
from django.core.management.base import BaseCommand
from django.db import transaction

# (model, trường người, các trường còn lại của khóa duy nhất — rỗng = không có khóa, chỉ đổi)
KEYED = [
    ('Timesheet', 'employee', ('year', 'month', 'day')),
    ('PersonnelTaskDailyStaffing', 'user', ('personnel_task', 'work_date')),
    ('RepairDailyStaffing', 'user', ('repair', 'work_date')),
    ('ConstructionWorkDailyStaffing', 'user', ('construction_work', 'work_date')),
    ('ProjectTaskDailyStaffing', 'user', ('task', 'work_date')),
    ('OvertimeSessionMember', 'user', ('session',)),
    ('OvertimeRecord', 'employee', ('source_type', 'source_id', 'work_date')),
    ('LeaveBalance', 'employee', ('year', 'leave_category')),
    ('OvertimePlanCell', 'user', ('source_type', 'source_id', 'project_task', 'work_date')),
    ('StaffTask', 'assignee', ('source_type', 'source_id')),
    ('LeaveRequest', 'employee', ()),
]
LEADERS = [
    ('Incident', 'leader'), ('Repair', 'leader'), ('PersonnelTask', 'leader'),
    ('ConstructionWork', 'leader'), ('WarrantyProject', 'leader'), ('Project', 'project_manager'),
]
LABELS = {
    'Timesheet': 'Ô chấm công', 'PersonnelTaskDailyStaffing': 'Ô lưới Bảo trì / Sự cố',
    'RepairDailyStaffing': 'Ô lưới Sửa chữa', 'ConstructionWorkDailyStaffing': 'Ô lưới Hạng mục nhỏ',
    'ProjectTaskDailyStaffing': 'Ô lưới Dự án', 'OvertimeSessionMember': 'Thành viên phiếu OT',
    'OvertimeRecord': 'Dòng Bảng OT', 'LeaveBalance': 'Số ngày phép', 'OvertimePlanCell': 'Ô Tăng ca',
    'StaffTask': 'Việc trên Bảng công việc', 'LeaveRequest': 'Đơn nghỉ',
    'Incident': 'Sự cố', 'Repair': 'Phiếu sửa chữa', 'ConstructionWork': 'Hạng mục nhỏ',
    'WarrantyProject': 'Công trình bảo hành', 'PersonnelTask': 'Việc Điều phối', 'Project': 'Dự án',
}


class Command(BaseCommand):
    help = 'Chuyển dữ liệu ghi nhầm vào tài khoản đăng nhập về hồ sơ nhân viên (mặc định chạy thử)'

    def add_arguments(self, parser):
        parser.add_argument('--apply', action='store_true', help='Sửa thật (mặc định chỉ báo cáo)')

    def handle(self, *args, **options):
        from app.models import User
        from app.services.people import PERSON_LIST_FIELDS, to_person_list

        apply = options['apply']
        links = dict(User.objects.filter(staff_profile__isnull=False).values_list('id', 'staff_profile_id'))
        names = dict(User.objects.filter(id__in=set(links) | set(links.values())).values_list('id', 'full_name'))
        self.stdout.write(f'{len(links)} tài khoản đăng nhập trỏ tới hồ sơ nhân viên.')
        report = Counter()
        people = Counter()

        with transaction.atomic():
            for model_name, field, keys in KEYED:
                model = apps.get_model('app', model_name)
                rows = model.objects.filter(**{f'{field}_id__in': list(links)})
                for row in rows.iterator():
                    account = getattr(row, f'{field}_id')
                    profile = links[account]
                    duplicate = bool(keys) and model.objects.filter(
                        **{f'{field}_id': profile},
                        **{f'{k}_id' if model._meta.get_field(k).is_relation else k: getattr(
                            row, f'{k}_id' if model._meta.get_field(k).is_relation else k) for k in keys},
                    ).exclude(pk=row.pk).exists()
                    people[names.get(profile, profile)] += 1
                    if duplicate:
                        report[(model_name, 'xóa bản trùng')] += 1
                        if apply:
                            model.objects.filter(pk=row.pk).delete()
                    else:
                        report[(model_name, 'chuyển về hồ sơ')] += 1
                        if apply:
                            model.objects.filter(pk=row.pk).update(**{f'{field}_id': profile})

            for model_name, fields in PERSON_LIST_FIELDS.items():
                model = apps.get_model('app', model_name)
                for pk, *values in model.objects.values_list('pk', *fields).iterator():
                    changes = {}
                    for field, value in zip(fields, values):
                        if isinstance(value, list) and value:
                            fixed = to_person_list(value)
                            if fixed != [int(v) for v in value if str(v).lstrip('-').isdigit()]:
                                changes[field] = fixed
                    if changes:
                        report[(model_name, 'sửa danh sách người làm')] += 1
                        if apply:
                            model.objects.filter(pk=pk).update(**changes)

            for model_name, field in LEADERS:
                model = apps.get_model('app', model_name)
                for account, profile in links.items():
                    n = model.objects.filter(**{f'{field}_id': account}).count()
                    if n:
                        report[(model_name, 'người phụ trách về hồ sơ')] += n
                        people[names.get(profile, profile)] += n
                        if apply:
                            model.objects.filter(**{f'{field}_id': account}).update(**{f'{field}_id': profile})

        if not report:
            self.stdout.write(self.style.SUCCESS('Không có dữ liệu nào ghi nhầm vào tài khoản đăng nhập.'))
            return
        for (model_name, action), n in sorted(report.items()):
            self.stdout.write(f'  {LABELS.get(model_name, model_name)}: {action} — {n}')
        self.stdout.write('Theo người: ' + ', '.join(f'{name} ({n})' for name, n in people.most_common()))
        if apply:
            self.stdout.write(self.style.SUCCESS('Đã sửa.'))
        else:
            self.stdout.write('Chạy thử — thêm --apply để sửa.')
