from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0110_reseed_role_permissions_current_modules'),
    ]

    operations = [
        migrations.CreateModel(
            name='UserProjectPin',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('pinned_at', models.DateTimeField(auto_now_add=True, db_index=True)),
                ('project', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='user_pins',
                    to='app.project',
                )),
                ('user', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='project_pins',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'db_table': 'user_project_pins',
                'ordering': ['-pinned_at'],
            },
        ),
        migrations.AddIndex(
            model_name='userprojectpin',
            index=models.Index(fields=['user', '-pinned_at'], name='user_proj_pin_user_at_idx'),
        ),
        migrations.AddConstraint(
            model_name='userprojectpin',
            constraint=models.UniqueConstraint(fields=('user', 'project'), name='uniq_user_project_pin'),
        ),
    ]
