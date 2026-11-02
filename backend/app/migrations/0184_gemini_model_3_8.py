# Đồng bộ mặc định Gemini 3.8-flash (Google đã ngừng 2.0 / 2.5 trên nhiều key).

from django.db import migrations, models


RETIRED_PREFIXES = ('gemini-2.0-', 'gemini-2.5-')
NEW_DEFAULT = 'gemini-3.8-flash'


def forwards(apps, schema_editor):
    GeminiSettings = apps.get_model('app', 'GeminiSettings')
    for row in GeminiSettings.objects.all():
        name = (row.model or '').strip()
        if any(name.startswith(prefix) for prefix in RETIRED_PREFIXES) or not name:
            row.model = NEW_DEFAULT
            row.save(update_fields=['model'])


def backwards(apps, schema_editor):
    GeminiSettings = apps.get_model('app', 'GeminiSettings')
    GeminiSettings.objects.filter(model=NEW_DEFAULT).update(model='gemini-2.5-flash')


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0183_telegram_watchers'),
    ]

    operations = [
        migrations.AlterField(
            model_name='geminisettings',
            name='model',
            field=models.CharField(blank=True, default='gemini-3.8-flash', max_length=64),
        ),
        migrations.RunPython(forwards, backwards),
    ]
