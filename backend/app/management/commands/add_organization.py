"""
Django management command to add "Công Ty Gia Bảo" organization
"""
from django.core.management.base import BaseCommand
from app.models import Organization


class Command(BaseCommand):
    help = 'Add "Công Ty Gia Bảo" organization if it does not exist'

    def handle(self, *args, **options):
        self.stdout.write('Checking for "Công Ty Gia Bảo" organization...')
        
        # Check if organization already exists
        org, created = Organization.objects.get_or_create(
            name="Công Ty Gia Bảo",
            defaults={
                'code': 'GIABAO',
                'description': 'Công Ty Gia Bảo',
                'status': 'active'
            }
        )
        
        if created:
            self.stdout.write(self.style.SUCCESS(f'Successfully created organization: {org.name}'))
        else:
            # Update existing organization to ensure it's active
            if org.status != 'active':
                org.status = 'active'
                org.save()
                self.stdout.write(self.style.SUCCESS(f'Updated organization status to active: {org.name}'))
            else:
                self.stdout.write(self.style.WARNING(f'Organization already exists: {org.name}'))
