from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0229_repair_cost_notes'),
    ]

    operations = [
        migrations.CreateModel(
            name='MaintenanceRoundWaiver',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('dot', models.PositiveIntegerField()),
                ('kind', models.CharField(choices=[('skip', 'Bỏ đợt'), ('merge', 'Gộp vào đợt sau')], default='skip', max_length=10)),
                ('reason', models.TextField()),
                ('status', models.CharField(choices=[('pending', 'Chờ duyệt'), ('approved', 'Đã duyệt'), ('rejected', 'Từ chối')], db_index=True, default='pending', max_length=10)),
                ('requested_at', models.DateTimeField(auto_now_add=True)),
                ('reviewed_at', models.DateTimeField(blank=True, null=True)),
                ('review_note', models.TextField(blank=True, default='')),
                ('requested_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL)),
                ('reviewed_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL)),
                ('schedule', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='round_waivers', to='app.maintenanceschedule')),
            ],
            options={
                'db_table': 'maintenance_round_waivers',
            },
        ),
        migrations.AddConstraint(
            model_name='maintenanceroundwaiver',
            constraint=models.UniqueConstraint(fields=('schedule', 'dot'), name='round_waiver_schedule_dot'),
        ),
    ]
