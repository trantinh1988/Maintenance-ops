# Generated manually for TaskModuleIdempotency

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0059_telegram_binding'),
    ]

    operations = [
        migrations.CreateModel(
            name='TaskModuleIdempotency',
            fields=[
                ('idempotency_key', models.CharField(db_index=True, max_length=128, primary_key=True, serialize=False, unique=True)),
                ('task_type', models.CharField(db_index=True, max_length=32)),
                ('source', models.CharField(db_index=True, default='maintenance_ops', max_length=64)),
                ('source_id', models.IntegerField(db_index=True)),
                ('created_at', models.DateTimeField(auto_now_add=True, db_index=True)),
            ],
            options={
                'db_table': 'task_module_idempotency',
            },
        ),
        migrations.AddIndex(
            model_name='taskmoduleidempotency',
            index=models.Index(fields=['source', 'source_id'], name='ix_task_module_idem_source_id'),
        ),
    ]

