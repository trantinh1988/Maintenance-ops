from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0071_project_earned_value'),
    ]

    operations = [
        migrations.AlterField(
            model_name='projecttaskdocument',
            name='file',
            field=models.FileField(
                blank=True,
                max_length=500,
                null=True,
                upload_to='project_tasks/%Y/%m/',
            ),
        ),
    ]
