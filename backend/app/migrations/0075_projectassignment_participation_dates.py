from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0074_remove_legacy_project_assignment_roles'),
    ]

    operations = [
        migrations.AddField(
            model_name='projectassignment',
            name='participation_from',
            field=models.DateField(blank=True, help_text='Ngày tham gia từ (team dự án)', null=True),
        ),
        migrations.AddField(
            model_name='projectassignment',
            name='participation_to',
            field=models.DateField(blank=True, help_text='Ngày tham gia đến (team dự án)', null=True),
        ),
    ]
