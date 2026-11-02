from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0177_telegram_notify_warehouse'),
    ]

    operations = [
        migrations.AddField(
            model_name='equipmentassetcategory',
            name='stays_on_site',
            field=models.BooleanField(
                default=False,
                help_text='Để tại công trình (thang, giàn giáo, máy lớn): phiếu xuất tự cố định tại công trình',
            ),
        ),
        migrations.CreateModel(
            name='WarehouseSettings',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('reminder_enabled', models.BooleanField(default=False, help_text='Mỗi ngày nhắc qua Telegram người mượn có thiết bị quá hạn / việc đã xong')),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
            options={
                'db_table': 'warehouse_settings',
            },
        ),
        migrations.CreateModel(
            name='EquipmentMovementEvent',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('kind', models.CharField(choices=[('checkout', 'Xuất kho'), ('transfer', 'Chuyển'), ('extend', 'Gia hạn'), ('lock', 'Cố định tại công trình'), ('unlock', 'Bỏ cố định'), ('checkin', 'Nhận trả'), ('work_done', 'Việc đã xong')], db_index=True, max_length=20)),
                ('note', models.TextField(blank=True, default='')),
                ('data', models.JSONField(blank=True, default=dict)),
                ('created_at', models.DateTimeField(auto_now_add=True, db_index=True)),
                ('actor', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='equipment_movement_events', to=settings.AUTH_USER_MODEL)),
                ('movement', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='events', to='app.equipmentmovement')),
            ],
            options={
                'db_table': 'equipment_movement_events',
                'ordering': ['created_at', 'id'],
            },
        ),
    ]
