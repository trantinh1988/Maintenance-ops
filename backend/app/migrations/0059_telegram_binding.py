# Generated manually for Telegram binding fields on User

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0058_task_scheduler_config'),
    ]

    operations = [
        migrations.AddField(
            model_name='user',
            name='telegram_chat_id',
            field=models.BigIntegerField(blank=True, db_index=True, null=True),
        ),
        migrations.AddField(
            model_name='user',
            name='telegram_token',
            field=models.CharField(blank=True, db_index=True, max_length=128, null=True),
        ),
        migrations.AddField(
            model_name='user',
            name='telegram_token_created_at',
            field=models.DateTimeField(blank=True, db_index=True, null=True),
        ),
    ]

