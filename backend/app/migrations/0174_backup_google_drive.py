"""Backup lên Google Drive: trạng thái đẩy của từng bản và cài đặt service account."""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0173_sync_choices'),
    ]

    operations = [
        migrations.CreateModel(
            name='BackupDriveSettings',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('is_active', models.BooleanField(default=False, help_text='Tự đẩy bản backup mới lên Google Drive')),
                ('credentials', models.TextField(blank=True, default='', help_text='Khóa JSON service account (đã mã hóa)')),
                ('service_account_email', models.CharField(blank=True, default='', max_length=255)),
                ('folder_id', models.CharField(blank=True, default='', help_text='ID thư mục trong Shared Drive', max_length=128)),
                ('folder_name', models.CharField(blank=True, default='', max_length=255)),
                ('drive_id', models.CharField(blank=True, default='', help_text='ID Shared Drive chứa thư mục', max_length=128)),
                ('keep_count', models.PositiveSmallIntegerField(default=30, help_text='Số bản giữ lại trên Drive')),
                ('last_check_at', models.DateTimeField(blank=True, null=True)),
                ('last_check_ok', models.BooleanField(default=False)),
                ('last_error', models.TextField(blank=True, default='')),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
            options={
                'db_table': 'backup_drive_settings',
            },
        ),
        migrations.AddField(
            model_name='backup',
            name='drive_attempts',
            field=models.PositiveSmallIntegerField(default=0),
        ),
        migrations.AddField(
            model_name='backup',
            name='drive_error',
            field=models.TextField(blank=True, default=''),
        ),
        migrations.AddField(
            model_name='backup',
            name='drive_file_id',
            field=models.CharField(blank=True, default='', max_length=128),
        ),
        migrations.AddField(
            model_name='backup',
            name='drive_last_attempt_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='backup',
            name='drive_status',
            field=models.CharField(blank=True, choices=[('', 'Chưa đẩy'), ('pending', 'Chờ đẩy'), ('uploaded', 'Đã lên Drive'), ('failed', 'Lỗi đẩy'), ('removed', 'Đã xóa trên Drive')], db_index=True, default='', max_length=20),
        ),
        migrations.AddField(
            model_name='backup',
            name='drive_uploaded_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
