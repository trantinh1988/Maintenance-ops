"""
Repair/verify Building <-> SystemType links safely.

Usage:
  python manage.py repair_building_system_links
  python manage.py repair_building_system_links --apply
  python manage.py repair_building_system_links --apply --building-id 123

Default mode is dry-run (no DB write).
"""
from django.core.management.base import BaseCommand
from django.db import transaction
from django.db.models import Q

from app.models import Building, BuildingSystemType, MaintenanceSchedule, SystemType


class Command(BaseCommand):
    help = (
        "Verify and (optionally) repair missing building_system_types from "
        "maintenance_schedules. Dry-run by default."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--apply",
            action="store_true",
            help="Apply changes. Without this flag, command runs in dry-run mode.",
        )
        parser.add_argument(
            "--building-id",
            type=int,
            help="Only verify/repair a specific building ID.",
        )

    def handle(self, *args, **options):
        apply_changes = bool(options.get("apply"))
        target_building_id = options.get("building_id")

        self.stdout.write(self.style.NOTICE("=== Building/SystemType Link Check ==="))
        self.stdout.write(f"Mode: {'APPLY' if apply_changes else 'DRY-RUN'}")
        if target_building_id:
            self.stdout.write(f"Scope: building_id={target_building_id}")
        else:
            self.stdout.write("Scope: all buildings")

        self._print_overview(target_building_id)

        missing_pairs = self._collect_missing_pairs(target_building_id)
        if not missing_pairs:
            self.stdout.write(self.style.SUCCESS("No missing links detected."))
            return

        self.stdout.write(
            self.style.WARNING(
                f"Detected {len(missing_pairs)} missing building/system links from maintenance_schedules."
            )
        )
        preview_limit = 20
        for idx, (building_id, system_type_id) in enumerate(missing_pairs[:preview_limit], start=1):
            self.stdout.write(f"  {idx:>2}. building_id={building_id}, system_type_id={system_type_id}")
        if len(missing_pairs) > preview_limit:
            self.stdout.write(f"  ... and {len(missing_pairs) - preview_limit} more")

        if not apply_changes:
            self.stdout.write("")
            self.stdout.write(
                self.style.WARNING(
                    "Dry-run only. Re-run with --apply to create/activate these links."
                )
            )
            return

        created, reactivated = self._apply_missing_pairs(missing_pairs)
        self.stdout.write(
            self.style.SUCCESS(
                f"Repair completed. created={created}, reactivated={reactivated}"
            )
        )
        self._print_overview(target_building_id)

    def _print_overview(self, target_building_id=None):
        buildings_qs = Building.objects.filter(building_type="building")
        if target_building_id:
            buildings_qs = buildings_qs.filter(id=target_building_id)

        building_count = buildings_qs.count()
        system_type_count = SystemType.objects.count()

        rel_qs = BuildingSystemType.objects.all()
        if target_building_id:
            rel_qs = rel_qs.filter(building_id=target_building_id)
        rel_count = rel_qs.count()
        active_rel_count = rel_qs.filter(is_active=True).count()

        schedule_qs = MaintenanceSchedule.objects.exclude(
            Q(building_id__isnull=True) | Q(system_type_id__isnull=True)
        )
        if target_building_id:
            schedule_qs = schedule_qs.filter(building_id=target_building_id)
        schedule_pairs = schedule_qs.values("building_id", "system_type_id").distinct().count()

        self.stdout.write(
            f"Counts: system_types={system_type_count}, buildings={building_count}, "
            f"links={rel_count}, active_links={active_rel_count}, "
            f"distinct_pairs_from_schedules={schedule_pairs}"
        )

    def _collect_missing_pairs(self, target_building_id=None):
        schedule_qs = MaintenanceSchedule.objects.exclude(
            Q(building_id__isnull=True) | Q(system_type_id__isnull=True)
        )
        if target_building_id:
            schedule_qs = schedule_qs.filter(building_id=target_building_id)

        schedule_pairs = set(
            (row["building_id"], row["system_type_id"])
            for row in schedule_qs.values("building_id", "system_type_id").distinct()
        )
        if not schedule_pairs:
            return []

        existing_pairs = set(
            (row["building_id"], row["system_type_id"])
            for row in BuildingSystemType.objects.filter(
                building_id__in={p[0] for p in schedule_pairs},
                system_type_id__in={p[1] for p in schedule_pairs},
            ).values("building_id", "system_type_id")
        )

        missing_pairs = sorted(schedule_pairs - existing_pairs)
        return missing_pairs

    @transaction.atomic
    def _apply_missing_pairs(self, missing_pairs):
        created = 0
        reactivated = 0

        for building_id, system_type_id in missing_pairs:
            obj, was_created = BuildingSystemType.objects.get_or_create(
                building_id=building_id,
                system_type_id=system_type_id,
                defaults={"is_active": True},
            )
            if was_created:
                created += 1
                continue

            if not obj.is_active:
                obj.is_active = True
                obj.save(update_fields=["is_active", "updated_at"])
                reactivated += 1

        return created, reactivated
