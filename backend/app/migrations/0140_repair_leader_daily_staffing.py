# Generated manually for Repair leader + daily staffing

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0139_incident_status_pending'),
    ]

    operations = [
        migrations.AddField(
            model_name='repair',
            name='leader',
            field=models.ForeignKey(
                blank=True,
                help_text='Người phụ trách (tuỳ chọn)',
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='led_repairs',
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddIndex(
            model_name='repair',
            index=models.Index(fields=['leader_id'], name='repairs_leader_idx'),
        ),
        migrations.CreateModel(
            name='RepairDailyStaffing',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('work_date', models.DateField(db_index=True, help_text='Ngày làm việc trên phiếu sửa chữa')),
                (
                    'shift',
                    models.CharField(
                        choices=[('full', 'Full'), ('am', 'Sáng'), ('pm', 'Chiều')],
                        db_index=True,
                        default='full',
                        help_text='Ca làm: full=1.0, am/pm=0.5',
                        max_length=8,
                    ),
                ),
                ('notes', models.TextField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                (
                    'created_by',
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name='created_repair_daily_staffing',
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    'repair',
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name='daily_staffing',
                        to='app.repair',
                    ),
                ),
                (
                    'user',
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name='repair_daily_staffing',
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                'db_table': 'repair_daily_staffing',
                'ordering': ['work_date', 'user_id'],
            },
        ),
        migrations.AddIndex(
            model_name='repairdailystaffing',
            index=models.Index(fields=['repair_id', 'work_date'], name='rp_daily_repair_date_idx'),
        ),
        migrations.AddIndex(
            model_name='repairdailystaffing',
            index=models.Index(fields=['user_id', 'work_date'], name='rp_daily_user_date_idx'),
        ),
        migrations.AddIndex(
            model_name='repairdailystaffing',
            index=models.Index(fields=['repair_id', 'user_id'], name='rp_daily_repair_user_idx'),
        ),
        migrations.AlterUniqueTogether(
            name='repairdailystaffing',
            unique_together={('repair', 'user', 'work_date')},
        ),
    ]
