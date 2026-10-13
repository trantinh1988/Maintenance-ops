from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0164_staff_task_project_source'),
    ]

    operations = [
        migrations.CreateModel(
            name='WorkDailyNote',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('source_type', models.CharField(choices=[('construction', 'Hạng mục nhỏ'), ('maintenance', 'Bảo trì'), ('incident', 'Sự cố'), ('repair', 'Sửa chữa'), ('project', 'Dự án')], db_index=True, max_length=20)),
                ('source_id', models.PositiveIntegerField(db_index=True)),
                ('work_date', models.DateField(db_index=True)),
                ('body', models.TextField(blank=True, default='')),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('updated_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='work_daily_notes', to='app.user')),
            ],
            options={
                'db_table': 'work_daily_notes',
                'ordering': ['-work_date', '-id'],
                'unique_together': {('source_type', 'source_id', 'work_date')},
            },
        ),
    ]
