# Generated manually for operating year support (năm vận hành).
# Migration an toàn: thêm trường nullable, backfill từ dữ liệu hiện có, không xóa dữ liệu.

from django.db import migrations, models


def backfill_operating_year(apps, schema_editor):
    """
    Backfill operating_year từ next_maintenance_date hoặc MaintenancePlan.start_date.
    Không ghi đè nếu đã có giá trị; giữ nguyên dữ liệu cũ.
    """
    MaintenanceSchedule = apps.get_model('app', 'MaintenanceSchedule')
    MaintenancePlan = apps.get_model('app', 'MaintenancePlan')
    for schedule in MaintenanceSchedule.objects.all():
        if schedule.operating_year is not None:
            continue
        year = None
        if schedule.next_maintenance_date:
            year = schedule.next_maintenance_date.year
        if year is None:
            try:
                plan = MaintenancePlan.objects.get(schedule_id=schedule.id)
                if plan.start_date:
                    year = plan.start_date.year
            except MaintenancePlan.DoesNotExist:
                pass
        if year is not None:
            schedule.operating_year = year
            schedule.save(update_fields=['operating_year'])


def noop_reverse(apps, schema_editor):
    """Reverse: không xóa dữ liệu, chỉ bỏ cột khi rollback."""
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0045_rename_maintenance_hist_trang_thai_idx_maintenance_trang_t_c412db_idx_and_more'),
    ]

    operations = [
        migrations.AddField(
            model_name='maintenanceschedule',
            name='operating_year',
            field=models.IntegerField(
                blank=True,
                db_index=True,
                help_text='Năm vận hành: dùng để lọc danh sách công trình bảo trì theo năm',
                null=True
            ),
        ),
        migrations.RunPython(backfill_operating_year, noop_reverse),
    ]
