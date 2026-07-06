from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0085_merge_overtime_and_admin_index'),
    ]

    operations = [
        migrations.CreateModel(
            name='WorkScheduleSettings',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('business_hour_start', models.TimeField(default='08:00:00', help_text='Giờ bắt đầu hành chính')),
                ('business_hour_end', models.TimeField(default='17:00:00', help_text='Giờ kết thúc hành chính')),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('updated_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='work_schedule_settings_updates', to='app.user')),
            ],
            options={
                'verbose_name': 'Cài đặt lịch công tác',
                'verbose_name_plural': 'Cài đặt lịch công tác',
                'db_table': 'work_schedule_settings',
            },
        ),
        migrations.RunPython(
            code=lambda apps, schema_editor: apps.get_model('app', 'WorkScheduleSettings').objects.get_or_create(pk=1),
            reverse_code=migrations.RunPython.noop,
        ),
    ]
