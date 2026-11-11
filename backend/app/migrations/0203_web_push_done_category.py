"""Thông báo đẩy: thêm nhóm tin «Hoàn thành công việc» (`done`).

Thiết bị / cài đặt chung đang nhận «Phiếu mới / giao việc» được bật thêm `done` (trước đây tin hoàn thành
chỉ nằm trong «Cập nhật của người phụ trách»). Chỉ đổi dữ liệu JSON, không đổi cấu trúc bảng.
"""
from django.db import migrations

ORDER = ['mine', 'new', 'done', 'updates']


def _with_done(values):
    values = list(values or [])
    if 'new' not in values or 'done' in values:
        return None
    values.append('done')
    return [key for key in ORDER if key in values]


def forwards(apps, schema_editor):
    Sub = apps.get_model('app', 'WebPushSubscription')
    Settings = apps.get_model('app', 'WebPushSettings')
    for sub in Sub.objects.all():
        values = _with_done(sub.categories)
        if values is not None:
            Sub.objects.filter(pk=sub.pk).update(categories=values)
    for row in Settings.objects.all():
        values = _with_done(row.default_categories)
        if values is not None:
            Settings.objects.filter(pk=row.pk).update(default_categories=values)


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0202_constructionwork_created_by'),
    ]

    operations = [
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
