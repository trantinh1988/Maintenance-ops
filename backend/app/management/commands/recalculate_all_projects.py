from django.core.management.base import BaseCommand

from app.models import Project
from app.services.project_rollup import recalculate_project


class Command(BaseCommand):
    help = 'Recalculate progress rollup for all projects (or one project).'

    def add_arguments(self, parser):
        parser.add_argument('--project-id', type=int, help='Recalculate a single project')
        parser.add_argument('--all', action='store_true', help='Recalculate all projects')

    def handle(self, *args, **options):
        project_id = options.get('project_id')
        run_all = options.get('all')

        if project_id:
            ids = [project_id]
        elif run_all:
            ids = list(Project.objects.values_list('id', flat=True))
        else:
            self.stderr.write('Specify --project-id=N or --all')
            return

        for pid in ids:
            try:
                result = recalculate_project(pid)
                self.stdout.write(
                    f'Project {pid}: actual={result.overall_progress}% '
                    f'planned={result.planned_progress}% spi={result.spi}'
                )
            except Exception as exc:
                self.stderr.write(f'Project {pid} failed: {exc}')
