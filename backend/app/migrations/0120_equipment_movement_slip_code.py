# Generated manually for shared borrow-slip grouping

from collections import defaultdict

from django.db import migrations, models


def backfill_slip_codes(apps, schema_editor):
    EquipmentMovement = apps.get_model('app', 'EquipmentMovement')
    groups = defaultdict(list)
    qs = (
        EquipmentMovement.objects
        .order_by('id')
        .only('id', 'code', 'destination_type', 'borrower_id', 'checkout_at')
    )
    for m in qs.iterator():
        day = m.checkout_at.date().isoformat() if m.checkout_at else ''
        key = (m.destination_type or '', m.borrower_id or 0, day)
        groups[key].append(m)

    for items in groups.values():
        slip = items[0].code
        EquipmentMovement.objects.filter(id__in=[i.id for i in items]).update(slip_code=slip)


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0119_equipment_movement_status_labels'),
    ]

    operations = [
        migrations.AddField(
            model_name='equipmentmovement',
            name='slip_code',
            field=models.CharField(
                blank=True,
                db_index=True,
                default='',
                help_text='Số phiếu chung: cùng loại xuất + người mượn + ngày mượn',
                max_length=50,
            ),
        ),
        migrations.AddIndex(
            model_name='equipmentmovement',
            index=models.Index(fields=['slip_code', 'borrower'], name='eq_mov_slip_borrower_idx'),
        ),
        migrations.RunPython(backfill_slip_codes, noop_reverse),
    ]
