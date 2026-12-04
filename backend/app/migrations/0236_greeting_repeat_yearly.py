from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0235_greeting_cards'),
    ]

    operations = [
        migrations.AddField(
            model_name='greetingcard',
            name='repeat_yearly',
            field=models.BooleanField(default=False, help_text='Gửi xong thì tự lập thiệp cùng ngày năm sau'),
        ),
    ]
