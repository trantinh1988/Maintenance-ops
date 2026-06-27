"""Diagnose and repair project task document file paths."""
from django.core.management.base import BaseCommand

from app.models import ProjectTaskDocument
from app.project_document_utils import resolve_project_document_path


class Command(BaseCommand):
    help = 'List project task documents and verify files exist on disk'

    def add_arguments(self, parser):
        parser.add_argument(
            '--repair',
            action='store_true',
            help='Update file field when a matching file is found by document name',
        )

    def handle(self, *args, **options):
        repair = options['repair']
        docs = ProjectTaskDocument.objects.select_related('task').order_by('-created_at')
        total = docs.count()
        ok = 0
        missing = 0
        repaired = 0

        self.stdout.write(f'Checking {total} project task document(s)...\n')

        for doc in docs:
            path = resolve_project_document_path(doc)
            file_name = getattr(doc.file, 'name', None) if doc.file else None
            status = 'OK' if path else 'MISSING'

            if path:
                ok += 1
            else:
                missing += 1
                if repair and doc.name:
                    from app.project_document_utils import _find_file_by_basename
                    import os
                    from django.conf import settings

                    found = _find_file_by_basename(doc.name)
                    if found:
                        rel = os.path.relpath(found, str(settings.MEDIA_ROOT)).replace('\\', '/')
                        doc.file.name = rel
                        doc.url = ''
                        doc.save(update_fields=['file', 'url'])
                        repaired += 1
                        status = f'REPAIRED -> {rel}'
                        ok += 1
                        missing -= 1

            self.stdout.write(
                f'[{status}] id={doc.id} type={doc.doc_type} name={doc.name!r} '
                f'file={file_name!r} url={doc.url!r} path={path!r}'
            )

        self.stdout.write(
            self.style.SUCCESS(
                f'\nDone: {ok} ok, {missing} missing, {repaired} repaired (of {total} total)'
            )
        )
