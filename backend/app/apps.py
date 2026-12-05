from django.apps import AppConfig as DjangoAppConfig


class MaintenanceOpsAppConfig(DjangoAppConfig):
    """AppConfig cho ứng dụng chính 'app'."""

    default_auto_field = 'django.db.models.BigAutoField'
    name = 'app'

    def ready(self):
        import app.signals  # noqa: F401
        import app.signals_bell  # noqa: F401
        import app.signals_activity_log  # noqa: F401
        import app.signals_hr  # noqa: F401
        import app.signals_telegram_watch  # noqa: F401
        import app.signals_work_completion  # noqa: F401
        import app.signals_work_plan  # noqa: F401
        import app.signals_ot_travel  # noqa: F401
        import app.signals_telegram_cleanup  # noqa: F401
        import app.signals_customer_links  # noqa: F401
        import app.signals_repair_code  # noqa: F401
        import app.signals_project_log  # noqa: F401
