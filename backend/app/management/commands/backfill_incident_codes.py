from django.core.management.base import BaseCommand

from app.services.incident_code import backfill_incident_codes


class Command(BaseCommand):
    help = (
        'Đánh lại mã sự cố (title) theo quy tắc [Viết tắt]-[YY]-[STT], '
        'và đồng bộ mô tả Công việc sự cố (PersonnelTask) liên quan.'
    )

    def add_arguments(self, parser):
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Chỉ xem thay đổi, không ghi DB',
        )

    def handle(self, *args, **options):
        dry_run = options.get('dry_run', False)
        result = backfill_incident_codes(dry_run=dry_run)

        mode = 'DRY-RUN' if result['dry_run'] else 'APPLIED'
        self.stdout.write(
            self.style.SUCCESS(
                f'[{mode}] Incidents: {result["total_incidents"]} total, '
                f'{result["updated_incidents"]} updated; '
                f'PersonnelTasks: {result["updated_tasks"]} updated'
            )
        )
        for sample in result.get('samples') or []:
            self.stdout.write(
                f'  #{sample["id"]}: {sample["old"]!r} -> {sample["new"]!r}'
            )
        if result['updated_incidents'] > len(result.get('samples') or []):
            remaining = result['updated_incidents'] - len(result.get('samples') or [])
            self.stdout.write(f'  ... và {remaining} bản ghi khác')
