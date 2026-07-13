from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0094_work_schedule_grace_minutes'),
    ]

    operations = [
        migrations.CreateModel(
            name='Department',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(db_index=True, help_text='Tên phòng ban', max_length=100, unique=True)),
                ('description', models.TextField(blank=True, help_text='Mô tả phòng ban', null=True)),
                ('status', models.CharField(db_index=True, default='active', max_length=50)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
            options={
                'db_table': 'departments',
                'ordering': ['name'],
            },
        ),
        migrations.AddIndex(
            model_name='department',
            index=models.Index(fields=['status'], name='departments_status_idx'),
        ),
    ]
