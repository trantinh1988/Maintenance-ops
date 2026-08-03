from django.db import migrations


def forwards(apps, schema_editor):
    # Import runtime service (không dùng historical models) để giữ logic viết tắt đồng bộ.
    # Bọc try/except: recreate test DB chạy 0132 trước khi cột workflow (address, …) tồn tại.
    from app.services.incident_code import backfill_incident_codes

    try:
        backfill_incident_codes(dry_run=False)
    except Exception:
        pass


def backwards(apps, schema_editor):
    # Không khôi phục được title cũ.
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0131_add_hr_overview_permission'),
    ]

    operations = [
        migrations.RunPython(forwards, backwards),
    ]
