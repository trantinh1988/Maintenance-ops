from django.db import migrations, models


def preserve_existing_weights(apps, schema_editor):
    """Keep current phase/item weights as manual overrides so rollup won't wipe them."""
    ProjectPhase = apps.get_model('app', 'ProjectPhase')
    ProjectItem = apps.get_model('app', 'ProjectItem')
    ProjectPhase.objects.filter(weight__gt=0).update(weight_override=True)
    ProjectItem.objects.filter(weight__gt=0).update(weight_override=True)


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0140_repair_leader_daily_staffing'),
    ]

    operations = [
        migrations.AddField(
            model_name='projectphase',
            name='weight_override',
            field=models.BooleanField(
                default=False,
                help_text='PM đã sửa trọng số thủ công — các giai đoạn còn lại tự chia phần còn lại',
            ),
        ),
        migrations.AddField(
            model_name='projectitem',
            name='weight_override',
            field=models.BooleanField(
                default=False,
                help_text='PM đã sửa trọng số thủ công — các hạng mục còn lại tự chia phần còn lại',
            ),
        ),
        migrations.RunPython(preserve_existing_weights, noop_reverse),
    ]
