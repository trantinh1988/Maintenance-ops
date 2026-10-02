from django.db import migrations, models
import django.db.models.deletion

from app.resource_brand_catalog import BRANDS_BY_CODE, BRANDS_BY_NAME
from app.text_fold import fold_text


def _catalog_for(code, name):
    code_key = fold_text(code).replace(' ', '')
    name_key = fold_text(name)
    brands = BRANDS_BY_CODE.get(code_key) or BRANDS_BY_NAME.get(name_key) or []
    seen = set()
    unique = []
    for brand in brands:
        label = str(brand).strip()
        key = fold_text(label)
        if not label or key in seen:
            continue
        seen.add(key)
        unique.append(label)
    unique.sort(key=fold_text)
    return unique


def seed_resource_brands(apps, schema_editor):
    SystemType = apps.get_model('app', 'SystemType')
    ResourceBrand = apps.get_model('app', 'ResourceBrand')
    for system in SystemType.objects.all():
        for name in _catalog_for(system.code, system.name):
            ResourceBrand.objects.get_or_create(system_type_id=system.id, name=name)


def unseed_resource_brands(apps, schema_editor):
    ResourceBrand = apps.get_model('app', 'ResourceBrand')
    ResourceBrand.objects.all().delete()


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0155_resource_files'),
    ]

    operations = [
        migrations.CreateModel(
            name='ResourceBrand',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(max_length=120)),
                ('system_type', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='resource_brands',
                    to='app.systemtype',
                )),
            ],
            options={
                'db_table': 'resource_brands',
                'ordering': ['name'],
            },
        ),
        migrations.AddConstraint(
            model_name='resourcebrand',
            constraint=models.UniqueConstraint(
                fields=('system_type', 'name'),
                name='res_brand_system_name_uniq',
            ),
        ),
        migrations.AddField(
            model_name='resourcefile',
            name='brand',
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name='files',
                to='app.resourcebrand',
            ),
        ),
        migrations.AddField(
            model_name='resourcefile',
            name='search_text',
            field=models.TextField(blank=True, default=''),
        ),
        migrations.AlterField(
            model_name='resourcefile',
            name='building',
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name='resource_files',
                to='app.building',
            ),
        ),
        migrations.AlterField(
            model_name='resourcefile',
            name='category',
            field=models.CharField(
                choices=[
                    ('operation', 'Hướng dẫn vận hành'),
                    ('technical', 'Tài liệu kỹ thuật'),
                    ('system_info', 'Tài liệu hệ thống'),
                ],
                db_index=True,
                max_length=20,
            ),
        ),
        migrations.RemoveIndex(
            model_name='resourcefile',
            name='res_file_cat_bldg_idx',
        ),
        migrations.AddIndex(
            model_name='resourcefile',
            index=models.Index(fields=['category', 'system_type'], name='res_file_cat_system_idx'),
        ),
        migrations.AddIndex(
            model_name='resourcefile',
            index=models.Index(fields=['category', 'brand'], name='res_file_cat_brand_idx'),
        ),
        migrations.RunPython(seed_resource_brands, unseed_resource_brands),
    ]
