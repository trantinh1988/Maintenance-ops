# Lộ trình E6 (2026-12-03): lý do thực thu lệch dự kiến của phiếu Sửa chữa — bảng riêng.

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0228_repair_code_site'),
    ]

    operations = [
        migrations.CreateModel(
            name='RepairCostNote',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('reason', models.TextField()),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('created_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL)),
                ('repair', models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, related_name='cost_note', to='app.repair')),
            ],
            options={
                'db_table': 'repair_cost_notes',
            },
        ),
    ]
