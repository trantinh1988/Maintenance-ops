# Idempotent: create categories table + category FK if missing (safe for VPS / partial apply).

from django.db import migrations, models, connection
import django.db.models.deletion


def _table_exists(table):
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT 1 FROM information_schema.TABLES "
            "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = %s LIMIT 1",
            [table],
        )
        return cursor.fetchone() is not None


def _column_exists(table, column):
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT 1 FROM information_schema.COLUMNS "
            "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = %s AND COLUMN_NAME = %s LIMIT 1",
            [table, column],
        )
        return cursor.fetchone() is not None


def _index_exists(table, index_name):
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT 1 FROM information_schema.STATISTICS "
            "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = %s AND INDEX_NAME = %s LIMIT 1",
            [table, index_name],
        )
        return cursor.fetchone() is not None


def apply_category_schema(apps, schema_editor):
    if not _table_exists('equipment_asset_categories'):
        with connection.cursor() as cursor:
            cursor.execute(
                """
                CREATE TABLE equipment_asset_categories (
                    id BIGINT AUTO_INCREMENT NOT NULL PRIMARY KEY,
                    name VARCHAR(255) NOT NULL,
                    code VARCHAR(50) NULL,
                    description LONGTEXT NULL,
                    sort_order INT UNSIGNED NOT NULL DEFAULT 0,
                    status VARCHAR(20) NOT NULL DEFAULT 'active',
                    created_at DATETIME(6) NOT NULL,
                    updated_at DATETIME(6) NOT NULL,
                    UNIQUE KEY equipment_asset_categories_name_uniq (name),
                    UNIQUE KEY equipment_asset_categories_code_uniq (code)
                )
                """
            )
            cursor.execute(
                "CREATE INDEX equipment_asset_categories_code_idx "
                "ON equipment_asset_categories (code)"
            )
            cursor.execute(
                "CREATE INDEX equipment_asset_categories_sort_order_idx "
                "ON equipment_asset_categories (sort_order)"
            )
            cursor.execute(
                "CREATE INDEX equipment_asset_categories_status_idx "
                "ON equipment_asset_categories (status)"
            )

    if not _column_exists('equipment_assets', 'category_id'):
        with connection.cursor() as cursor:
            cursor.execute(
                "ALTER TABLE equipment_assets "
                "ADD COLUMN category_id BIGINT NULL, "
                "ADD CONSTRAINT equipment_assets_category_id_fk "
                "FOREIGN KEY (category_id) REFERENCES equipment_asset_categories(id) "
                "ON DELETE RESTRICT"
            )

    if not _index_exists('equipment_assets', 'eq_asset_cat_life_idx'):
        with connection.cursor() as cursor:
            cursor.execute(
                "CREATE INDEX eq_asset_cat_life_idx "
                "ON equipment_assets (category_id, lifecycle_status)"
            )


def reverse_noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0114_inject_materials_permissions'),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            database_operations=[
                migrations.RunPython(apply_category_schema, reverse_noop),
            ],
            state_operations=[
                migrations.CreateModel(
                    name='EquipmentAssetCategory',
                    fields=[
                        ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                        ('name', models.CharField(help_text='VD: Máy Khoan, Thang', max_length=255, unique=True)),
                        ('code', models.CharField(blank=True, db_index=True, max_length=50, null=True, unique=True)),
                        ('description', models.TextField(blank=True, null=True)),
                        ('sort_order', models.PositiveIntegerField(db_index=True, default=0)),
                        ('status', models.CharField(db_index=True, default='active', max_length=20)),
                        ('created_at', models.DateTimeField(auto_now_add=True)),
                        ('updated_at', models.DateTimeField(auto_now=True)),
                    ],
                    options={
                        'db_table': 'equipment_asset_categories',
                        'ordering': ['sort_order', 'name'],
                    },
                ),
                migrations.AddField(
                    model_name='equipmentasset',
                    name='category',
                    field=models.ForeignKey(
                        blank=True,
                        help_text='Loại cha: Máy Khoan, Thang…',
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name='assets',
                        to='app.equipmentassetcategory',
                    ),
                ),
                migrations.AlterField(
                    model_name='equipmentasset',
                    name='name',
                    field=models.CharField(help_text='Tên đơn vị: Máy khoan 1, Thang 2…', max_length=255),
                ),
                migrations.AlterModelOptions(
                    name='equipmentasset',
                    options={'ordering': ['category__sort_order', 'category__name', 'name', '-id']},
                ),
                migrations.AddIndex(
                    model_name='equipmentasset',
                    index=models.Index(fields=['category', 'lifecycle_status'], name='eq_asset_cat_life_idx'),
                ),
            ],
        ),
    ]
