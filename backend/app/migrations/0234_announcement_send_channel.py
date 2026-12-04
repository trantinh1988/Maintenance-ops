from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0233_messaging_channels'),
    ]

    operations = [
        migrations.AddField(
            model_name='announcementsend',
            name='channel',
            field=models.CharField(blank=True, default='', max_length=10),
        ),
    ]
