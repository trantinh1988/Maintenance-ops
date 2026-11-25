"""
Django management command to initialize database and seed data
"""
from django.core.management.base import BaseCommand
from django.contrib.auth import get_user_model
from django.utils import timezone
from datetime import date, timedelta
from dateutil.relativedelta import relativedelta

from app.models import (
    Organization, Building, SystemType, Equipment,
    MaintenanceSchedule, MaintenanceLog, Project
)
from app.constants import UserRole, Status, MaintenanceCycle
from app.config import AppConfig

User = get_user_model()


class Command(BaseCommand):
    help = 'Initialize database with seed data'

    def handle(self, *args, **options):
        self.stdout.write('Initializing database...')

        # Check if data already exists
        if Organization.objects.exists():
            self.stdout.write(self.style.WARNING('Database already seeded. Skipping...'))
            return

        # 1. Create Organizations
        self.stdout.write('Creating organizations...')
        org1 = Organization.objects.create(
            name="Công Ty Gia Bảo",
            code="COOPMART",
            description="Công Ty Gia Bảo",
            status=Status.ACTIVE
        )

        # 2. Create System Types
        self.stdout.write('Creating system types...')
        system_types_data = [
            {"code": "camera", "name": "Camera", "description": "Hệ thống camera giám sát"},
            {"code": "alarm", "name": "Báo động", "description": "Hệ thống báo động"},
            {"code": "fire_alarm", "name": "Báo cháy", "description": "Hệ thống báo cháy"},
            {"code": "audio", "name": "Âm thanh", "description": "Hệ thống âm thanh"},
            {"code": "gate", "name": "Cổng an ninh", "description": "Hệ thống cổng an ninh"},
            {"code": "pccc", "name": "PCCC", "description": "Hệ thống phòng cháy chữa cháy"},
            {"code": "access_control", "name": "Access Control", "description": "Hệ thống kiểm soát ra vào"},
            {"code": "car_parking", "name": "Car Parking", "description": "Hệ thống bãi đỗ xe"},
        ]
        system_type_objects = {}
        for st_data in system_types_data:
            st = SystemType.objects.create(**st_data)
            system_type_objects[st.code] = st

        # 3. Create Buildings with hierarchical structure
        self.stdout.write('Creating buildings...')
        # 3.1. Create "Siêu thị Coopmart" (category)
        coopmart_parent = Building.objects.create(
            organization=org1,
            parent=None,
            name="Siêu thị Coopmart",
            code="COOPMART_ROOT",
            building_type="category",
            status="active"
        )

        # 3.2. Create zones
        zones_data = [
            {"name": "Khu Hồ Chí Minh", "region": "HCM"},
            {"name": "Khu Vực Miền Tây", "region": "Miền Tây"},
            {"name": "Khu Vực Đông Nam Bộ", "region": "Đông Nam Bộ"},
            {"name": "Khu Vực Miền Trung", "region": "Miền Trung"},
            {"name": "Khu Vực Miền Bắc", "region": "Miền Bắc"},
        ]
        zone_buildings = []
        for zd in zones_data:
            zone = Building.objects.create(
                organization=org1,
                parent=coopmart_parent,
                name=zd["name"],
                code=f"ZONE_{zd['region'].replace(' ', '_').upper()}",
                address=f"Khu vực {zd['name']}",
                region=zd["region"],
                building_type="zone",
                status="active"
            )
            zone_buildings.append(zone)

        # 3.3. Create actual buildings
        buildings = []
        sample_buildings_data = [
            {"name": "Coopmart Cống Quỳnh", "code": "COOP001", "zone_idx": 0, "address": "123 Cống Quỳnh, Q1, HCM"},
            {"name": "Coopmart Rạch Miễu", "code": "COOP002", "zone_idx": 0, "address": "21 Hoa Sứ, Phú Nhuận, HCM"},
            {"name": "Coopmart Cần Thơ", "code": "COOP003", "zone_idx": 1, "address": "456 Đại lộ Hòa Bình, Cần Thơ"},
            {"name": "Coopmart Vũng Tàu", "code": "COOP004", "zone_idx": 2, "address": "789 Lê Hồng Phong, Vũng Tàu"},
            {"name": "Coopmart Đà Nẵng", "code": "COOP005", "zone_idx": 3, "address": "101 Hùng Vương, Đà Nẵng"},
            {"name": "Coopmart Hà Nội", "code": "COOP006", "zone_idx": 4, "address": "202 Nguyễn Trãi, Hà Nội"},
        ]
        for sbd in sample_buildings_data:
            building = Building.objects.create(
                organization=org1,
                parent=zone_buildings[sbd["zone_idx"]],
                name=sbd["name"],
                code=sbd["code"],
                address=sbd["address"],
                region=zone_buildings[sbd["zone_idx"]].region,
                building_type="building",
                status="active"
            )
            buildings.append(building)

        # 3.4. Create "Công Trình khác"
        other_parent = Building.objects.create(
            organization=org1,
            parent=None,
            name="Công Trình khác",
            code="OTHER_ROOT",
            building_type="category",
            status="active"
        )

        other_building = Building.objects.create(
            organization=org1,
            parent=other_parent,
            name="Văn phòng chính",
            code="OFFICE001",
            address="100 Đường ABC, Q.XYZ",
            region="HCM",
            building_type="building",
            status="active"
        )
        buildings.append(other_building)

        # 4. Create Users
        self.stdout.write('Creating users...')
        admin = User.objects.create_user(
            username="admin",
            email="admin@example.com",
            password=AppConfig.DEFAULT_ADMIN_PASSWORD,
            full_name="Administrator",
            role=UserRole.ADMIN,
            status=Status.ACTIVE
        )
        manager = User.objects.create_user(
            username="manager",
            email="manager@example.com",
            password=AppConfig.DEFAULT_MANAGER_PASSWORD,
            full_name="Quản lý",
            role=UserRole.MANAGER,
            department="Quản lý",
            status=Status.ACTIVE
        )
        tech1 = User.objects.create_user(
            username="tech1",
            email="tech1@example.com",
            password=AppConfig.DEFAULT_TECHNICIAN_PASSWORD,
            full_name="Nhân viên kỹ thuật 1",
            role=UserRole.TECHNICIAN,
            department="Kỹ thuật",
            status=Status.ACTIVE
        )
        tech2 = User.objects.create_user(
            username="tech2",
            email="tech2@example.com",
            password=AppConfig.DEFAULT_TECHNICIAN_PASSWORD,
            full_name="Nhân viên kỹ thuật 2",
            role=UserRole.TECHNICIAN,
            department="Kỹ thuật",
            status=Status.ACTIVE
        )

        # 5. Create Equipment
        self.stdout.write('Creating equipment...')
        equipment_counter = 1
        for building in buildings:
            for system_code, system_type in system_type_objects.items():
                num_equipment = 5 if system_code != "camera" else 10
                for i in range(num_equipment):
                    status = "active"
                    if i == 0 and building.code == "COOP001" and system_code == "camera":
                        status = "error"
                    elif i == 1 and building.code == "COOP003" and system_code == "fire_alarm":
                        status = "inactive"

                    Equipment.objects.create(
                        building=building,
                        system_type=system_type,
                        name=f"{system_type.name} {i+1}",
                        model=f"{system_code.upper()}-MODEL-{equipment_counter:03d}",
                        serial_number=f"SN-{building.code}-{system_code.upper()}-{equipment_counter:03d}",
                        quantity=1,
                        status=status
                    )
                    equipment_counter += 1

        # 6. Create Maintenance Schedules and Logs
        self.stdout.write('Creating maintenance schedules...')
        today = date.today()
        for building in buildings:
            for system_code, system_type in system_type_objects.items():
                cycle = 3 if system_code in ["camera", "alarm"] else 6

                last_maint_date = today - relativedelta(months=cycle) + timedelta(days=10)
                next_maint_date = today + timedelta(days=20)

                if building.code == "COOP001" and system_code == "camera":
                    next_maint_date = today - timedelta(days=5)  # Overdue
                elif building.code == "COOP002" and system_code == "fire_alarm":
                    next_maint_date = today + timedelta(days=5)  # Warning

                schedule = MaintenanceSchedule.objects.create(
                    building=building,
                    system_type=system_type,
                    cycle_months=cycle,
                    last_maintenance_date=last_maint_date,
                    next_maintenance_date=next_maint_date,
                    warning_days=15,
                    status="active"
                )

                # Create a sample log
                log_status = "done"
                if building.code == "COOP001" and system_code == "camera":
                    log_status = "pending"

                MaintenanceLog.objects.create(
                    schedule=schedule,
                    user=tech1 if building.id % 2 == 0 else tech2,
                    start_date=last_maint_date,
                    completion_date=last_maint_date + timedelta(days=1) if log_status == "done" else None,
                    status=log_status,
                    work_description=f"Kiểm tra định kỳ hệ thống {system_type.name} tại {building.name}",
                    notes="Mọi thứ hoạt động tốt." if log_status == "done" else "Đang chờ xử lý."
                )

        # 7. Create Sample Project
        self.stdout.write('Creating sample project...')
        Project.objects.create(
            organization=org1,
            building=buildings[0],
            name="Nâng cấp hệ thống camera",
            description="Dự án nâng cấp hệ thống camera cho siêu thị",
            status="in_progress",
            start_date=today - timedelta(days=30),
            planned_end_date=today + timedelta(days=60),
        )

        self.stdout.write(self.style.SUCCESS('Database initialization completed!'))
