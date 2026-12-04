import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0234_announcement_send_channel'),
    ]

    operations = [
        migrations.CreateModel(
            name='GreetingSettings',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('show_company', models.BooleanField(default=True)),
                ('show_logo', models.BooleanField(default=True)),
                ('company_label', models.CharField(blank=True, default='', help_text='Tên công ty trong lời chúc ({cong_ty}); trống = tên ngắn ở Cài đặt', max_length=80)),
                ('types', models.JSONField(blank=True, default=dict)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('updated_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL)),
            ],
            options={'db_table': 'greeting_settings'},
        ),
        migrations.CreateModel(
            name='GreetingCard',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('kind', models.CharField(choices=[('birthday', 'Sinh nhật'), ('anniversary', 'Kỷ niệm năm làm việc'), ('welcome', 'Chào mừng nhân viên mới'), ('commend', 'Tuyên dương / khen thưởng')], max_length=20)),
                ('occasion_date', models.DateField()),
                ('send_at', models.DateTimeField(blank=True, help_text='Trống = theo giờ gửi của loại thiệp', null=True)),
                ('auto_key', models.CharField(blank=True, max_length=60, null=True, unique=True)),
                ('years', models.PositiveSmallIntegerField(blank=True, null=True)),
                ('template', models.CharField(blank=True, default='', max_length=40)),
                ('eyebrow', models.CharField(blank=True, default='', max_length=60)),
                ('headline', models.CharField(blank=True, default='', max_length=120)),
                ('message', models.TextField(blank=True, default='')),
                ('status', models.CharField(choices=[('scheduled', 'Chờ gửi'), ('sending', 'Đang gửi'), ('sent', 'Đã gửi'), ('failed', 'Lỗi'), ('skipped', 'Bỏ qua')], db_index=True, default='scheduled', max_length=10)),
                ('channel', models.CharField(blank=True, default='', max_length=10)),
                ('error', models.CharField(blank=True, default='', max_length=200)),
                ('sent_at', models.DateTimeField(blank=True, null=True)),
                ('image', models.BinaryField(blank=True, null=True)),
                ('image_version', models.CharField(blank=True, default='', max_length=32)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('created_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL)),
                ('person', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='+', to=settings.AUTH_USER_MODEL)),
            ],
            options={'db_table': 'greeting_cards', 'ordering': ['-occasion_date', '-id']},
        ),
        migrations.AddIndex(
            model_name='greetingcard',
            index=models.Index(fields=['status', 'occasion_date'], name='greeting_status_date_idx'),
        ),
    ]
