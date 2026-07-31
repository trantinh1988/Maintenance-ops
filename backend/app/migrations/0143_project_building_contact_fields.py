# Generated manually — contact + building_name snapshot for Dự án → bảo hành

from django.db import migrations, models


def backfill_building_name(apps, schema_editor):
    Project = apps.get_model('app', 'Project')
    Building = apps.get_model('app', 'Building')
    building_names = dict(
        Building.objects.filter(building_type='building').values_list('id', 'name')
    )
    to_update = []
    for project in Project.objects.filter(building_id__isnull=False).only('id', 'building_id', 'building_name'):
        if project.building_name:
            continue
        name = building_names.get(project.building_id)
        if name:
            project.building_name = name
            to_update.append(project)
    if to_update:
        Project.objects.bulk_update(to_update, ['building_name'], batch_size=500)


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0142_construction_warranty_contact_fields'),
    ]

    operations = [
        migrations.AddField(
            model_name='project',
            name='building_name',
            field=models.CharField(
                blank=True,
                help_text='Tên công trình (snapshot / nhập tay khi không có trong danh mục)',
                max_length=255,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name='project',
            name='address',
            field=models.CharField(
                blank=True,
                help_text='Địa chỉ công trình',
                max_length=500,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name='project',
            name='contact_person',
            field=models.CharField(
                blank=True,
                help_text='Người liên hệ',
                max_length=255,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name='project',
            name='contact_phone',
            field=models.CharField(
                blank=True,
                help_text='Số điện thoại liên hệ',
                max_length=50,
                null=True,
            ),
        ),
        migrations.RunPython(backfill_building_name, noop_reverse),
    ]
