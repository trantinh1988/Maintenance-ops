# Separate return slip codes (PT) from borrow slip codes (PM)

from collections import defaultdict

from django.db import migrations, models


def backfill_return_slip_codes(apps, schema_editor):
    EquipmentMovement = apps.get_model('app', 'EquipmentMovement')
    groups = defaultdict(list)
    qs = (
        EquipmentMovement.objects
        .filter(status='closed')
        .order_by('id')
        .only('id', 'borrower_id', 'actual_return_at', 'checkout_at')
    )
    for m in qs.iterator():
        dt = m.actual_return_at or m.checkout_at
        day = dt.date().isoformat() if dt else ''
        key = (m.borrower_id or 0, day)
        groups[key].append(m)

    # Allocate PT codes per group, year from return date
    year_seq = defaultdict(int)
    for items in groups.values():
        first = items[0]
        dt = first.actual_return_at or first.checkout_at
        year = dt.year if dt else 2026
        year_seq[year] += 1
        slip = f'PT-{year}-{year_seq[year]:04d}'
        EquipmentMovement.objects.filter(id__in=[i.id for i in items]).update(return_slip_code=slip)


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0120_equipment_movement_slip_code'),
    ]

    operations = [
        migrations.AddField(
            model_name='equipmentmovement',
            name='return_slip_code',
            field=models.CharField(
                blank=True,
                db_index=True,
                default='',
                help_text='Số phiếu trả (PT): cùng người trả + ngày trả — tách biệt phiếu mượn',
                max_length=50,
            ),
        ),
        migrations.AddIndex(
            model_name='equipmentmovement',
            index=models.Index(fields=['return_slip_code', 'borrower'], name='eq_mov_ret_slip_brw_idx'),
        ),
        migrations.AlterField(
            model_name='equipmentmovement',
            name='slip_code',
            field=models.CharField(
                blank=True,
                db_index=True,
                default='',
                help_text='Số phiếu mượn (PM): cùng loại xuất + người mượn + ngày mượn',
                max_length=50,
            ),
        ),
        migrations.RunPython(backfill_return_slip_codes, noop_reverse),
    ]
