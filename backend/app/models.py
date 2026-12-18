"""
Django Models - Chuyển đổi từ SQLAlchemy
Hệ thống quản lý bảo trì - sự cố - sửa chữa
"""
from django.db import models
from django.contrib.auth.models import AbstractBaseUser, BaseUserManager
from django.core.validators import MaxValueValidator, MinValueValidator
from django.utils import timezone


# =====================================================
# USER MANAGER
# =====================================================
class UserManager(BaseUserManager):
    def create_user(self, username, email, password=None, **extra_fields):
        if not username:
            raise ValueError('The Username field must be set')
        if not email:
            raise ValueError('The Email field must be set')
        email = self.normalize_email(email)
        user = self.model(username=username, email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, username, email, password=None, **extra_fields):
        extra_fields.setdefault('role', 'admin')
        extra_fields.setdefault('status', 'active')
        return self.create_user(username, email, password, **extra_fields)


# =====================================================
# ORGANIZATION – Chuỗi (Coopmart, Finelife...)
# =====================================================
class Organization(models.Model):
    name = models.CharField(max_length=255, unique=True, db_index=True)
    code = models.CharField(max_length=50, unique=True, db_index=True)
    description = models.TextField(blank=True, null=True)
    status = models.CharField(max_length=50, default='active', db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'organizations'
        indexes = [
            models.Index(fields=['status']),
        ]

    def __str__(self):
        return self.name


# =====================================================
# BUILDING – Công trình / Siêu thị
# =====================================================
class Building(models.Model):
    BUILDING_TYPE_CHOICES = [
        ('category', 'Danh mục'),
        ('zone', 'Khu vực'),
        ('building', 'Công trình'),
        # Công trình của khách hàng chỉ có Sửa chữa / Hạng mục nhỏ / Dự án / Sự cố, không có hợp đồng bảo trì —
        # không hiện trên cây Công trình bảo trì (2026-12-03, services/customer_sites.py)
        ('site', 'Công trình khách hàng'),
    ]
    
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='buildings')
    parent = models.ForeignKey('self', on_delete=models.CASCADE, null=True, blank=True, related_name='children')
    
    name = models.CharField(max_length=255, db_index=True)
    code = models.CharField(max_length=50, unique=True, db_index=True)
    address = models.TextField(blank=True, null=True)
    region = models.CharField(max_length=100, db_index=True, blank=True, null=True)
    responsible_user = models.CharField(max_length=255, blank=True, null=True, help_text='Nhân viên phụ trách công trình')
    building_type = models.CharField(max_length=50, default='building', db_index=True, choices=BUILDING_TYPE_CHOICES)
    status = models.CharField(max_length=50, default='active', db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'buildings'
        ordering = ['-id']
        indexes = [
            models.Index(fields=['organization_id']),
            models.Index(fields=['status']),
            models.Index(fields=['code']),
            models.Index(fields=['parent_id']),
            models.Index(fields=['building_type']),
            models.Index(fields=['parent_id', 'building_type'], name='buildings_parent_type_idx'),
        ]

    def __str__(self):
        return self.name


# =====================================================
# BUILDING SYSTEM TYPE – Mối quan hệ Building và SystemType
# =====================================================
class BuildingSystemType(models.Model):
    building = models.ForeignKey(Building, on_delete=models.CASCADE, related_name='building_system_types')
    system_type = models.ForeignKey('SystemType', on_delete=models.CASCADE, related_name='building_system_types')
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'building_system_types'
        unique_together = [['building', 'system_type']]
        indexes = [
            models.Index(fields=['building_id']),
            models.Index(fields=['system_type_id']),
            models.Index(fields=['is_active']),
        ]

    def __str__(self):
        return f"{self.building.name} - {self.system_type.name}"


# =====================================================
# SYSTEM TYPE – Loại hệ thống kỹ thuật (MASTER)
# =====================================================
class SystemType(models.Model):
    code = models.CharField(max_length=50, unique=True, db_index=True)
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'system_types'

    def __str__(self):
        return self.name


# =====================================================
# ROLE – Vai trò với phân quyền
# =====================================================
# =====================================================
# DEPARTMENT – Phòng ban
# =====================================================
class Department(models.Model):
    name = models.CharField(max_length=100, unique=True, db_index=True, help_text='Tên phòng ban')
    description = models.TextField(blank=True, null=True, help_text='Mô tả phòng ban')
    status = models.CharField(max_length=50, default='active', db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'departments'
        ordering = ['name']
        indexes = [
            models.Index(fields=['status']),
        ]

    def __str__(self):
        return self.name


class Role(models.Model):
    code = models.CharField(max_length=50, unique=True, db_index=True, help_text='Mã vai trò: admin, manager, technician')
    name = models.CharField(max_length=255, help_text='Tên vai trò')
    description = models.TextField(blank=True, null=True, help_text='Mô tả vai trò')
    permissions = models.JSONField(default=dict, blank=True, help_text='Phân quyền chi tiết theo hạng mục')
    status = models.CharField(max_length=50, default='active', db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'roles'
        indexes = [
            models.Index(fields=['code']),
            models.Index(fields=['status']),
        ]

    def __str__(self):
        return self.name


# =====================================================
# USER – Nhân sự (Custom User Model)
# =====================================================
class User(AbstractBaseUser):
    username = models.CharField(max_length=100, unique=True, db_index=True)
    email = models.EmailField(unique=True, db_index=True)
    full_name = models.CharField(max_length=255)
    phone = models.CharField(max_length=20, blank=True, null=True)
    telegram_chat_id = models.BigIntegerField(
        null=True, blank=True, db_index=True,
        help_text='Chat Telegram sau khi nhân viên bấm Start với bot',
    )
    telegram_username = models.CharField(max_length=64, blank=True, default='', help_text='Username Telegram')
    telegram_link_code = models.CharField(
        max_length=32, unique=True, null=True, blank=True,
        help_text='Mã /start để gắn nhân viên với bot',
    )
    department = models.CharField(max_length=100, blank=True, null=True)
    role = models.CharField(max_length=50, default='technician', db_index=True, help_text='Mã vai trò từ bảng roles')
    status = models.CharField(max_length=50, default='active', db_index=True)
    permissions = models.JSONField(default=dict, blank=True, help_text='Phân quyền chi tiết theo hạng mục')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    last_login = models.DateTimeField(null=True, blank=True)

    # --- HR: Nghỉ việc ---
    is_terminated = models.BooleanField(default=False, db_index=True, help_text='Đã nghỉ việc')
    termination_date = models.DateField(null=True, blank=True, help_text='Ngày nghỉ việc chính thức')
    termination_reason = models.TextField(null=True, blank=True, help_text='Lý do nghỉ việc')

    # --- HR: Hợp đồng lao động ---
    CONTRACT_TYPE_CHOICES = [
        ('FULL_TIME',   'Nhân viên chính thức'),
        ('PART_TIME',   'Bán thời gian'),
        ('PROBATION',   'Thử việc'),
        ('CONTRACTOR',  'Hợp đồng thời vụ'),
    ]
    employee_code       = models.CharField(max_length=20, unique=True, null=True, blank=True, db_index=True, help_text='Mã nhân viên (VD: NV001)')
    contract_type       = models.CharField(max_length=20, choices=CONTRACT_TYPE_CHOICES, null=True, blank=True, help_text='Loại hợp đồng lao động')
    contract_start_date = models.DateField(null=True, blank=True, help_text='Ngày bắt đầu hợp đồng')
    contract_end_date   = models.DateField(null=True, blank=True, help_text='Ngày hết hạn hợp đồng (cảnh báo trước 30 ngày)')
    probation_end_date  = models.DateField(null=True, blank=True, help_text='Ngày kết thúc thử việc')

    # --- HR: Thông tin cá nhân ---
    date_of_birth    = models.DateField(null=True, blank=True, help_text='Ngày sinh')
    id_card_number   = models.CharField(max_length=20, null=True, blank=True, help_text='Số CCCD/CMND')
    emergency_contact = models.JSONField(default=dict, blank=True, help_text='Liên hệ khẩn cấp {"name":"...", "phone":"...", "relation":"..."}')

    # Tài khoản đăng nhập (tab Quản trị) trỏ tới hồ sơ nhân viên của chính người đó.
    # Người phụ trách, Telegram, phạm vi việc đều tính theo hồ sơ này.
    staff_profile = models.OneToOneField(
        'self', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='login_account',
        help_text='Hồ sơ nhân viên (có mã NV) của tài khoản đăng nhập',
    )

    objects = UserManager()

    USERNAME_FIELD = 'username'
    REQUIRED_FIELDS = ['email', 'full_name']

    class Meta:
        db_table = 'users'
        indexes = [
            models.Index(fields=['role']),
            models.Index(fields=['status']),
        ]

    def __str__(self):
        return self.full_name

    @property
    def is_active(self):
        # Không có cột is_active: Django (đăng nhập, JWT) đọc thuộc tính này để chặn tài khoản.
        return self.status == 'active' and not self.is_terminated

    @property
    def is_staff(self):
        return self.role == 'admin'

    @property
    def is_superuser(self):
        return self.role == 'admin'

    def has_perm(self, perm, obj=None):
        return self.role == 'admin'

    def has_module_perms(self, app_label):
        return self.role == 'admin'


# =====================================================
# LOGIN HISTORY – Lịch sử đăng nhập
# =====================================================
LOGIN_HISTORY_MAX_ROWS = 15


class LoginHistory(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='login_history')
    login_time = models.DateTimeField(auto_now_add=True, db_index=True, help_text='Thời gian đăng nhập')
    logout_time = models.DateTimeField(null=True, blank=True, db_index=True, help_text='Thời gian đăng xuất')
    ip_address = models.GenericIPAddressField(null=True, blank=True, help_text='Địa chỉ IP')
    user_agent = models.TextField(blank=True, null=True, help_text='Thông tin trình duyệt')
    session_duration = models.DurationField(null=True, blank=True, help_text='Thời lượng phiên đăng nhập')
    
    class Meta:
        db_table = 'login_history'
        indexes = [
            models.Index(fields=['user_id']),
            models.Index(fields=['login_time']),
            models.Index(fields=['logout_time']),
        ]
        ordering = ['-login_time']

    def __str__(self):
        logout_str = self.logout_time.strftime('%Y-%m-%d %H:%M:%S') if self.logout_time else 'Chưa đăng xuất'
        return f"{self.user.full_name} - Login: {self.login_time.strftime('%Y-%m-%d %H:%M:%S')} - Logout: {logout_str}"

    def save(self, *args, **kwargs):
        # Tính toán session_duration nếu có logout_time
        if self.logout_time and self.login_time:
            self.session_duration = self.logout_time - self.login_time
        super().save(*args, **kwargs)

    @classmethod
    def prune_to_max_rows(cls, max_rows=LOGIN_HISTORY_MAX_ROWS):
        """Giữ tối đa max_rows bản ghi mới nhất — chỉ xóa phần vượt ngưỡng (O(excess), không quét cả bảng)."""
        excess = cls.objects.count() - max_rows
        if excess <= 0:
            return 0
        ids_to_delete = list(
            cls.objects.order_by('login_time', 'id')
            .values_list('id', flat=True)[:excess]
        )
        if ids_to_delete:
            cls.objects.filter(id__in=ids_to_delete).delete()
        return len(ids_to_delete)


# =====================================================
# EQUIPMENT – Thiết bị
# =====================================================
class Equipment(models.Model):
    building = models.ForeignKey(Building, on_delete=models.CASCADE, related_name='equipment')
    system_type = models.ForeignKey(SystemType, on_delete=models.CASCADE, related_name='equipment')
    
    name = models.CharField(max_length=255)
    model = models.CharField(max_length=255, blank=True, null=True)
    serial_number = models.CharField(max_length=255, db_index=True, blank=True, null=True)
    quantity = models.IntegerField(default=1)
    size = models.CharField(max_length=100, blank=True, null=True)
    diameter = models.CharField(max_length=50, blank=True, null=True)
    notes = models.TextField(blank=True, null=True)
    status = models.CharField(max_length=50, default='active', db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'equipment'
        indexes = [
            models.Index(fields=['building_id']),
            models.Index(fields=['system_type_id']),
            models.Index(fields=['serial_number']),
            models.Index(fields=['status']),
            models.Index(fields=['building_id', 'status'], name='equipment_building_status_idx'),
            models.Index(fields=['building_id', 'system_type_id'], name='equipment_bld_stype_idx'),
            models.Index(fields=['building_id', 'system_type_id', 'status'], name='equipment_bld_stype_status_idx'),
        ]

    def __str__(self):
        return f"{self.name} - {self.building.name}"


class EquipmentPhoto(models.Model):
    """Ảnh của thiết bị công trình (2026-12-11, tối đa 5 ảnh / thiết bị — services/equipment_photos.py)."""

    KIND_OVERVIEW = 'overview'
    KIND_LABEL = 'label'
    KIND_LOCATION = 'location'
    KIND_OTHER = 'other'
    KIND_CHOICES = [
        (KIND_OVERVIEW, 'Tổng thể'),
        (KIND_LABEL, 'Tem nhãn / serial'),
        (KIND_LOCATION, 'Vị trí lắp đặt'),
        (KIND_OTHER, 'Khác'),
    ]

    equipment = models.ForeignKey(Equipment, on_delete=models.CASCADE, related_name='photos')
    kind = models.CharField(max_length=20, choices=KIND_CHOICES, default=KIND_OVERVIEW)
    file = models.ImageField(upload_to='equipment_photos/%Y/%m/', max_length=500)
    thumb = models.ImageField(upload_to='equipment_photos/thumbs/%Y/%m/', max_length=500, blank=True)
    width = models.PositiveIntegerField(default=0)
    height = models.PositiveIntegerField(default=0)
    file_size = models.PositiveIntegerField(default=0)
    checksum = models.CharField(max_length=64, blank=True, default='')
    uploaded_by = models.ForeignKey(
        'User', on_delete=models.SET_NULL, null=True, blank=True, related_name='equipment_photos',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'equipment_photos'
        ordering = ['id']

    def __str__(self):
        return f'Ảnh #{self.pk} của thiết bị #{self.equipment_id}'


# =====================================================
# EQUIPMENT ASSET CATEGORY – Nhóm loại vật tư (Máy khoan, Thang…)
# =====================================================
class EquipmentAssetCategory(models.Model):
    """Loại vật tư cấp cha — chứa các đơn vị cụ thể (Máy khoan 1, Máy khoan 2…)."""

    name = models.CharField(max_length=255, unique=True, help_text='VD: Máy Khoan, Thang')
    code = models.CharField(max_length=50, unique=True, blank=True, null=True, db_index=True)
    description = models.TextField(blank=True, null=True)
    sort_order = models.PositiveIntegerField(default=0, db_index=True)
    status = models.CharField(max_length=20, default='active', db_index=True)
    stays_on_site = models.BooleanField(
        default=False,
        help_text='Để tại công trình (thang, giàn giáo, máy lớn): phiếu xuất tự cố định tại công trình',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'equipment_asset_categories'
        ordering = ['sort_order', 'name']

    def __str__(self):
        return self.name


# =====================================================
# EQUIPMENT ASSET – Vật tư / thiết bị kho (1 serial = 1 bản ghi)
# =====================================================
class EquipmentAsset(models.Model):
    """Đơn vị vật tư theo dõi vòng đời kho (xuất/nhập/phân bổ)."""

    LIFECYCLE_IN_STOCK = 'in_stock'
    LIFECYCLE_ALLOCATED_PROJECT = 'allocated_project'
    LIFECYCLE_ALLOCATED_MAINTENANCE = 'allocated_maintenance'
    LIFECYCLE_ALLOCATED_INCIDENT = 'allocated_incident'
    LIFECYCLE_ALLOCATED_CONSTRUCTION = 'allocated_construction'
    LIFECYCLE_ALLOCATED_PERSONAL = 'allocated_personal'
    LIFECYCLE_ALLOCATED_REPAIR = 'allocated_repair'
    LIFECYCLE_UNDER_REPAIR = 'under_repair'
    LIFECYCLE_PENDING_REPLACEMENT = 'pending_replacement'
    LIFECYCLE_STATUS_CHOICES = [
        (LIFECYCLE_IN_STOCK, 'Trong kho'),
        (LIFECYCLE_ALLOCATED_PROJECT, 'Đang cấp dự án'),
        (LIFECYCLE_ALLOCATED_MAINTENANCE, 'Đang cấp bảo trì'),
        (LIFECYCLE_ALLOCATED_INCIDENT, 'Đang cấp sự cố'),
        (LIFECYCLE_ALLOCATED_CONSTRUCTION, 'Đang cấp thi công'),
        (LIFECYCLE_ALLOCATED_PERSONAL, 'Đang cấp cá nhân'),
        (LIFECYCLE_ALLOCATED_REPAIR, 'Đang cấp sửa chữa'),
        (LIFECYCLE_UNDER_REPAIR, 'Đang sửa chữa'),
        (LIFECYCLE_PENDING_REPLACEMENT, 'Chờ thay thế'),
    ]

    CONDITION_CHOICES = [
        ('good', 'Tốt'),
        ('fair', 'Khá'),
        ('damaged', 'Hư hỏng'),
        ('unknown', 'Không xác định'),
    ]

    RECORD_STATUS_CHOICES = [
        ('active', 'Đang dùng'),
        ('disposed', 'Đã thanh lý'),
        ('lost', 'Thất lạc'),
    ]

    category = models.ForeignKey(
        EquipmentAssetCategory,
        on_delete=models.PROTECT,
        related_name='assets',
        null=True,
        blank=True,
        help_text='Loại cha: Máy Khoan, Thang…',
    )
    asset_code = models.CharField(max_length=50, unique=True, db_index=True, help_text='Mã kho nội bộ')
    name = models.CharField(max_length=255, help_text='Tên đơn vị: Máy khoan 1, Thang 2…')
    model = models.CharField(max_length=255, blank=True, null=True)
    serial_number = models.CharField(max_length=255, blank=True, null=True, db_index=True)
    system_type = models.ForeignKey(
        SystemType, on_delete=models.SET_NULL, null=True, blank=True, related_name='warehouse_assets'
    )
    manufacturer = models.CharField(max_length=255, blank=True, null=True)
    purchase_date = models.DateField(null=True, blank=True)
    purchase_cost = models.DecimalField(max_digits=15, decimal_places=2, null=True, blank=True)
    warranty_expiry = models.DateField(null=True, blank=True)
    notes = models.TextField(blank=True, null=True)

    lifecycle_status = models.CharField(
        max_length=40, choices=LIFECYCLE_STATUS_CHOICES, default=LIFECYCLE_IN_STOCK, db_index=True
    )
    condition_on_hand = models.CharField(
        max_length=20, choices=CONDITION_CHOICES, default='good', db_index=True
    )
    status = models.CharField(
        max_length=20, choices=RECORD_STATUS_CHOICES, default='active', db_index=True
    )

    current_project = models.ForeignKey(
        'Project', on_delete=models.SET_NULL, null=True, blank=True, related_name='warehouse_assets'
    )
    current_building = models.ForeignKey(
        Building, on_delete=models.SET_NULL, null=True, blank=True, related_name='warehouse_assets'
    )
    current_holder = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='held_warehouse_assets'
    )
    current_movement = models.ForeignKey(
        'EquipmentMovement',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='+',
        help_text='Phiếu mượn đang mở',
    )
    site_equipment = models.ForeignKey(
        Equipment,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='warehouse_assets',
        help_text='Liên kết danh mục thiết bị công trình (nếu có)',
    )

    created_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='warehouse_assets_created'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'equipment_assets'
        ordering = ['category__sort_order', 'category__name', 'name', '-id']
        indexes = [
            models.Index(fields=['lifecycle_status']),
            models.Index(fields=['status']),
            models.Index(fields=['serial_number']),
            models.Index(fields=['current_project']),
            models.Index(fields=['current_building']),
            models.Index(fields=['current_holder']),
            models.Index(fields=['lifecycle_status', 'status'], name='eq_asset_life_status_idx'),
            models.Index(fields=['category', 'lifecycle_status'], name='eq_asset_cat_life_idx'),
        ]

    def __str__(self):
        return f"{self.asset_code} – {self.name}"


# =====================================================
# MAINTENANCE SCHEDULE – Lịch bảo trì định kỳ
# =====================================================
class MaintenanceSchedule(models.Model):
    building = models.ForeignKey(Building, on_delete=models.CASCADE, related_name='maintenance_schedules')
    system_type = models.ForeignKey(SystemType, on_delete=models.CASCADE, related_name='maintenance_schedules')
    
    cycle_months = models.IntegerField()  # 3 / 4 / 6 tháng
    last_maintenance_date = models.DateField(db_index=True, null=True, blank=True)
    next_maintenance_date = models.DateField(db_index=True)
    operating_year = models.IntegerField(
        null=True,
        blank=True,
        db_index=True,
        help_text='Năm vận hành: dùng để lọc danh sách công trình bảo trì theo năm'
    )
    warning_days = models.IntegerField(default=15)
    status = models.CharField(max_length=50, default='active', db_index=True)
    notes = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'maintenance_schedules'
        ordering = ['-id']
        indexes = [
            models.Index(fields=['building_id']),
            models.Index(fields=['next_maintenance_date']),
            models.Index(fields=['status']),
            models.Index(fields=['system_type_id']),
            models.Index(fields=['operating_year']),
            models.Index(fields=['building_id', 'system_type_id'], name='schedule_bld_stype_idx'),
            models.Index(fields=['operating_year', 'status'], name='schedule_year_status_idx'),
            models.Index(fields=['building_id', 'operating_year'], name='schedule_bld_year_idx'),
        ]

    def __str__(self):
        return f"{self.building.name} - {self.system_type.name}"


# =====================================================
# MAINTENANCE PLAN – Kế hoạch bảo trì theo hợp đồng
# =====================================================
class MaintenancePlan(models.Model):
    schedule = models.OneToOneField(
        MaintenanceSchedule, 
        on_delete=models.CASCADE, 
        related_name='plan',
        help_text='Liên kết với lịch bảo trì (hợp đồng)'
    )
    
    start_date = models.DateField(db_index=True, help_text='Ngày bắt đầu hợp đồng')
    end_date = models.DateField(db_index=True, help_text='Ngày hết hạn hợp đồng')
    status = models.CharField(max_length=50, default='active', db_index=True)
    notes = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'maintenance_plans'
        indexes = [
            models.Index(fields=['schedule_id']),
            models.Index(fields=['status']),
            models.Index(fields=['start_date', 'end_date']),
            models.Index(fields=['schedule_id', 'status'], name='plan_schedule_status_idx'),
        ]

    def __str__(self):
        return f"Plan for {self.schedule}"


# =====================================================
# MAINTENANCE PLAN ITEM – Đợt bảo trì trong kế hoạch
# =====================================================
class MaintenancePlanItem(models.Model):
    STATUS_CHOICES = [
        ('planned', 'Planned'),
        ('in_progress', 'In Progress'),
        ('done', 'Done'),
    ]
    
    plan = models.ForeignKey(
        MaintenancePlan, 
        on_delete=models.CASCADE, 
        related_name='items',
        help_text='Kế hoạch bảo trì'
    )
    
    so_thu_tu_dot = models.IntegerField(db_index=True, help_text='Số thứ tự đợt (1, 2, 3...)')
    chu_ky_thang = models.IntegerField(help_text='Chu kỳ tháng (3, 4, 6)')
    ngay_du_kien = models.DateField(db_index=True, help_text='Ngày dự kiến (tự động tính)')
    ngay_thuc_hien = models.DateField(db_index=True, null=True, blank=True, help_text='Ngày thực hiện thực tế')
    trang_thai = models.CharField(max_length=50, default='planned', db_index=True, choices=STATUS_CHOICES)
    ghi_chu = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'maintenance_plan_items'
        indexes = [
            models.Index(fields=['plan_id']),
            models.Index(fields=['so_thu_tu_dot']),
            models.Index(fields=['trang_thai']),
            models.Index(fields=['ngay_du_kien']),
            models.Index(fields=['plan_id', 'trang_thai'], name='planitem_plan_status_idx'),
            models.Index(fields=['trang_thai', 'ngay_du_kien'], name='planitem_status_date_idx'),
        ]
        unique_together = [['plan', 'so_thu_tu_dot']]
        ordering = ['plan', 'so_thu_tu_dot']

    def __str__(self):
        return f"Đợt {self.so_thu_tu_dot} - {self.plan}"


# =====================================================
# MAINTENANCE HISTORY – Lịch sử bảo trì (snapshot khi hoàn thành)
# =====================================================
class MaintenanceHistory(models.Model):
    STATUS_CHOICES = [
        ('on_time', 'Đúng hạn'),
        ('late', 'Trễ'),
        ('early', 'Sớm'),
    ]
    
    plan_item = models.OneToOneField(
        MaintenancePlanItem,
        on_delete=models.CASCADE,
        related_name='history',
        help_text='Đợt bảo trì đã hoàn thành'
    )
    
    # Snapshot từ plan_item
    so_thu_tu_dot = models.IntegerField(db_index=True, help_text='Số thứ tự đợt')
    chu_ky_thang = models.IntegerField(help_text='Chu kỳ tháng')
    ngay_du_kien = models.DateField(db_index=True, help_text='Ngày dự kiến (snapshot)')
    ngay_thuc_hien = models.DateField(db_index=True, help_text='Ngày thực hiện thực tế')
    
    # Tính toán tự động
    thoi_gian_tre = models.IntegerField(default=0, help_text='Thời gian trễ (ngày), âm nếu sớm')
    trang_thai = models.CharField(max_length=50, db_index=True, choices=STATUS_CHOICES, help_text='Trạng thái: đúng hạn/trễ/sớm')
    
    # Thông tin người thực hiện (snapshot từ PersonnelTask)
    personnel_task_id = models.IntegerField(null=True, blank=True, db_index=True, help_text='ID của PersonnelTask')
    leader_id = models.IntegerField(null=True, blank=True, db_index=True, help_text='ID người phụ trách')
    leader_name = models.CharField(max_length=255, blank=True, null=True, help_text='Tên người phụ trách')
    
    # Danh sách nhân sự tham gia (JSON)
    personnel_list = models.JSONField(default=list, blank=True, help_text='Danh sách nhân sự: [{"user_id": 1, "user_name": "...", "role": "..."}]')
    
    # Checklist (JSON)
    checklist = models.JSONField(default=list, blank=True, help_text='Checklist: [{"item": "...", "checked": true}]')
    
    # Ghi chú
    ghi_chu = models.TextField(blank=True, null=True, help_text='Ghi chú từ plan_item')
    work_description = models.TextField(blank=True, null=True, help_text='Mô tả công việc thực hiện')
    
    # Thông tin công trình (snapshot)
    building_id = models.IntegerField(db_index=True, help_text='ID công trình')
    building_name = models.CharField(max_length=255, help_text='Tên công trình')
    zone_name = models.CharField(max_length=255, blank=True, null=True, help_text='Tên khu vực')
    system_type_id = models.IntegerField(db_index=True, help_text='ID hệ thống')
    system_type_name = models.CharField(max_length=255, help_text='Tên hệ thống')
    
    # File đính kèm (JSON: [{"name": "...", "url": "...", "uploaded_at": "..."}])
    files = models.JSONField(default=list, blank=True, help_text='Danh sách file đính kèm')
    
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='created_maintenance_histories')

    class Meta:
        db_table = 'maintenance_history'
        indexes = [
            models.Index(fields=['plan_item_id']),
            models.Index(fields=['so_thu_tu_dot']),
            models.Index(fields=['ngay_thuc_hien']),
            models.Index(fields=['trang_thai']),
            models.Index(fields=['building_id']),
            models.Index(fields=['system_type_id']),
            models.Index(fields=['leader_id']),
            models.Index(fields=['created_at']),
        ]
        ordering = ['-ngay_thuc_hien', '-created_at']

    def __str__(self):
        return f"History - Đợt {self.so_thu_tu_dot} - {self.building_name}"

    def calculate_status(self):
        """Tính toán trạng thái dựa trên thời gian trễ"""
        if self.thoi_gian_tre > 0:
            return 'late'
        elif self.thoi_gian_tre < 0:
            return 'early'
        else:
            return 'on_time'


# =====================================================
# MAINTENANCE REPORT – Biên bảng bảo trì (file PDF/ảnh)
# =====================================================
class MaintenanceReport(models.Model):
    FILE_TYPE_CHOICES = [
        ('pdf', 'PDF'),
        ('image', 'Ảnh'),
    ]
    
    plan_item = models.ForeignKey(
        MaintenancePlanItem,
        on_delete=models.CASCADE,
        related_name='maintenance_reports',
        help_text='Đợt bảo trì (Danh Mục -> Khu Vực -> Công Trình -> Hệ Thống -> Đợt)'
    )
    file = models.FileField(upload_to='maintenance_reports/%Y/%m/', help_text='File PDF hoặc ảnh biên bảng')
    file_type = models.CharField(max_length=20, choices=FILE_TYPE_CHOICES, db_index=True, help_text='Loại file: pdf hoặc image')
    original_name = models.CharField(max_length=255, help_text='Tên file gốc khi upload')
    uploaded_at = models.DateTimeField(auto_now_add=True, db_index=True)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='created_maintenance_reports')
    # 1 hoặc nhiều hệ thống (hiển thị dạng Tag). Rỗng thì lấy từ plan_item.
    system_type_ids = models.JSONField(default=list, blank=True, help_text='Danh sách ID hệ thống (system_type_id).')
    
    class Meta:
        db_table = 'maintenance_reports'
        indexes = [
            models.Index(fields=['plan_item_id']),
            models.Index(fields=['file_type']),
            models.Index(fields=['uploaded_at']),
        ]
        ordering = ['-uploaded_at']
    
    def __str__(self):
        return f"Biên bảng - {self.original_name} (Đợt {self.plan_item.so_thu_tu_dot})"


# =====================================================
# MAINTENANCE LOG – Nhật ký bảo trì thực tế
# =====================================================
class MaintenanceLog(models.Model):
    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('in_progress', 'In Progress'),
        ('done', 'Done'),
    ]
    
    schedule = models.ForeignKey(MaintenanceSchedule, on_delete=models.CASCADE, related_name='logs')
    equipment = models.ForeignKey(Equipment, on_delete=models.SET_NULL, null=True, blank=True, related_name='maintenance_logs')
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='maintenance_logs')
    
    start_date = models.DateField(db_index=True)
    completion_date = models.DateField(db_index=True, null=True, blank=True)
    status = models.CharField(max_length=50, default='pending', db_index=True, choices=STATUS_CHOICES)
    work_description = models.TextField(blank=True, null=True)
    notes = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'maintenance_logs'
        indexes = [
            models.Index(fields=['schedule_id']),
            models.Index(fields=['status']),
            models.Index(fields=['start_date']),
        ]

    def __str__(self):
        return f"Maintenance Log #{self.id} - {self.schedule}"


# =====================================================
# INCIDENT – Sự cố
# =====================================================
class Incident(models.Model):
    STATUS_CHOICES = [
        ('open', 'Open'),
        ('pending', 'Pending'),  # Chờ thực hiện (sau phân công)
        ('in_progress', 'In Progress'),  # Đang xử lý
        ('resolved', 'Resolved'),
        ('closed', 'Closed'),
        ('transferred', 'Transferred'),  # legacy → coi như chờ thực hiện
    ]
    
    PRIORITY_CHOICES = [
        ('low', 'Low'),
        ('medium', 'Medium'),
        ('high', 'High'),
        ('urgent', 'Urgent'),
    ]
    
    building = models.ForeignKey(Building, on_delete=models.CASCADE, related_name='incidents')
    system_type = models.ForeignKey(SystemType, on_delete=models.CASCADE, related_name='incidents')
    
    title = models.CharField(max_length=255, db_index=True)
    description = models.TextField(blank=True, null=True)
    error_description = models.TextField(blank=True, null=True)
    root_cause = models.TextField(blank=True, null=True)
    solution = models.TextField(blank=True, null=True)
    is_chargeable = models.BooleanField(default=False)
    status = models.CharField(max_length=50, default='open', db_index=True, choices=STATUS_CHOICES)
    priority = models.CharField(max_length=50, default='medium', db_index=True, choices=PRIORITY_CHOICES)

    # Bước 1 — Ghi nhận
    address = models.CharField(max_length=500, blank=True, null=True, help_text='Địa chỉ (snapshot từ công trình)')
    contact_person = models.CharField(max_length=255, blank=True, null=True, help_text='Người liên hệ')
    contact_phone = models.CharField(max_length=50, blank=True, null=True, help_text='Số điện thoại liên hệ')

    # Bước 2 — Phân công (Incident = nguồn sự thật; PT linked đồng bộ phụ)
    leader = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='led_incidents',
        help_text='Người phụ trách',
    )
    execution_start = models.DateTimeField(null=True, blank=True, db_index=True, help_text='Thời gian bắt đầu thực hiện')
    execution_end = models.DateTimeField(null=True, blank=True, db_index=True, help_text='Thời gian kết thúc thực hiện')
    assigned_user_ids = models.JSONField(
        default=list,
        blank=True,
        help_text='Pool nhân viên được phân công (id), phục vụ lưới ngày / list',
    )

    # Lịch công tác — ngoài giờ (OT)
    overtime_dates = models.JSONField(
        default=list,
        blank=True,
        help_text='Ngày ghi nhận ngoài giờ trên Lịch công tác, ví dụ: ["2026-08-01"]',
    )
    overtime_date_notes = models.JSONField(
        default=dict,
        blank=True,
        help_text='Ghi chú ngoài giờ theo ngày (key YYYY-MM-DD, value text/object Khoản OT)',
    )
    excluded_dates = models.JSONField(
        default=list,
        blank=True,
        help_text='Ngày tạm ngưng trên Lịch công tác, ví dụ: ["2026-08-02"]',
    )
    excluded_date_notes = models.JSONField(
        default=dict,
        blank=True,
        help_text='Ghi chú tạm ngưng theo ngày (key YYYY-MM-DD)',
    )

    # Bước 3 — Kết quả
    customer_confirmation_pdf = models.FileField(
        upload_to='incidents/confirmations/',
        blank=True,
        null=True,
        help_text='PDF khách hàng xác nhận (optional)',
    )
    
    reported_at = models.DateTimeField(auto_now_add=True, db_index=True)
    started_at = models.DateTimeField(null=True, blank=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'incidents'
        ordering = ['-id']
        indexes = [
            models.Index(fields=['building_id']),
            models.Index(fields=['status']),
            models.Index(fields=['reported_at']),
            models.Index(fields=['status', 'reported_at'], name='incidents_status_reported_idx'),
            models.Index(fields=['building_id', 'status'], name='incidents_building_status_idx'),
            models.Index(fields=['system_type_id', 'status'], name='incidents_system_status_idx'),
            models.Index(fields=['priority', 'status'], name='incidents_priority_status_idx'),
            models.Index(fields=['created_at'], name='incidents_created_at_idx'),
            models.Index(fields=['leader_id'], name='incidents_leader_idx'),
            models.Index(fields=['execution_start'], name='incidents_exec_start_idx'),
            models.Index(fields=['status', 'execution_start'], name='incidents_status_exec_idx'),
        ]

    def __str__(self):
        return self.title


# =====================================================
# INCIDENT ASSIGNMENT – Phân công xử lý sự cố
# =====================================================
class IncidentAssignment(models.Model):
    STATUS_CHOICES = [
        ('assigned', 'Assigned'),
        ('in_progress', 'In Progress'),
        ('completed', 'Completed'),
    ]
    
    incident = models.ForeignKey(Incident, on_delete=models.CASCADE, related_name='assignments')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='incident_assignments')
    
    assigned_at = models.DateTimeField(auto_now_add=True)
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    work_done = models.TextField(blank=True, null=True)
    status = models.CharField(max_length=50, default='assigned', choices=STATUS_CHOICES)

    class Meta:
        db_table = 'incident_assignments'
        indexes = [
            models.Index(fields=['incident_id']),
            models.Index(fields=['user_id']),
        ]

    def __str__(self):
        return f"{self.incident.title} - {self.user.full_name}"


# =====================================================
# INCIDENT EQUIPMENT – Thiết bị liên quan đến sự cố
# =====================================================
class IncidentEquipment(models.Model):
    incident = models.ForeignKey(Incident, on_delete=models.CASCADE, related_name='equipment_list')
    equipment = models.ForeignKey(Equipment, on_delete=models.CASCADE, related_name='incident_equipment')

    class Meta:
        db_table = 'incident_equipment'

    def __str__(self):
        return f"{self.incident.title} - {self.equipment.name}"


# =====================================================
# INCIDENT TRANSFER – Chuyển giao sự cố
# =====================================================
class IncidentTransfer(models.Model):
    incident = models.ForeignKey(Incident, on_delete=models.CASCADE, related_name='transfers')
    from_user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='transfers_from')
    to_user = models.ForeignKey(User, on_delete=models.RESTRICT, related_name='transfers_to')
    
    reason = models.TextField(blank=True, null=True)
    work_progress = models.TextField(blank=True, null=True)
    transferred_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'incident_transfers'

    def __str__(self):
        return f"Transfer #{self.id} - {self.incident.title}"


# =====================================================
# PROJECT – Công Trình Dự Án (Tách biệt với Building)
# =====================================================
class Project(models.Model):
    STATUS_CHOICES = [
        ('planning', 'Lập kế hoạch'),
        ('in_progress', 'Đang thực hiện'),
        ('pending_acceptance', 'Chờ nghiệm thu'),
        ('accepted', 'Đã nghiệm thu'),
        ('closed', 'Đã đóng'),
        ('cancelled', 'Đã hủy'),
    ]
    
    # Thông tin chung
    code = models.CharField(max_length=50, unique=True, db_index=True, help_text='Mã dự án')
    name = models.CharField(max_length=255, db_index=True, help_text='Tên dự án')
    description = models.TextField(blank=True, null=True, help_text='Mô tả dự án')
    work_scope = models.TextField(blank=True, null=True, help_text='Phạm vi công việc')
    
    # Liên kết
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, null=True, blank=True, related_name='projects')
    building = models.ForeignKey(Building, on_delete=models.SET_NULL, null=True, blank=True, related_name='projects', help_text='Công trình liên quan (nếu có)')
    building_name = models.CharField(
        max_length=255, blank=True, null=True,
        help_text='Tên công trình (snapshot / nhập tay khi không có trong danh mục)',
    )
    address = models.CharField(max_length=500, blank=True, null=True, help_text='Địa chỉ công trình')
    contact_person = models.CharField(max_length=255, blank=True, null=True, help_text='Người liên hệ')
    contact_phone = models.CharField(max_length=50, blank=True, null=True, help_text='Số điện thoại liên hệ')

    # Thời gian
    start_date = models.DateField(db_index=True, null=True, blank=True, help_text='Ngày bắt đầu')
    planned_end_date = models.DateField(db_index=True, null=True, blank=True, help_text='Ngày kết thúc dự kiến')
    actual_end_date = models.DateField(db_index=True, null=True, blank=True, help_text='Ngày kết thúc thực tế')
    
    # Tiến độ
    overall_progress = models.IntegerField(default=0, help_text='Tiến độ tổng thể (%)')
    planned_progress = models.IntegerField(default=0, help_text='Tiến độ kế hoạch theo thời gian (%)')
    budget_at_completion = models.DecimalField(
        max_digits=15, decimal_places=2, null=True, blank=True,
        help_text='Ngân sách BAC (giờ công hoặc VND) — tự tính từ effort nếu trống',
    )

    SCHEDULE_MODE_CHOICES = [
        ('manual', 'Lịch thủ công'),
        ('auto', 'Lịch tự động'),
    ]
    schedule_mode = models.CharField(
        max_length=20, default='manual', db_index=True,
        choices=SCHEDULE_MODE_CHOICES, help_text='Manual: không cascade; Auto: FS auto shift',
    )
    rollup_strategy = models.CharField(
        max_length=32, default='default', db_index=True,
        help_text='Progress rollup strategy config key',
    )
    version = models.PositiveIntegerField(
        default=1,
        help_text='Optimistic lock — tăng sau mỗi lần cập nhật dữ liệu PM',
    )
    active_baseline = models.ForeignKey(
        'ProjectBaseline',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='active_for_projects',
        help_text='Baseline đang so sánh trên Workspace/Gantt',
    )

    # Trạng thái
    status = models.CharField(max_length=50, default='planning', db_index=True, choices=STATUS_CHOICES)
    
    # Nghiệm thu & Đóng dự án
    acceptance_date = models.DateField(null=True, blank=True, help_text='Ngày nghiệm thu')
    acceptance_notes = models.TextField(blank=True, null=True, help_text='Ghi chú nghiệm thu')
    accepted_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='accepted_projects')
    closed_date = models.DateField(null=True, blank=True, help_text='Ngày đóng dự án')
    closed_notes = models.TextField(blank=True, null=True, help_text='Ghi chú đóng dự án')
    closed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='closed_projects')
    
    # Chuyển đổi sang hợp đồng bảo trì
    converted_to_maintenance = models.BooleanField(default=False, db_index=True, help_text='Đã chuyển sang hợp đồng bảo trì')
    maintenance_schedule_id = models.IntegerField(null=True, blank=True, db_index=True, help_text='ID của MaintenanceSchedule sau khi chuyển đổi')

    # Chuyển đổi sang công trình bảo hành
    converted_to_warranty = models.BooleanField(default=False, help_text='Đã chuyển sang công trình bảo hành')
    warranty_project_id = models.IntegerField(null=True, blank=True, db_index=True, help_text='ID của WarrantyProject sau khi chuyển đổi')
    
    # Người tạo & quản lý
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='created_projects')
    project_manager = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='managed_projects', help_text='Người quản lý dự án')
    
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'projects'
        indexes = [
            models.Index(fields=['status']),
            models.Index(fields=['code']),
            models.Index(fields=['start_date', 'planned_end_date']),
            models.Index(fields=['converted_to_maintenance']),
            models.Index(fields=['converted_to_warranty'], name='projects_conv_warranty_idx'),
            models.Index(fields=['organization_id']),
        ]
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.code} - {self.name}"
    
    def calculate_overall_progress(self):
        """
        DEPRECATED — use recalculate_project(self.id) instead.
        This legacy helper only reads persisted phase progress_percent without
        running the full strategy chain (effort/duration/weight). Values may
        differ from recalculate_project() output. Kept for backward compat only.
        """
        import warnings
        warnings.warn(
            'Project.calculate_overall_progress() is deprecated. '
            'Call recalculate_project(project_id) instead.',
            DeprecationWarning,
            stacklevel=2,
        )
        phases = list(self.phases.all())
        if not phases:
            return 0
        total_weight = sum(p.weight for p in phases)
        if total_weight > 0:
            return round(sum(p.progress_percent * p.weight for p in phases) / total_weight)
        return round(sum(p.progress_percent for p in phases) / len(phases)) if phases else 0

    def update_progress(self):
        """Trigger full project rollup — single source of truth."""
        from app.services.project_rollup import recalculate_project
        result = recalculate_project(self.id)
        self.overall_progress = result.overall_progress
        self.planned_progress = result.planned_progress


class UserProjectPin(models.Model):
    """Per-user pin so a project stays at the top of that user's project list."""
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='project_pins')
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='user_pins')
    pinned_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'user_project_pins'
        constraints = [
            models.UniqueConstraint(fields=['user', 'project'], name='uniq_user_project_pin'),
        ]
        indexes = [
            models.Index(fields=['user', '-pinned_at'], name='user_proj_pin_user_at_idx'),
        ]
        ordering = ['-pinned_at']

    def __str__(self):
        return f'{self.user_id} pin {self.project_id}'


# =====================================================
# PROJECT PHASE – Giai đoạn dự án
# =====================================================
class ProjectPhase(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='phases')
    
    name = models.CharField(max_length=255, db_index=True, help_text='Tên giai đoạn')
    description = models.TextField(blank=True, null=True, help_text='Mô tả giai đoạn')
    order = models.IntegerField(default=0, db_index=True, help_text='Thứ tự giai đoạn')
    weight = models.IntegerField(default=0, help_text='Trọng số (%) để tính tiến độ tổng thể')
    weight_override = models.BooleanField(
        default=False,
        help_text='PM đã sửa trọng số thủ công — các giai đoạn còn lại tự chia phần còn lại',
    )
    
    start_date = models.DateField(db_index=True, null=True, blank=True, help_text='Ngày bắt đầu')
    planned_end_date = models.DateField(db_index=True, null=True, blank=True, help_text='Ngày kết thúc dự kiến')
    actual_end_date = models.DateField(db_index=True, null=True, blank=True, help_text='Ngày kết thúc thực tế')

    CONSTRAINT_TYPE_CHOICES = [
        ('ASAP', 'As Soon As Possible'),
        ('ALAP', 'As Late As Possible'),
        ('MSO', 'Must Start On'),
        ('MFO', 'Must Finish On'),
        ('SNET', 'Start No Earlier Than'),
        ('SNLT', 'Start No Later Than'),
        ('FNET', 'Finish No Earlier Than'),
        ('FNLT', 'Finish No Later Than'),
    ]
    constraint_type = models.CharField(
        max_length=8, default='ASAP', db_index=True,
        choices=CONSTRAINT_TYPE_CHOICES,
        help_text='Ràng buộc lịch (Sprint 2) — ASAP mặc định',
    )
    constraint_date = models.DateField(
        null=True, blank=True, db_index=True,
        help_text='Ngày ràng buộc (bắt buộc với MSO/MFO/SNET/SNLT/FNET/FNLT)',
    )
    
    progress_percent = models.IntegerField(default=0, help_text='Tiến độ giai đoạn (%)')
    planned_progress = models.IntegerField(default=0, help_text='Tiến độ kế hoạch theo thời gian (%)')
    status = models.CharField(max_length=50, default='pending', db_index=True, help_text='Trạng thái: pending, in_progress, completed')
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'project_phases'
        indexes = [
            models.Index(fields=['project_id']),
            models.Index(fields=['order']),
            models.Index(fields=['status']),
        ]
        ordering = ['project', 'order']

    def __str__(self):
        return f"{self.project.name} - {self.name}"
    
    def calculate_progress(self):
        """
        DEPRECATED — use recalculate_project(self.project_id) instead.
        This legacy helper reads persisted item progress_percent without the full
        strategy chain. Kept for backward compat only.
        """
        import warnings
        warnings.warn(
            'ProjectPhase.calculate_progress() is deprecated. '
            'Call recalculate_project(project_id) instead.',
            DeprecationWarning,
            stacklevel=2,
        )
        items = list(self.items.all())
        if not items:
            return 0
        total_weight = sum(i.weight for i in items)
        if total_weight > 0:
            return round(sum(i.progress_percent * i.weight for i in items) / total_weight)
        return round(sum(i.progress_percent for i in items) / len(items)) if items else 0

    def update_progress(self):
        """Trigger full project rollup — single source of truth."""
        from app.services.project_rollup import recalculate_project
        recalculate_project(self.project_id)


# =====================================================
# PROJECT ITEM – Hạng mục trong giai đoạn
# =====================================================
class ProjectItem(models.Model):
    STATUS_CHOICES = [
        ('pending', 'Chưa bắt đầu'),
        ('in_progress', 'Đang thực hiện'),
        ('completed', 'Hoàn thành'),
        ('on_hold', 'Tạm dừng'),
    ]
    
    phase = models.ForeignKey(ProjectPhase, on_delete=models.CASCADE, related_name='items')
    
    name = models.CharField(max_length=255, db_index=True, help_text='Tên hạng mục')
    description = models.TextField(blank=True, null=True, help_text='Mô tả hạng mục')
    order = models.IntegerField(default=0, db_index=True, help_text='Thứ tự hạng mục')
    weight = models.IntegerField(default=0, help_text='Trọng số (%) để tính tiến độ giai đoạn')
    weight_override = models.BooleanField(
        default=False,
        help_text='PM đã sửa trọng số thủ công — các hạng mục còn lại tự chia phần còn lại',
    )
    
    start_date = models.DateField(db_index=True, null=True, blank=True, help_text='Ngày bắt đầu')
    planned_end_date = models.DateField(db_index=True, null=True, blank=True, help_text='Ngày kết thúc dự kiến')
    actual_end_date = models.DateField(db_index=True, null=True, blank=True, help_text='Ngày kết thúc thực tế')

    CONSTRAINT_TYPE_CHOICES = [
        ('ASAP', 'As Soon As Possible'),
        ('ALAP', 'As Late As Possible'),
        ('MSO', 'Must Start On'),
        ('MFO', 'Must Finish On'),
        ('SNET', 'Start No Earlier Than'),
        ('SNLT', 'Start No Later Than'),
        ('FNET', 'Finish No Earlier Than'),
        ('FNLT', 'Finish No Later Than'),
    ]
    constraint_type = models.CharField(
        max_length=8, default='ASAP', db_index=True,
        choices=CONSTRAINT_TYPE_CHOICES,
        help_text='Ràng buộc lịch (Sprint 2) — ASAP mặc định',
    )
    constraint_date = models.DateField(
        null=True, blank=True, db_index=True,
        help_text='Ngày ràng buộc (bắt buộc với MSO/MFO/SNET/SNLT/FNET/FNLT)',
    )
    
    progress_percent = models.IntegerField(default=0, help_text='Tiến độ hạng mục (%)')
    planned_progress = models.IntegerField(default=0, help_text='Tiến độ kế hoạch theo thời gian (%)')
    status = models.CharField(max_length=50, default='pending', db_index=True, choices=STATUS_CHOICES)
    
    notes = models.TextField(blank=True, null=True, help_text='Ghi chú')
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'project_items'
        indexes = [
            models.Index(fields=['phase_id']),
            models.Index(fields=['order']),
            models.Index(fields=['status']),
        ]
        ordering = ['phase', 'order']

    def __str__(self):
        return f"{self.phase.name} - {self.name}"
    
    def update_progress(self):
        """Trigger full project rollup — single source of truth."""
        from app.services.project_rollup import recalculate_project
        recalculate_project(self.phase.project_id)


# =====================================================
# PROJECT ASSIGNMENT – Phân bổ nhân viên vào dự án
# =====================================================
class ProjectAssignment(models.Model):
    ROLE_CHOICES = [
        ('manager', 'Quản lý dự án'),
        ('chief_commander', 'Chỉ huy trưởng'),
        ('deputy_commander', 'Chỉ huy phó'),
        ('supervisor', 'Giám sát'),
        ('technician', 'Kỹ thuật công trình'),
    ]
    
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='assignments')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='project_assignments')
    
    role = models.CharField(max_length=100, blank=True, null=True, choices=ROLE_CHOICES, help_text='Vai trò trong dự án')
    assigned_at = models.DateTimeField(auto_now_add=True)
    participation_from = models.DateField(null=True, blank=True, help_text='Ngày tham gia từ (team dự án)')
    participation_to = models.DateField(null=True, blank=True, help_text='Ngày tham gia đến (team dự án)')
    status = models.CharField(max_length=50, default='active', db_index=True, help_text='Trạng thái: active, inactive')

    class Meta:
        db_table = 'project_assignments'
        unique_together = [['project', 'user']]
        indexes = [
            models.Index(fields=['project_id']),
            models.Index(fields=['user_id']),
            models.Index(fields=['status']),
        ]

    def __str__(self):
        return f"{self.project.name} - {self.user.full_name}"


# =====================================================
# PROJECT TASK – Công việc trong dự án (liên kết với ProjectItem)
# =====================================================
class ProjectTask(models.Model):
    STATUS_CHOICES = [
        ('pending', 'Chưa bắt đầu'),
        ('in_progress', 'Đang thực hiện'),
        ('completed', 'Hoàn thành'),
        ('overdue', 'Quá hạn'),
        ('on_hold', 'Tạm dừng'),
    ]
    
    PRIORITY_CHOICES = [
        ('low', 'Thấp'),
        ('medium', 'Trung bình'),
        ('high', 'Cao'),
        ('urgent', 'Khẩn cấp'),
    ]
    
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='tasks')
    phase = models.ForeignKey(ProjectPhase, on_delete=models.CASCADE, null=True, blank=True, related_name='tasks', help_text='Giai đoạn liên quan')
    item = models.ForeignKey(ProjectItem, on_delete=models.CASCADE, null=True, blank=True, related_name='tasks', help_text='Hạng mục liên quan')
    parent_task = models.ForeignKey(
        'self', on_delete=models.CASCADE, null=True, blank=True,
        related_name='subtasks', help_text='Nhiệm vụ cha (subtask)'
    )
    
    name = models.CharField(max_length=255, db_index=True, help_text='Tên công việc')
    description = models.TextField(blank=True, null=True, help_text='Mô tả công việc')
    priority = models.CharField(max_length=50, default='medium', db_index=True, choices=PRIORITY_CHOICES)
    
    start_date = models.DateField(db_index=True, null=True, blank=True, help_text='Ngày bắt đầu')
    due_date = models.DateField(db_index=True, null=True, blank=True, help_text='Hạn hoàn thành')
    completed_date = models.DateField(db_index=True, null=True, blank=True, help_text='Ngày hoàn thành')

    CONSTRAINT_TYPE_CHOICES = [
        ('ASAP', 'As Soon As Possible'),
        ('ALAP', 'As Late As Possible'),
        ('MSO', 'Must Start On'),
        ('MFO', 'Must Finish On'),
        ('SNET', 'Start No Earlier Than'),
        ('SNLT', 'Start No Later Than'),
        ('FNET', 'Finish No Earlier Than'),
        ('FNLT', 'Finish No Later Than'),
    ]
    constraint_type = models.CharField(
        max_length=8, default='ASAP', db_index=True,
        choices=CONSTRAINT_TYPE_CHOICES,
        help_text='Ràng buộc lịch (Sprint 2) — ASAP mặc định',
    )
    constraint_date = models.DateField(
        null=True, blank=True, db_index=True,
        help_text='Ngày ràng buộc (bắt buộc với MSO/MFO/SNET/SNLT/FNET/FNLT)',
    )
    
    progress_percent = models.IntegerField(default=0, help_text='Tiến độ (%)')
    planned_progress = models.IntegerField(default=0, help_text='Tiến độ kế hoạch theo thời gian (%)')
    planned_effort = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True,
        help_text='Giờ công kế hoạch (nguồn gốc tính weight)',
    )
    actual_effort = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True,
        help_text='Giờ công thực tế (AC) — dùng cho Earned Value',
    )
    weight = models.IntegerField(default=0, help_text='Trọng số % (tự tính từ planned_effort, có thể override)')
    weight_override = models.BooleanField(default=False, help_text='PM đã sửa weight thủ công')
    duration_days = models.IntegerField(null=True, blank=True, help_text='Số ngày (cache từ dates)')
    is_critical = models.BooleanField(
        default=False, db_index=True,
        help_text='Thuộc đường găng (CPM) — cập nhật bởi critical-path engine',
    )
    total_float = models.IntegerField(
        null=True, blank=True, db_index=True,
        help_text='Total float (ngày) — CPM Sprint 4',
    )
    free_float = models.IntegerField(
        null=True, blank=True, db_index=True,
        help_text='Free float (ngày) — CPM Sprint 4',
    )
    status = models.CharField(max_length=50, default='pending', db_index=True, choices=STATUS_CHOICES)
    
    notes = models.TextField(blank=True, null=True, help_text='Ghi chú')

    excluded_dates = models.JSONField(
        default=list,
        blank=True,
        help_text='Ngày tạm ngưng trên Lịch công tác (không đồng bộ Tab Phân công)',
    )
    excluded_date_notes = models.JSONField(
        default=dict,
        blank=True,
        help_text='Ghi chú tạm ngưng theo ngày (key YYYY-MM-DD)',
    )
    overtime_dates = models.JSONField(
        default=list,
        blank=True,
        help_text='Ngày ghi nhận ngoài giờ trên Lịch công tác',
    )
    overtime_date_notes = models.JSONField(
        default=dict,
        blank=True,
        help_text='Ghi chú ngoài giờ theo ngày (key YYYY-MM-DD)',
    )
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='created_project_tasks')

    class Meta:
        db_table = 'project_tasks'
        indexes = [
            models.Index(fields=['project_id']),
            models.Index(fields=['phase_id']),
            models.Index(fields=['item_id']),
            models.Index(fields=['parent_task_id'], name='project_tas_parent__idx'),
            models.Index(fields=['status']),
            models.Index(fields=['priority']),
            models.Index(fields=['due_date']),
        ]

    def __str__(self):
        return f"{self.project.name} - {self.name}"


# =====================================================
# PROJECT TASK ASSIGNMENT – Phân công công việc trong dự án
# =====================================================
class ProjectTaskAssignment(models.Model):
    STATUS_CHOICES = [
        ('assigned', 'Đã phân công'),
        ('in_progress', 'Đang thực hiện'),
        ('completed', 'Hoàn thành'),
    ]
    
    task = models.ForeignKey(ProjectTask, on_delete=models.CASCADE, related_name='assignments')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='project_task_assignments')
    
    status = models.CharField(max_length=50, default='assigned', db_index=True, choices=STATUS_CHOICES)
    assigned_at = models.DateTimeField(auto_now_add=True)
    started_at = models.DateTimeField(null=True, blank=True, help_text='Thời gian bắt đầu thực hiện')
    completed_at = models.DateTimeField(null=True, blank=True, help_text='Thời gian hoàn thành')
    
    notes = models.TextField(blank=True, null=True, help_text='Ghi chú từ người thực hiện')

    class Meta:
        db_table = 'project_task_assignments'
        unique_together = [['task', 'user']]
        indexes = [
            models.Index(fields=['task_id']),
            models.Index(fields=['user_id']),
            models.Index(fields=['status']),
        ]

    def __str__(self):
        return f"{self.task.name} - {self.user.full_name}"


# =====================================================
# PROJECT TASK DAILY STAFFING – Phân công nhân sự theo ngày (Tab Phân công)
# =====================================================
class ProjectTaskDailyStaffing(models.Model):
    SHIFT_FULL = 'full'
    SHIFT_AM = 'am'
    SHIFT_PM = 'pm'
    SHIFT_CHOICES = [
        (SHIFT_FULL, 'Full'),
        (SHIFT_AM, 'Sáng'),
        (SHIFT_PM, 'Chiều'),
    ]

    task = models.ForeignKey(
        ProjectTask,
        on_delete=models.CASCADE,
        related_name='daily_staffing',
    )
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='project_task_daily_staffing',
    )
    work_date = models.DateField(db_index=True, help_text='Ngày làm việc trên công việc')
    shift = models.CharField(
        max_length=8,
        choices=SHIFT_CHOICES,
        default=SHIFT_FULL,
        db_index=True,
        help_text='Ca làm: full=1.0, am/pm=0.5',
    )
    notes = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_task_daily_staffing',
    )

    class Meta:
        db_table = 'project_task_daily_staffing'
        unique_together = [['task', 'user', 'work_date']]
        indexes = [
            models.Index(fields=['task_id', 'work_date'], name='project_tas_task_id_8a1f2d_idx'),
            models.Index(fields=['user_id', 'work_date'], name='project_tas_user_id_4c9e81_idx'),
            models.Index(fields=['task_id', 'user_id'], name='project_tas_task_id_2b7f04_idx'),
        ]
        ordering = ['work_date', 'user_id']

    def __str__(self):
        return f"{self.task.name} - {self.user.full_name} @ {self.work_date}"


class ProjectTaskLog(models.Model):
    """Nhật ký công trình: một dòng = một Công việc × một ngày (services/project_daily_log.py).

    Người làm + ca KHÔNG lưu ở đây — đọc từ lưới ProjectTaskDailyStaffing lúc hiển thị.
    Bảng riêng (không thêm cột vào project_tasks / work_daily_notes mà worker đọc); đọc qua table_ready().
    """

    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='task_logs')
    task = models.ForeignKey(ProjectTask, on_delete=models.CASCADE, related_name='daily_logs')
    work_date = models.DateField(db_index=True)
    body = models.TextField(blank=True, default='')
    done_at = models.DateTimeField(null=True, blank=True)
    done_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+',
    )
    progress_before = models.IntegerField(null=True, blank=True)
    progress_after = models.IntegerField(null=True, blank=True)
    progress_at = models.DateTimeField(null=True, blank=True)
    progress_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+',
    )
    created_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+',
    )
    updated_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'project_task_logs'
        unique_together = [['task', 'work_date']]
        indexes = [models.Index(fields=['project', 'work_date'], name='project_task_log_proj_date')]
        ordering = ['work_date', 'task_id']


class ProjectTaskLogLink(models.Model):
    """Ảnh hiện trường của dự án ↔ Công việc (ảnh cũ chỉ có chú thích «Tên việc: …»)."""

    photo = models.OneToOneField('WorkPhoto', on_delete=models.CASCADE, related_name='project_task_link')
    task = models.ForeignKey(ProjectTask, on_delete=models.CASCADE, related_name='log_photo_links')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'project_task_log_links'


# =====================================================
# PROJECT TASK DOCUMENT – Tài liệu gắn nhiệm vụ dự án
# =====================================================
class ProjectTaskDocument(models.Model):
    DOC_TYPE_CHOICES = [
        ('file', 'Tập tin'),
        ('link', 'Liên kết'),
        ('meeting_minutes', 'Biên bản họp'),
    ]

    task = models.ForeignKey(ProjectTask, on_delete=models.CASCADE, related_name='documents')
    doc_type = models.CharField(max_length=50, default='link', db_index=True, choices=DOC_TYPE_CHOICES)
    name = models.CharField(max_length=255, help_text='Tên tài liệu')
    url = models.TextField(blank=True, null=True, help_text='URL liên kết hoặc đường dẫn file')
    file = models.FileField(upload_to='project_tasks/%Y/%m/', blank=True, null=True, max_length=500)
    notes = models.TextField(blank=True, null=True)
    uploaded_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='uploaded_project_task_documents'
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'project_task_documents'
        indexes = [
            models.Index(fields=['task_id'], name='proj_task_doc_task_idx'),
            models.Index(fields=['doc_type'], name='proj_task_doc_type_idx'),
        ]
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.task.name} - {self.name}"


# =====================================================
# PROJECT FILE – Tài liệu đính kèm dự án (tách khỏi tài liệu công việc)
# =====================================================
class ProjectFile(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='files')
    name = models.CharField(max_length=255, help_text='Tên file')
    file = models.FileField(upload_to='project_files/%Y/%m/', max_length=500)
    uploaded_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='uploaded_project_files'
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'project_files'
        indexes = [
            models.Index(fields=['project_id'], name='project_file_project_idx'),
        ]
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.project.name} - {self.name}"


# =====================================================
# PROJECT SCHEDULE DEPENDENCY – FS liên kết đa cấp (Project/Phase/Item/Task)
# =====================================================
class ProjectScheduleDependency(models.Model):
    DEPENDENCY_TYPE_CHOICES = [
        ('FS', 'Finish-to-Start'),
        ('SS', 'Start-to-Start'),
        ('FF', 'Finish-to-Finish'),
        ('SF', 'Start-to-Finish'),
    ]
    ENTITY_TYPE_CHOICES = [
        ('project', 'Dự án'),
        ('phase', 'Giai đoạn'),
        ('item', 'Hạng mục'),
        ('task', 'Công việc'),
    ]

    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='schedule_dependencies')
    predecessor_type = models.CharField(max_length=20, choices=ENTITY_TYPE_CHOICES)
    predecessor_id = models.PositiveBigIntegerField()
    successor_type = models.CharField(max_length=20, choices=ENTITY_TYPE_CHOICES)
    successor_id = models.PositiveBigIntegerField()
    dependency_type = models.CharField(max_length=4, default='FS', choices=DEPENDENCY_TYPE_CHOICES)
    lag_days = models.IntegerField(
        default=0,
        help_text='Lag (+) / Lead (−) theo ngày lịch. FS: ngày sau finish + lag.',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'project_schedule_dependencies'
        indexes = [
            models.Index(fields=['project_id'], name='proj_sched_dep_proj_idx'),
            models.Index(fields=['predecessor_type', 'predecessor_id'], name='proj_sched_dep_pred_idx'),
            models.Index(fields=['successor_type', 'successor_id'], name='proj_sched_dep_succ_idx'),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['project_id', 'predecessor_type', 'predecessor_id', 'successor_type', 'successor_id'],
                name='uniq_project_schedule_dependency',
            ),
        ]

    def __str__(self):
        return (
            f"{self.predecessor_type}:{self.predecessor_id} → "
            f"{self.successor_type}:{self.successor_id} ({self.dependency_type})"
        )


# =====================================================
# PROJECT SCHEDULE LOG – Audit lịch trình
# =====================================================
class ProjectScheduleLog(models.Model):
    ACTION_CHOICES = [
        ('preview', 'Xem trước'),
        ('apply', 'Áp dụng'),
        ('manual_date_change', 'Sửa ngày thủ công'),
    ]

    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='schedule_logs')
    triggered_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='project_schedule_logs',
    )
    action = models.CharField(max_length=30, choices=ACTION_CHOICES, db_index=True)
    trigger_entity_type = models.CharField(max_length=20, blank=True, default='')
    trigger_entity_id = models.PositiveBigIntegerField(null=True, blank=True)
    trigger_field = models.CharField(max_length=50, blank=True, default='')
    changes_json = models.JSONField(default=list, blank=True)
    impact_summary_json = models.JSONField(default=dict, blank=True)
    committed = models.BooleanField(default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'project_schedule_logs'
        indexes = [
            models.Index(fields=['project_id', 'created_at'], name='proj_sched_log_proj_dt_idx'),
            models.Index(fields=['project_id', 'committed'], name='proj_sched_log_comm_idx'),
        ]
        ordering = ['-created_at']

    def __str__(self):
        return f"ScheduleLog project={self.project_id} action={self.action}"


# =====================================================
# PROJECT BASELINE — Snapshot lịch & tiến độ (Sprint 6)
# =====================================================
class ProjectBaseline(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='baselines')
    name = models.CharField(max_length=200, db_index=True)
    description = models.TextField(blank=True, default='')
    created_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='created_project_baselines',
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'project_baselines'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['project_id', 'created_at'], name='proj_baseline_proj_dt_idx'),
        ]

    def __str__(self):
        return f'{self.project_id} — {self.name}'


class ProjectBaselineItem(models.Model):
    ENTITY_TYPE_CHOICES = [
        ('project', 'Dự án'),
        ('phase', 'Giai đoạn'),
        ('item', 'Hạng mục'),
        ('task', 'Công việc'),
    ]

    baseline = models.ForeignKey(ProjectBaseline, on_delete=models.CASCADE, related_name='items')
    entity_type = models.CharField(max_length=20, choices=ENTITY_TYPE_CHOICES)
    entity_id = models.PositiveBigIntegerField()
    start_date = models.DateField(null=True, blank=True)
    finish_date = models.DateField(null=True, blank=True)
    duration_days = models.IntegerField(null=True, blank=True)
    progress_percent = models.IntegerField(default=0)

    class Meta:
        db_table = 'project_baseline_items'
        constraints = [
            models.UniqueConstraint(
                fields=['baseline', 'entity_type', 'entity_id'],
                name='uniq_baseline_entity',
            ),
        ]
        indexes = [
            models.Index(
                fields=['baseline_id', 'entity_type', 'entity_id'],
                name='proj_baseline_item_ent_idx',
            ),
        ]


# =====================================================
# PROJECT ACCEPTANCE – Nghiệm thu dự án
# =====================================================
class ProjectAcceptance(models.Model):
    project = models.OneToOneField(Project, on_delete=models.CASCADE, related_name='acceptance')
    
    acceptance_date = models.DateField(db_index=True, help_text='Ngày nghiệm thu')
    accepted_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='accepted_projects_list')
    
    # Checklist nghiệm thu (JSON)
    checklist = models.JSONField(default=list, blank=True, help_text='Danh sách checklist: [{"item": "...", "checked": true, "notes": "..."}]')
    
    # Đánh giá
    quality_score = models.IntegerField(null=True, blank=True, help_text='Điểm chất lượng (1-10)')
    completion_score = models.IntegerField(null=True, blank=True, help_text='Điểm hoàn thành (1-10)')
    overall_score = models.FloatField(null=True, blank=True, help_text='Điểm tổng thể')
    
    # Ghi chú
    notes = models.TextField(blank=True, null=True, help_text='Ghi chú nghiệm thu')
    issues = models.TextField(blank=True, null=True, help_text='Vấn đề cần xử lý')
    
    # File đính kèm (JSON)
    files = models.JSONField(default=list, blank=True, help_text='Danh sách file: [{"name": "...", "url": "...", "uploaded_at": "..."}]')
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'project_acceptances'
        indexes = [
            models.Index(fields=['project_id']),
            models.Index(fields=['acceptance_date']),
        ]

    def __str__(self):
        return f"Acceptance - {self.project.name}"
    
    def calculate_overall_score(self):
        """Tính điểm tổng thể"""
        if self.quality_score is not None and self.completion_score is not None:
            return (self.quality_score + self.completion_score) / 2.0
        return None


# =====================================================
# EMPLOYEE EVALUATION – Đánh giá nhân viên
# =====================================================
class EmployeeEvaluation(models.Model):
    PERIOD_TYPE_CHOICES = [
        ('month', 'Month'),
        ('quarter', 'Quarter'),
        ('year', 'Year'),
    ]
    
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='evaluations')
    
    period_type = models.CharField(max_length=50, db_index=True, choices=PERIOD_TYPE_CHOICES)
    period_value = models.CharField(max_length=50, db_index=True)  # "2024-01", "2024-Q1", "2024"
    
    total_tasks_completed = models.IntegerField(default=0)
    tasks_on_time = models.IntegerField(default=0)
    tasks_overdue = models.IntegerField(default=0)
    total_incidents_resolved = models.IntegerField(default=0)
    average_resolution_time = models.FloatField(null=True, blank=True)
    quality_score = models.FloatField(default=0.0)
    overall_score = models.FloatField(default=0.0)
    
    notes = models.TextField(blank=True, null=True)
    evaluated_at = models.DateTimeField(auto_now_add=True)
    evaluated_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='evaluations_made')

    class Meta:
        db_table = 'employee_evaluations'
        indexes = [
            models.Index(fields=['user_id', 'period_type', 'period_value']),
        ]

    def __str__(self):
        return f"{self.user.full_name} - {self.period_value}"


# =====================================================
# PERSONNEL TASK – Nhiệm vụ công việc (Bảo trì, Sự cố, Thi công)
# =====================================================
class PersonnelTask(models.Model):
    WORK_TYPE_CHOICES = [
        ('maintenance', 'Bảo trì'),
        ('incident', 'Sự cố'),
        ('construction', 'Thi công'),
    ]
    EXECUTION_PLAN_STATUS_CHOICES = [
        ('planning', 'Lập kế hoạch'),
        ('approved', 'Đồng ý'),
        ('rejected', 'Không đồng ý'),
    ]
    
    building = models.ForeignKey(Building, on_delete=models.CASCADE, related_name='personnel_tasks')
    incident = models.ForeignKey('Incident', on_delete=models.SET_NULL, null=True, blank=True, related_name='personnel_tasks', help_text='Sự cố liên quan (cho công việc đột xuất)')
    work_type = models.CharField(max_length=50, choices=WORK_TYPE_CHOICES, db_index=True)
    system_type = models.ForeignKey(SystemType, on_delete=models.SET_NULL, null=True, blank=True, related_name='personnel_tasks', help_text='Hệ thống (chỉ dùng cho bảo trì)')
    execution_date = models.DateTimeField(db_index=True, help_text='Ngày giờ thực hiện')
    end_date = models.DateTimeField(db_index=True, null=True, blank=True, help_text='Ngày giờ kết thúc')
    so_thu_tu_dot = models.IntegerField(null=True, blank=True, db_index=True, help_text='Số thứ tự đợt (chỉ dùng cho bảo trì)')
    leader = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='led_personnel_tasks')
    description = models.TextField(blank=True, null=True)
    phuong_an_khac_phuc = models.TextField(blank=True, null=True, help_text='Phương án khắc phục')
    # Ảnh biên bản kiểm tra sự cố (tối đa 3 ảnh) - dùng cho Công việc đột xuất
    inspection_image = models.ImageField(upload_to='personnel/inspection/', blank=True, null=True, help_text='Ảnh biên bản kiểm tra sự cố 1')
    inspection_image_2 = models.ImageField(upload_to='personnel/inspection/', blank=True, null=True, help_text='Ảnh biên bản kiểm tra sự cố 2')
    inspection_image_3 = models.ImageField(upload_to='personnel/inspection/', blank=True, null=True, help_text='Ảnh biên bản kiểm tra sự cố 3')
    status = models.CharField(max_length=50, default='active', db_index=True)
    from_execution_plan = models.BooleanField(
        default=False,
        db_index=True,
        help_text='True nếu tạo từ trang Kế hoạch thực hiện; không hiển thị trên Lịch công tác'
    )
    execution_plan_status = models.CharField(
        max_length=20,
        choices=EXECUTION_PLAN_STATUS_CHOICES,
        default='planning',
        db_index=True,
        help_text='Trạng thái (dropdown) hiển thị trên trang Kế hoạch thực hiện'
    )
    # Ngày tạm ngưng (không hiển thị trên Lịch công tác), format YYYY-MM-DD
    excluded_dates = models.JSONField(
        default=list,
        blank=True,
        help_text='Danh sách ngày không thực hiện, ví dụ: ["2026-03-13"]'
    )
    # Ghi chú lý do theo từng ngày, ví dụ: {"2026-03-13": "Khách hàng yêu cầu ngưng 1 ngày"}
    excluded_date_notes = models.JSONField(
        default=dict,
        blank=True,
        help_text='Ghi chú lý do theo ngày (key YYYY-MM-DD, value text)'
    )
    # Ngày làm việc ngoài giờ (Chủ nhật), format YYYY-MM-DD
    overtime_dates = models.JSONField(
        default=list,
        blank=True,
        help_text='Danh sách ngày Chủ nhật làm việc ngoài giờ, ví dụ: ["2026-07-05"]'
    )
    overtime_date_notes = models.JSONField(
        default=dict,
        blank=True,
        help_text='Ghi chú ngoài giờ theo ngày (key YYYY-MM-DD, value text)'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'personnel_tasks'
        ordering = ['-id']
        indexes = [
            models.Index(fields=['building_id', 'work_type']),
            models.Index(fields=['incident_id', 'work_type'], name='personnel_incident_work_idx'),
            models.Index(fields=['execution_date']),
            models.Index(fields=['end_date']),
            models.Index(fields=['so_thu_tu_dot']),
            models.Index(fields=['status']),
            models.Index(fields=['leader_id']),
            models.Index(fields=['system_type_id']),
            models.Index(fields=['building_id', 'status'], name='personnel_building_status_idx'),
            models.Index(fields=['status', 'execution_date'], name='personnel_status_exec_idx'),
            models.Index(fields=['work_type', 'status'], name='personnel_work_status_idx'),
            models.Index(fields=['created_at'], name='personnel_created_at_idx'),
            # Composite index for the exact base filter used by MaintenanceHistoryViewSet
            models.Index(fields=['work_type', 'from_execution_plan'], name='personnel_work_exec_plan_idx'),
            models.Index(fields=['work_type', 'from_execution_plan', 'execution_date'], name='personnel_history_list_idx'),
        ]

    def __str__(self):
        return f"{self.get_work_type_display()} - {self.building.name}"


# =====================================================
# USER BUILDING ASSIGNMENT – Phân công nhân viên theo công trình/khu vực
# =====================================================
class UserBuildingAssignment(models.Model):
    personnel_task = models.ForeignKey(PersonnelTask, on_delete=models.CASCADE, related_name='assignments', null=True, blank=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='building_assignments')
    building = models.ForeignKey(Building, on_delete=models.CASCADE, related_name='user_assignments')
    
    role = models.CharField(max_length=100, blank=True, null=True)
    assigned_at = models.DateTimeField(auto_now_add=True)
    status = models.CharField(max_length=50, default='active', db_index=True)

    class Meta:
        db_table = 'user_building_assignments'
        indexes = [
            models.Index(fields=['personnel_task_id']),
            models.Index(fields=['user_id', 'building_id']),
            models.Index(fields=['status']),
        ]

    def __str__(self):
        return f"{self.user.full_name} - {self.building.name}"


# =====================================================
# PERSONNEL TASK DAILY STAFFING – Phân công NV theo ngày (Điều phối)
# =====================================================
class PersonnelTaskDailyStaffing(models.Model):
    SHIFT_FULL = 'full'
    SHIFT_AM = 'am'
    SHIFT_PM = 'pm'
    SHIFT_CHOICES = [
        (SHIFT_FULL, 'Full'),
        (SHIFT_AM, 'Sáng'),
        (SHIFT_PM, 'Chiều'),
    ]

    personnel_task = models.ForeignKey(
        PersonnelTask,
        on_delete=models.CASCADE,
        related_name='daily_staffing',
    )
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='personnel_task_daily_staffing',
    )
    work_date = models.DateField(db_index=True, help_text='Ngày làm việc trên công việc Điều phối')
    shift = models.CharField(
        max_length=8,
        choices=SHIFT_CHOICES,
        default=SHIFT_FULL,
        db_index=True,
        help_text='Ca làm: full=1.0, am/pm=0.5',
    )
    notes = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_personnel_task_daily_staffing',
    )

    class Meta:
        db_table = 'personnel_task_daily_staffing'
        unique_together = [['personnel_task', 'user', 'work_date']]
        indexes = [
            models.Index(fields=['personnel_task_id', 'work_date'], name='pt_daily_task_date_idx'),
            models.Index(fields=['user_id', 'work_date'], name='pt_daily_user_date_idx'),
            models.Index(fields=['personnel_task_id', 'user_id'], name='pt_daily_task_user_idx'),
        ]
        ordering = ['work_date', 'user_id']

    def __str__(self):
        return f"PT#{self.personnel_task_id} - {self.user.full_name} @ {self.work_date}"


# =====================================================
# MAINTENANCE CYCLE – Chu kỳ bảo trì
# =====================================================
class MaintenanceCycle(models.Model):
    STATUS_CHOICES = [
        ('active', 'Active'),
        ('inactive', 'Inactive'),
    ]
    
    ten_chu_ky = models.CharField(max_length=255, db_index=True)  # VD: "Chu kỳ 3 tháng"
    so_thang_moi_dot = models.IntegerField(db_index=True)  # Số tháng mỗi đợt (3, 4, 6...)
    so_dot_trong_nam = models.IntegerField(db_index=True)  # Số đợt trong năm (tự động tính = 12 / so_thang_moi_dot)
    mo_ta_chi_tiet = models.TextField(blank=True, null=True)  # Mô tả chi tiết
    trang_thai = models.CharField(max_length=50, default='active', db_index=True, choices=STATUS_CHOICES)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'maintenance_cycles'
        indexes = [
            models.Index(fields=['so_thang_moi_dot']),
            models.Index(fields=['trang_thai']),
        ]

    def save(self, *args, **kwargs):
        # Tự động tính so_dot_trong_nam = 12 / so_thang_moi_dot
        if self.so_thang_moi_dot and self.so_thang_moi_dot > 0:
            self.so_dot_trong_nam = 12 // self.so_thang_moi_dot
        super().save(*args, **kwargs)

    def __str__(self):
        return self.ten_chu_ky


# =====================================================
# WORK LOG – Nhật ký giao việc
# =====================================================
class WorkLog(models.Model):
    personnel_task = models.ForeignKey(PersonnelTask, on_delete=models.CASCADE, related_name='work_logs')
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='work_logs')
    content = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'work_logs'
        indexes = [
            models.Index(fields=['personnel_task_id']),
            models.Index(fields=['user_id']),
            models.Index(fields=['created_at']),
        ]

    def __str__(self):
        return f"Work log for PersonnelTask #{self.personnel_task.id}"


# =====================================================
# ALERT – Cảnh báo hệ thống
# =====================================================
class Alert(models.Model):
    SEVERITY_CHOICES = [
        ('info', 'Info'),
        ('warning', 'Warning'),
        ('error', 'Error'),
        ('critical', 'Critical'),
    ]
    
    alert_type = models.CharField(max_length=50, db_index=True)
    title = models.CharField(max_length=255)
    message = models.TextField(blank=True, null=True)
    related_table = models.CharField(max_length=100, blank=True, null=True)
    related_id = models.IntegerField(null=True, blank=True)
    severity = models.CharField(max_length=50, default='info', db_index=True, choices=SEVERITY_CHOICES)
    is_read = models.BooleanField(default=False, db_index=True)
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='alerts')
    
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'alerts'
        indexes = [
            models.Index(fields=['alert_type']),
            models.Index(fields=['is_read']),
            models.Index(fields=['user_id']),
        ]

    def __str__(self):
        return self.title


# =====================================================
# AUDIT LOG – Lịch sử thay đổi
# =====================================================
class AuditLog(models.Model):
    ACTION_CHOICES = [
        ('CREATE', 'Create'),
        ('UPDATE', 'Update'),
        ('DELETE', 'Delete'),
    ]
    
    table_name = models.CharField(max_length=100, db_index=True)
    record_id = models.IntegerField(db_index=True)
    action = models.CharField(max_length=20, db_index=True, choices=ACTION_CHOICES)
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='audit_logs')
    
    old_data = models.TextField(blank=True, null=True)  # JSON string
    new_data = models.TextField(blank=True, null=True)  # JSON string
    ip_address = models.CharField(max_length=50, blank=True, null=True)
    user_agent = models.CharField(max_length=255, blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'audit_logs'
        indexes = [
            models.Index(fields=['table_name', 'record_id']),
            models.Index(fields=['user_id']),
            models.Index(fields=['created_at']),
        ]

    def __str__(self):
        return f"{self.action} - {self.table_name}#{self.record_id}"


# =====================================================
# REPAIR – Sửa chữa thiết bị
# =====================================================
class Repair(models.Model):
    STATUS_CHOICES = [
        ('received', 'Chờ thực hiện'),
        ('in_progress', 'Đang làm'),
        ('completed', 'Hoàn thành'),
        ('returned', 'Đã trả'),
        ('cancelled', 'Đã hủy'),
    ]
    
    WARRANTY_STATUS_CHOICES = [
        ('in_warranty', 'Còn bảo hành'),
        ('out_of_warranty', 'Hết bảo hành'),
        ('unknown', 'Không xác định'),
    ]
    
    # Thiết bị (có thể null nếu tự nhập)
    equipment = models.ForeignKey(Equipment, on_delete=models.SET_NULL, null=True, blank=True, related_name='repairs', help_text='Thiết bị cần sửa chữa (nếu có trong hệ thống)')
    equipment_asset = models.ForeignKey(
        'EquipmentAsset',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='repairs',
        help_text='Công cụ - dụng cụ kho cần sửa (từ module Công cụ - Dụng cụ)',
    )
    
    # Thông tin tự nhập (nếu không chọn từ hệ thống)
    building_name = models.CharField(max_length=255, blank=True, null=True, help_text='Tên công trình (tự nhập)')
    address = models.CharField(max_length=500, blank=True, null=True, help_text='Địa chỉ (công trình/khách hàng)')
    phone = models.CharField(max_length=50, blank=True, null=True, help_text='Số điện thoại liên hệ')
    system_type_name = models.CharField(max_length=255, blank=True, null=True, help_text='Tên hệ thống (tự nhập)')
    equipment_name = models.CharField(max_length=255, blank=True, null=True, help_text='Tên thiết bị (tự nhập)')

    REPAIR_LOCATION_CHOICES = [
        ('at_company', 'Sửa tại công ty'),
        ('at_site', 'Sửa tại công trình'),
    ]
    repair_location = models.CharField(
        max_length=50,
        blank=True,
        null=True,
        choices=REPAIR_LOCATION_CHOICES,
        help_text='Nơi sửa chữa: tại công ty hoặc tại công trình'
    )
    
    # Thông tin thiết bị (có thể override từ Equipment)
    model = models.CharField(max_length=255, blank=True, null=True, help_text='Model thiết bị')
    serial_number = models.CharField(max_length=255, db_index=True, blank=True, null=True, help_text='Số serial')
    
    # Trạng thái bảo hành (tự động xác định hoặc manual)
    warranty_status = models.CharField(
        max_length=50, 
        default='unknown', 
        db_index=True, 
        choices=WARRANTY_STATUS_CHOICES,
        help_text='Trạng thái bảo hành (tự động hoặc thủ công)'
    )
    warranty_start_date = models.DateField(null=True, blank=True, help_text='Ngày bắt đầu bảo hành (để tính tự động)')
    warranty_period_months = models.IntegerField(null=True, blank=True, default=12, help_text='Thời hạn bảo hành (tháng)')
    
    # Tính phí
    is_chargeable = models.BooleanField(default=False, db_index=True, help_text='Có tính phí hay không')
    estimated_cost = models.DecimalField(max_digits=15, decimal_places=2, null=True, blank=True, help_text='Chi phí dự kiến')
    actual_cost = models.DecimalField(max_digits=15, decimal_places=2, null=True, blank=True, help_text='Chi phí thực tế')
    
    # Thời gian (có giờ:phút)
    receive_date = models.DateTimeField(db_index=True, help_text='Ngày giờ bắt đầu')
    expected_return_date = models.DateTimeField(db_index=True, null=True, blank=True, help_text='Ngày giờ dự kiến kết thúc')
    actual_return_date = models.DateTimeField(db_index=True, null=True, blank=True, help_text='Ngày giờ hoàn thành')
    overtime_dates = models.JSONField(
        default=list,
        blank=True,
        help_text='Danh sách ngày Chủ nhật làm việc ngoài giờ (sửa tại công trình), ví dụ: ["2026-07-05"]'
    )
    overtime_date_notes = models.JSONField(
        default=dict,
        blank=True,
        help_text='Ghi chú ngoài giờ theo ngày (key YYYY-MM-DD, value text)'
    )
    excluded_dates = models.JSONField(
        default=list,
        blank=True,
        help_text='Danh sách ngày tạm ngưng (không hiển thị Lịch công tác), ví dụ: ["2026-07-06"]'
    )
    excluded_date_notes = models.JSONField(
        default=dict,
        blank=True,
        help_text='Ghi chú tạm ngưng theo ngày (key YYYY-MM-DD, value text)'
    )
    
    # Liên kết với sự cố hoặc bảo trì
    linked_incident = models.ForeignKey(
        Incident, 
        on_delete=models.SET_NULL, 
        null=True, 
        blank=True, 
        related_name='repairs',
        help_text='Sự cố liên quan (nếu có)'
    )
    linked_maintenance = models.ForeignKey(
        MaintenanceHistory, 
        on_delete=models.SET_NULL, 
        null=True, 
        blank=True, 
        related_name='repairs',
        help_text='Lịch sử bảo trì liên quan (nếu có)'
    )
    
    # Mô tả và đánh giá kỹ thuật
    description = models.TextField(blank=True, null=True, help_text='Mô tả vấn đề/hư hỏng')
    technical_report = models.TextField(blank=True, null=True, help_text='Báo cáo kỹ thuật - Nguyên nhân và cách xử lý')
    technician_notes = models.TextField(blank=True, null=True, help_text='Ghi chú của kỹ thuật viên')
    evaluation = models.TextField(blank=True, null=True, help_text='Đánh giá kỹ thuật')
    
    # Ảnh trước và sau sửa chữa (tối đa 3 ảnh mỗi loại)
    before_image = models.ImageField(upload_to='repairs/before/', blank=True, null=True, help_text='Ảnh trước sửa chữa 1')
    before_image_2 = models.ImageField(upload_to='repairs/before/', blank=True, null=True, help_text='Ảnh trước sửa chữa 2')
    before_image_3 = models.ImageField(upload_to='repairs/before/', blank=True, null=True, help_text='Ảnh trước sửa chữa 3')
    after_image = models.ImageField(upload_to='repairs/after/', blank=True, null=True, help_text='Ảnh sau sửa chữa 1')
    after_image_2 = models.ImageField(upload_to='repairs/after/', blank=True, null=True, help_text='Ảnh sau sửa chữa 2')
    after_image_3 = models.ImageField(upload_to='repairs/after/', blank=True, null=True, help_text='Ảnh sau sửa chữa 3')
    
    # Trạng thái
    status = models.CharField(max_length=50, default='received', db_index=True, choices=STATUS_CHOICES)
    
    # Người xử lý (1 hoặc nhiều người) — pool đồng bộ từ phân công theo ngày
    assigned_to_ids = models.JSONField(
        default=list, 
        blank=True, 
        help_text='Danh sách ID người xử lý [1, 2, 3]'
    )
    leader = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='led_repairs',
        help_text='Người phụ trách (tuỳ chọn)',
    )
    
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='repairs_created')

    class Meta:
        db_table = 'repairs'
        indexes = [
            models.Index(fields=['equipment_id']),
            models.Index(fields=['serial_number']),
            models.Index(fields=['warranty_status']),
            models.Index(fields=['status']),
            models.Index(fields=['receive_date']),
            models.Index(fields=['expected_return_date']),
            models.Index(fields=['is_chargeable']),
            models.Index(fields=['linked_incident_id']),
            models.Index(fields=['linked_maintenance_id']),
            models.Index(fields=['created_at']),
            models.Index(fields=['status', 'receive_date'], name='repairs_status_receive_idx'),
            models.Index(fields=['status', 'warranty_status'], name='repairs_status_warranty_idx'),
            models.Index(fields=['created_by_id'], name='repairs_created_by_idx'),
            models.Index(fields=['leader_id'], name='repairs_leader_idx'),
        ]
        ordering = ['-receive_date', '-created_at']

    def __str__(self):
        return f"Sửa chữa #{self.id} - {self.equipment.name if self.equipment else 'N/A'}"
    
    def calculate_warranty_status(self):
        """Tự động tính trạng thái bảo hành dựa trên ngày bắt đầu và thời hạn"""
        if not self.warranty_start_date or not self.warranty_period_months:
            return 'unknown'
        
        from dateutil.relativedelta import relativedelta
        from django.utils import timezone
        
        warranty_end_date = self.warranty_start_date + relativedelta(months=self.warranty_period_months)
        today = timezone.now().date()
        
        if today <= warranty_end_date:
            return 'in_warranty'
        else:
            return 'out_of_warranty'
    
    def save(self, *args, **kwargs):
        # Tự động cập nhật thông tin từ Equipment nếu chưa có
        if self.equipment:
            if not self.model and self.equipment.model:
                self.model = self.equipment.model
            if not self.serial_number and self.equipment.serial_number:
                self.serial_number = self.equipment.serial_number
        if self.equipment_asset:
            if not self.model and self.equipment_asset.model:
                self.model = self.equipment_asset.model
            if not self.serial_number and self.equipment_asset.serial_number:
                self.serial_number = self.equipment_asset.serial_number
            if not self.equipment_name:
                self.equipment_name = self.equipment_asset.name
        
        # Tự động tính trạng thái bảo hành nếu có đủ thông tin
        if self.warranty_status == 'unknown' and self.warranty_start_date and self.warranty_period_months:
            self.warranty_status = self.calculate_warranty_status()
        
        super().save(*args, **kwargs)


# =====================================================
# REPAIR DAILY STAFFING – Phân công NV theo ngày (Sửa chữa)
# =====================================================
class RepairDailyStaffing(models.Model):
    SHIFT_FULL = 'full'
    SHIFT_AM = 'am'
    SHIFT_PM = 'pm'
    SHIFT_CHOICES = [
        (SHIFT_FULL, 'Full'),
        (SHIFT_AM, 'Sáng'),
        (SHIFT_PM, 'Chiều'),
    ]

    repair = models.ForeignKey(
        Repair,
        on_delete=models.CASCADE,
        related_name='daily_staffing',
    )
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='repair_daily_staffing',
    )
    work_date = models.DateField(db_index=True, help_text='Ngày làm việc trên phiếu sửa chữa')
    shift = models.CharField(
        max_length=8,
        choices=SHIFT_CHOICES,
        default=SHIFT_FULL,
        db_index=True,
        help_text='Ca làm: full=1.0, am/pm=0.5',
    )
    notes = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_repair_daily_staffing',
    )

    class Meta:
        db_table = 'repair_daily_staffing'
        unique_together = [['repair', 'user', 'work_date']]
        indexes = [
            models.Index(fields=['repair_id', 'work_date'], name='rp_daily_repair_date_idx'),
            models.Index(fields=['user_id', 'work_date'], name='rp_daily_user_date_idx'),
            models.Index(fields=['repair_id', 'user_id'], name='rp_daily_repair_user_idx'),
        ]
        ordering = ['work_date', 'user_id']

    def __str__(self):
        return f"SC#{self.repair_id} - {self.user.full_name} @ {self.work_date}"


# =====================================================
# EQUIPMENT MOVEMENT – Phiếu mượn / trả / điều động vật tư
# =====================================================
class EquipmentMovement(models.Model):
    MOVEMENT_CHECKOUT = 'checkout'
    MOVEMENT_CHECKIN = 'checkin'
    MOVEMENT_TRANSFER = 'transfer'
    MOVEMENT_ADJUST = 'adjust'
    MOVEMENT_TYPE_CHOICES = [
        (MOVEMENT_CHECKOUT, 'Xuất kho'),
        (MOVEMENT_CHECKIN, 'Trả kho'),
        (MOVEMENT_TRANSFER, 'Điều động'),
        (MOVEMENT_ADJUST, 'Điều chỉnh'),
    ]

    WORK_CONTEXT_AD_HOC = 'ad_hoc'
    WORK_CONTEXT_PROJECT_TASK = 'project_task'
    WORK_CONTEXT_PERSONNEL_TASK = 'personnel_task'
    WORK_CONTEXT_CONSTRUCTION = 'construction_work'
    WORK_CONTEXT_REPAIR = 'repair'
    WORK_CONTEXT_CHOICES = [
        (WORK_CONTEXT_AD_HOC, 'Độc lập'),
        (WORK_CONTEXT_PROJECT_TASK, 'Công việc dự án'),
        (WORK_CONTEXT_PERSONNEL_TASK, 'Công việc bảo trì/sự cố'),
        (WORK_CONTEXT_CONSTRUCTION, 'Công việc thi công'),
        (WORK_CONTEXT_REPAIR, 'Sửa chữa'),
    ]

    CONDITION_CHOICES = [
        ('good', 'Tốt'),
        ('fair', 'Khá'),
        ('damaged', 'Hư hỏng'),
    ]

    STATUS_OPEN = 'open'
    STATUS_CLOSED = 'closed'
    STATUS_CANCELLED = 'cancelled'
    STATUS_CHOICES = [
        (STATUS_OPEN, 'Đang mượn'),
        (STATUS_CLOSED, 'Đã trả'),
        (STATUS_CANCELLED, 'Đã hủy'),
    ]

    DEST_PROJECT = 'project'
    DEST_MAINTENANCE = 'maintenance'
    DEST_INCIDENT = 'incident'
    DEST_CONSTRUCTION = 'construction'
    DEST_REPAIR = 'repair'
    DEST_PERSONAL = 'personal'
    DESTINATION_TYPE_CHOICES = [
        (DEST_PROJECT, 'Dự án'),
        (DEST_MAINTENANCE, 'Công trình bảo trì'),
        (DEST_INCIDENT, 'Công việc sự cố'),
        (DEST_CONSTRUCTION, 'Công việc thi công'),
        (DEST_REPAIR, 'Sửa chữa'),
        (DEST_PERSONAL, 'Cá nhân'),
    ]

    code = models.CharField(max_length=50, unique=True, db_index=True)
    slip_code = models.CharField(
        max_length=50,
        blank=True,
        default='',
        db_index=True,
        help_text='Số phiếu mượn (PM): cùng loại xuất + người mượn + ngày mượn',
    )
    return_slip_code = models.CharField(
        max_length=50,
        blank=True,
        default='',
        db_index=True,
        help_text='Số phiếu trả (PT): cùng người trả + ngày trả — tách biệt phiếu mượn',
    )
    movement_type = models.CharField(max_length=20, choices=MOVEMENT_TYPE_CHOICES, default=MOVEMENT_CHECKOUT)
    asset = models.ForeignKey(EquipmentAsset, on_delete=models.CASCADE, related_name='movements')

    destination_type = models.CharField(
        max_length=20, choices=DESTINATION_TYPE_CHOICES, blank=True, null=True
    )
    project = models.ForeignKey(
        Project, on_delete=models.SET_NULL, null=True, blank=True, related_name='equipment_movements'
    )
    building = models.ForeignKey(
        Building, on_delete=models.SET_NULL, null=True, blank=True, related_name='equipment_movements'
    )
    personnel_task = models.ForeignKey(
        'PersonnelTask', on_delete=models.SET_NULL, null=True, blank=True, related_name='equipment_movements'
    )
    project_task = models.ForeignKey(
        'ProjectTask', on_delete=models.SET_NULL, null=True, blank=True, related_name='equipment_movements'
    )
    construction_work = models.ForeignKey(
        'ConstructionWork', on_delete=models.SET_NULL, null=True, blank=True, related_name='equipment_movements'
    )
    target_repair = models.ForeignKey(
        Repair,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='warehouse_checkouts',
        help_text='Phiếu sửa chữa đang thực hiện khi xuất kho loại Sửa chữa',
    )

    work_context_type = models.CharField(
        max_length=30, choices=WORK_CONTEXT_CHOICES, default=WORK_CONTEXT_AD_HOC, db_index=True
    )
    work_context_id = models.PositiveIntegerField(null=True, blank=True)
    region_snapshot = models.CharField(max_length=100, blank=True, null=True)
    maintenance_dot = models.PositiveIntegerField(null=True, blank=True, help_text='Số thứ tự đợt BT')
    purpose_label = models.CharField(max_length=255, blank=True, null=True)

    borrower = models.ForeignKey(
        User, on_delete=models.PROTECT, related_name='equipment_borrowed'
    )
    issued_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='equipment_issued'
    )
    received_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='equipment_received'
    )

    checkout_at = models.DateTimeField(db_index=True)
    expected_return_at = models.DateTimeField(null=True, blank=True, db_index=True)
    actual_return_at = models.DateTimeField(null=True, blank=True, db_index=True)

    condition_out = models.CharField(max_length=20, choices=CONDITION_CHOICES, default='good')
    condition_in = models.CharField(max_length=20, choices=CONDITION_CHOICES, blank=True, null=True)
    damage_flag = models.BooleanField(default=False, help_text='Hư hỏng chờ sửa khi trả')
    replace_flag = models.BooleanField(default=False, help_text='Hỏng cần thay thế khi trả')
    handover_notes_out = models.TextField(blank=True, null=True)
    handover_notes_in = models.TextField(blank=True, null=True)
    location_locked = models.BooleanField(
        default=False,
        help_text='Cố định tại công trình trên phiếu; không đi theo người giữ sang công trình khác',
    )

    linked_repair = models.ForeignKey(
        Repair, on_delete=models.SET_NULL, null=True, blank=True, related_name='source_movements'
    )
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_OPEN, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'equipment_movements'
        ordering = ['-checkout_at', '-id']
        indexes = [
            models.Index(fields=['status', 'expected_return_at']),
            models.Index(fields=['asset', 'status']),
            models.Index(fields=['borrower']),
            models.Index(fields=['project']),
            models.Index(fields=['building']),
            models.Index(fields=['work_context_type', 'work_context_id'], name='eq_mov_work_ctx_idx'),
            models.Index(fields=['slip_code', 'borrower'], name='eq_mov_slip_borrower_idx'),
            models.Index(fields=['return_slip_code', 'borrower'], name='eq_mov_ret_slip_brw_idx'),
        ]

    def __str__(self):
        return f"{self.slip_code or self.code} – {self.asset_id}"

    @property
    def is_overdue(self):
        if self.status != self.STATUS_OPEN or not self.expected_return_at:
            return False
        return timezone.now() > self.expected_return_at


class EquipmentMovementEvent(models.Model):
    """Nhật ký một phiếu mượn: xuất, chuyển, gia hạn, cố định, nhận trả — để tra soát và in phiếu."""

    KIND_CHECKOUT = 'checkout'
    KIND_TRANSFER = 'transfer'
    KIND_EXTEND = 'extend'
    KIND_LOCK = 'lock'
    KIND_UNLOCK = 'unlock'
    KIND_CHECKIN = 'checkin'
    KIND_WORK_DONE = 'work_done'
    KIND_CHOICES = [
        (KIND_CHECKOUT, 'Xuất kho'),
        (KIND_TRANSFER, 'Chuyển'),
        (KIND_EXTEND, 'Gia hạn'),
        (KIND_LOCK, 'Cố định tại công trình'),
        (KIND_UNLOCK, 'Bỏ cố định'),
        (KIND_CHECKIN, 'Nhận trả'),
        (KIND_WORK_DONE, 'Việc đã xong'),
    ]

    movement = models.ForeignKey(EquipmentMovement, on_delete=models.CASCADE, related_name='events')
    kind = models.CharField(max_length=20, choices=KIND_CHOICES, db_index=True)
    actor = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='equipment_movement_events',
    )
    note = models.TextField(blank=True, default='')
    data = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'equipment_movement_events'
        ordering = ['created_at', 'id']

    def __str__(self):
        return f'{self.movement_id} {self.kind}'


class WarehouseSettings(models.Model):
    """Cài đặt kho (singleton pk=1). Nhắc trả chạy cùng giờ gửi việc của bot Telegram."""

    reminder_enabled = models.BooleanField(
        default=False,
        help_text='Mỗi ngày nhắc qua Telegram người mượn có thiết bị quá hạn / việc đã xong',
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'warehouse_settings'

    def __str__(self):
        return 'Cài đặt kho'


# =====================================================
# CONSTRUCTION WORK – Công việc thi công
# =====================================================
class ConstructionWork(models.Model):
    STATUS_CHOICES = [
        ('pending', 'Chờ thực hiện'),
        ('in_progress', 'Đang làm'),
        ('completed', 'Hoàn thành'),
        ('cancelled', 'Đã hủy'),
    ]

    name = models.CharField(max_length=255, db_index=True, help_text='Tên công việc')
    building_name = models.CharField(max_length=255, help_text='Tên công trình (nhập tay)')
    system = models.CharField(max_length=255, blank=True, null=True, help_text='Hệ thống (nhập tay)')
    address = models.CharField(max_length=500, blank=True, null=True, help_text='Địa chỉ công trình')
    contact_person = models.CharField(max_length=255, blank=True, null=True, help_text='Người liên hệ')
    contact_phone = models.CharField(max_length=50, blank=True, null=True, help_text='Số điện thoại liên hệ')

    leader = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='led_construction_works', help_text='Người phụ trách')
    employee = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='assigned_construction_works', help_text='Nhân viên thực hiện (backward compatibility)')
    # Danh sách nhân viên (JSON: [1, 2, 3] hoặc [{"id": 1, "name": "..."}, ...])
    employee_ids = models.JSONField(default=list, blank=True, help_text='Danh sách ID nhân viên thực hiện')
    
    start_date = models.DateTimeField(null=True, blank=True, help_text='Ngày giờ bắt đầu (mặc định 8:00)')
    end_date = models.DateTimeField(null=True, blank=True, help_text='Ngày giờ kết thúc (mặc định 17:00)')
    overtime_dates = models.JSONField(
        default=list,
        blank=True,
        help_text='Danh sách ngày Chủ nhật làm việc ngoài giờ, ví dụ: ["2026-07-05"]'
    )
    overtime_date_notes = models.JSONField(
        default=dict,
        blank=True,
        help_text='Ghi chú ngoài giờ theo ngày (key YYYY-MM-DD, value text)'
    )
    excluded_dates = models.JSONField(
        default=list,
        blank=True,
        help_text='Danh sách ngày tạm ngưng (không hiển thị Lịch công tác), ví dụ: ["2026-07-06"]'
    )
    excluded_date_notes = models.JSONField(
        default=dict,
        blank=True,
        help_text='Ghi chú tạm ngưng theo ngày (key YYYY-MM-DD, value text)'
    )

    status = models.CharField(max_length=50, default='pending', db_index=True, choices=STATUS_CHOICES)
    description = models.TextField(blank=True, null=True)

    # Chuyển đổi sang công trình bảo hành
    converted_to_warranty = models.BooleanField(
        default=False,
        help_text='Đã chuyển sang công trình bảo hành',
    )
    warranty_project_id = models.IntegerField(
        null=True,
        blank=True,
        db_index=True,
        help_text='ID của WarrantyProject sau khi chuyển đổi',
    )

    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_construction_works',
        help_text='Người tạo hạng mục',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'construction_works'
        indexes = [
            models.Index(fields=['status']),
            models.Index(fields=['start_date']),
            models.Index(fields=['status', 'start_date'], name='constr_work_status_start_idx'),
            models.Index(fields=['building_name'], name='constr_work_building_idx'),
        ]
        ordering = ['-created_at']

    def __str__(self):
        return self.name


class ConstructionWorkProgress(models.Model):
    """% tiến độ Hạng mục nhỏ theo ngày (services/construction_progress.py, người dùng chốt 2026-12-09).

    Một dòng = một hạng mục × một ngày: % đầu ngày → % cuối ngày; % hiện tại = dòng mới nhất.
    Bảng riêng (không thêm cột vào construction_works mà worker đọc); đọc qua table_ready().
    """

    work = models.ForeignKey(ConstructionWork, on_delete=models.CASCADE, related_name='progress_logs')
    work_date = models.DateField(db_index=True)
    progress_before = models.IntegerField(null=True, blank=True)
    progress_after = models.IntegerField(default=0)
    updated_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'construction_work_progress'
        unique_together = ('work', 'work_date')
        ordering = ['-work_date']

    def __str__(self):
        return f'{self.work_id} {self.work_date}: {self.progress_after}%'


# =====================================================
# CONSTRUCTION WORK FILE – Tài liệu đính kèm Hạng mục nhỏ
# =====================================================
class ConstructionWorkFile(models.Model):
    construction_work = models.ForeignKey(
        ConstructionWork, on_delete=models.CASCADE, related_name='files'
    )
    name = models.CharField(max_length=255, help_text='Tên file')
    file = models.FileField(upload_to='construction_work_files/%Y/%m/', max_length=500)
    uploaded_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='uploaded_construction_work_files',
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'construction_work_files'
        indexes = [
            models.Index(fields=['construction_work_id'], name='cw_file_work_idx'),
        ]
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.construction_work.name} - {self.name}"


# =====================================================
# RESOURCE BRAND – Thư viện hãng theo hệ thống
# =====================================================
class ResourceBrand(models.Model):
    system_type = models.ForeignKey(
        SystemType, on_delete=models.CASCADE, related_name='resource_brands',
    )
    name = models.CharField(max_length=120)

    class Meta:
        db_table = 'resource_brands'
        ordering = ['name']
        constraints = [
            models.UniqueConstraint(
                fields=['system_type', 'name'],
                name='res_brand_system_name_uniq',
            ),
        ]

    def __str__(self):
        return self.name


# =====================================================
# RESOURCE FILE – Tài liệu theo hệ thống / hãng hoặc công trình
# =====================================================
class ResourceFile(models.Model):
    CATEGORY_CHOICES = [
        ('operation', 'Hướng dẫn vận hành'),
        ('technical', 'Tài liệu theo công trình'),
        ('system_info', 'Tài liệu hệ thống'),
    ]
    BRAND_CATEGORIES = ('operation', 'system_info')

    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES, db_index=True)
    building = models.ForeignKey(
        Building,
        on_delete=models.CASCADE,
        related_name='resource_files',
        null=True,
        blank=True,
    )
    system_type = models.ForeignKey(SystemType, on_delete=models.CASCADE, related_name='resource_files')
    brand = models.ForeignKey(
        ResourceBrand,
        on_delete=models.PROTECT,
        related_name='files',
        null=True,
        blank=True,
    )
    site_name = models.CharField(
        max_length=255,
        blank=True,
        default='',
        help_text='Tên công trình khi chưa có trong cây danh mục (Dự án / Hạng mục nhỏ)',
    )
    name = models.CharField(max_length=255, help_text='Tên tài liệu')
    file = models.FileField(upload_to='resource_files/%Y/%m/', max_length=500)
    file_size = models.PositiveIntegerField(default=0)
    notes = models.TextField(blank=True, default='')
    search_text = models.TextField(blank=True, default='')
    uploaded_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='uploaded_resource_files',
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'resource_files'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['category', 'system_type'], name='res_file_cat_system_idx'),
            models.Index(fields=['category', 'brand'], name='res_file_cat_brand_idx'),
        ]

    def __str__(self):
        return self.name

    def refresh_search_text(self):
        from .text_fold import fold_text

        brand_name = ''
        system_name = ''
        building_name = ''
        if self.brand_id:
            brand_name = getattr(self.brand, 'name', '') or ''
        if self.system_type_id:
            system_name = getattr(self.system_type, 'name', '') or ''
        if self.building_id:
            building_name = getattr(self.building, 'name', '') or ''
        elif self.site_name:
            building_name = self.site_name
        filename = ''
        if self.file:
            filename = self.file.name or ''
        self.search_text = fold_text(' '.join([
            self.name, self.notes, brand_name, system_name, building_name, filename,
        ]))[:4000]

    def save(self, *args, **kwargs):
        self.refresh_search_text()
        super().save(*args, **kwargs)


# =====================================================
# RESOURCE DOC INDEX – Nội dung tài liệu cho Trợ lý tra cứu (services/resource_index)
# =====================================================
class ResourceDocIndex(models.Model):
    """Trạng thái đọc nội dung của một tài liệu Tài nguyên (một dòng / file).

    Job `resource_index` (backup-cron) trích chữ theo trang — PDF có lớp chữ đọc thẳng, trang scan / ảnh
    OCR bằng Tesseract — rồi cắt thành ResourceDocChunk. PDF dài đọc dần qua nhiều vòng (`next_page`).
    Bảng riêng, không thêm cột vào resource_files; đọc qua `resource_index.tables_ready()`.
    """

    STATUS_PENDING = 'pending'
    STATUS_INDEXING = 'indexing'
    STATUS_READY = 'ready'
    STATUS_EMPTY = 'empty'
    STATUS_FAILED = 'failed'
    STATUS_SKIPPED = 'skipped'
    STATUS_CHOICES = [
        (STATUS_PENDING, 'Chờ đọc'),
        (STATUS_INDEXING, 'Đang đọc'),
        (STATUS_READY, 'Đã đọc'),
        (STATUS_EMPTY, 'Không có chữ'),
        (STATUS_FAILED, 'Lỗi'),
        (STATUS_SKIPPED, 'Không hỗ trợ'),
    ]

    resource_file = models.OneToOneField(
        ResourceFile, on_delete=models.CASCADE, related_name='doc_index',
    )
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=STATUS_PENDING, db_index=True)
    page_count = models.PositiveIntegerField(default=0)
    next_page = models.PositiveIntegerField(default=1, help_text='PDF: trang đọc tiếp ở vòng sau')
    ocr_pages = models.PositiveIntegerField(default=0)
    chunk_count = models.PositiveIntegerField(default=0)
    char_count = models.PositiveIntegerField(default=0)
    attempts = models.PositiveSmallIntegerField(default=0)
    last_attempt_at = models.DateTimeField(null=True, blank=True)
    error = models.TextField(blank=True, default='')
    indexed_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'resource_doc_index'

    def __str__(self):
        return f'{self.resource_file_id}: {self.status}'


class ResourceDocChunk(models.Model):
    """Một đoạn chữ của tài liệu (≈ 1.000 ký tự, không vượt trang) — đơn vị Trợ lý tìm và trích dẫn."""

    resource_file = models.ForeignKey(ResourceFile, on_delete=models.CASCADE, related_name='doc_chunks')
    category = models.CharField(max_length=20, db_index=True)
    seq = models.PositiveIntegerField(default=0)
    page = models.PositiveIntegerField(null=True, blank=True, help_text='PDF / ảnh: số trang; Word / Excel: trống')
    section = models.CharField(max_length=255, blank=True, default='', help_text='Tiêu đề mục / tên sheet')
    text = models.TextField()
    folded = models.TextField(blank=True, default='', help_text='fold_text(text) — tìm không dấu')
    embedding = models.BinaryField(null=True, blank=True, help_text='Vector float32 (bước tìm theo nghĩa)')
    embed_model = models.CharField(max_length=80, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'resource_doc_chunks'
        ordering = ['resource_file_id', 'seq']
        indexes = [
            models.Index(fields=['resource_file', 'seq'], name='res_chunk_file_seq_idx'),
        ]

    def __str__(self):
        return f'{self.resource_file_id}#{self.seq}'


# =====================================================
# SYSTEM DEVICE CONFIG – Thông tin đăng nhập thiết bị theo công trình / hệ thống
# =====================================================
class SystemDeviceConfig(models.Model):
    building = models.ForeignKey(
        Building,
        on_delete=models.CASCADE,
        related_name='system_device_configs',
        null=True,
        blank=True,
    )
    site_name = models.CharField(
        max_length=255,
        blank=True,
        default='',
        help_text='Tên công trình khi chưa có trong cây danh mục',
    )
    system_type = models.ForeignKey(
        SystemType,
        on_delete=models.CASCADE,
        related_name='system_device_configs',
    )
    device_name = models.CharField(max_length=255)
    host = models.CharField(max_length=255, help_text='IP hoặc tên miền')
    port = models.PositiveIntegerField(null=True, blank=True)
    username = models.CharField(max_length=255)
    note = models.TextField(blank=True, default='')
    password_encrypted = models.TextField(blank=True, default='')
    search_text = models.TextField(blank=True, default='')
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='system_device_configs_created',
    )
    updated_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='system_device_configs_updated',
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'system_device_configs'
        ordering = ['device_name', 'id']
        indexes = [
            models.Index(fields=['system_type'], name='syscfg_system_idx'),
            models.Index(fields=['building'], name='syscfg_building_idx'),
        ]

    def __str__(self):
        return self.device_name

    def display_site(self):
        if self.building_id:
            building = getattr(self, 'building', None)
            name = getattr(building, 'name', '') if building is not None else ''
            if name:
                return name
            return Building.objects.filter(pk=self.building_id).values_list('name', flat=True).first() or ''
        return self.site_name or ''

    def refresh_search_text(self):
        from .text_fold import fold_text

        system_name = ''
        if self.system_type_id:
            system = getattr(self, 'system_type', None)
            system_name = getattr(system, 'name', '') if system is not None else ''
            if not system_name:
                system_name = SystemType.objects.filter(pk=self.system_type_id).values_list('name', flat=True).first() or ''
        port = '' if self.port is None else str(self.port)
        self.search_text = fold_text(' '.join([
            self.display_site(),
            system_name,
            self.device_name or '',
            self.host or '',
            port,
            self.username or '',
            self.note or '',
        ]))[:4000]

    def save(self, *args, **kwargs):
        self.refresh_search_text()
        super().save(*args, **kwargs)


# =====================================================
# WARRANTY PROJECT – Công trình bảo hành (độc lập)
# =====================================================
class WarrantyProject(models.Model):
    """
    Công trình bảo hành – lưu thông tin cơ bản và khoảng thời gian bảo hành.
    Có thể được tạo thủ công hoặc chuyển từ dự án (source_project_id).
    """
    # Preset gợi ý phía UI; DB cho phép số tháng tùy ý trong khoảng min–max.
    WARRANTY_MONTH_PRESETS = [6, 12, 18, 24, 30, 36]
    WARRANTY_MONTHS_MIN = 1
    WARRANTY_MONTHS_MAX = 120

    code = models.CharField(max_length=100, unique=True, db_index=True, help_text='Mã công trình')
    name = models.CharField(max_length=255, db_index=True, help_text='Tên công trình')
    address = models.TextField(blank=True, null=True, help_text='Địa chỉ công trình')
    contact_person = models.CharField(max_length=255, blank=True, null=True, help_text='Người liên hệ')
    contact_phone = models.CharField(max_length=50, blank=True, null=True, help_text='Số điện thoại liên hệ')
    content = models.TextField(blank=True, null=True, help_text='Nội dung bảo hành')
    # Trường hệ thống (tùy chọn) để tương thích với logic chung, tránh lỗi khi có dữ liệu system được gửi lên
    system = models.CharField(max_length=255, blank=True, null=True, help_text='Hệ thống (tùy chọn, không bắt buộc)')

    warranty_months = models.PositiveIntegerField(
        validators=[
            MinValueValidator(WARRANTY_MONTHS_MIN),
            MaxValueValidator(WARRANTY_MONTHS_MAX),
        ],
        help_text='Thời gian bảo hành (tháng)',
    )
    start_date = models.DateField(db_index=True, help_text='Ngày bắt đầu bảo hành')
    end_date = models.DateField(db_index=True, help_text='Ngày kết thúc bảo hành')
    source_project_id = models.IntegerField(
        null=True,
        blank=True,
        db_index=True,
        help_text='ID dự án nguồn (nếu chuyển từ Quản lý dự án)',
    )
    source_construction_work_id = models.IntegerField(
        null=True,
        blank=True,
        db_index=True,
        help_text='ID công việc thi công nguồn (nếu chuyển từ Điều phối công việc)',
    )
    leader = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='led_warranty_projects',
        help_text='Người phụ trách',
    )
    executor_ids = models.JSONField(
        default=list,
        blank=True,
        help_text='Danh sách ID người thực hiện',
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'warranty_projects'
        indexes = [
            models.Index(fields=['code']),
            models.Index(fields=['name']),
            models.Index(fields=['start_date', 'end_date']),
            models.Index(fields=['leader_id'], name='warranty_leader_idx'),
        ]
        ordering = ['-start_date', '-created_at']

    def __str__(self):
        return f"{self.code} - {self.name}"


# =====================================================
# CONSTRUCTION WORK ASSIGNMENT – Phân công nhân viên cho công việc thi công
# =====================================================
class ConstructionWorkAssignment(models.Model):
    construction_work = models.ForeignKey(ConstructionWork, on_delete=models.CASCADE, related_name='assignments')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='construction_work_assignments')
    
    assigned_at = models.DateTimeField(auto_now_add=True)
    status = models.CharField(max_length=50, default='active', db_index=True)

    class Meta:
        db_table = 'construction_work_assignments'
        unique_together = [['construction_work', 'user']]
        indexes = [
            models.Index(fields=['construction_work_id']),
            models.Index(fields=['user_id']),
            models.Index(fields=['status']),
        ]

    def __str__(self):
        return f"{self.construction_work.name} - {self.user.full_name}"


# =====================================================
# CONSTRUCTION WORK DAILY STAFFING – Phân công NV theo ngày (Hạng mục nhỏ)
# =====================================================
class ConstructionWorkDailyStaffing(models.Model):
    SHIFT_FULL = 'full'
    SHIFT_AM = 'am'
    SHIFT_PM = 'pm'
    SHIFT_CHOICES = [
        (SHIFT_FULL, 'Full'),
        (SHIFT_AM, 'Sáng'),
        (SHIFT_PM, 'Chiều'),
    ]

    construction_work = models.ForeignKey(
        ConstructionWork,
        on_delete=models.CASCADE,
        related_name='daily_staffing',
    )
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='construction_work_daily_staffing',
    )
    work_date = models.DateField(db_index=True, help_text='Ngày làm việc trên hạng mục nhỏ')
    shift = models.CharField(
        max_length=8,
        choices=SHIFT_CHOICES,
        default=SHIFT_FULL,
        db_index=True,
        help_text='Ca làm: full=1.0, am/pm=0.5',
    )
    notes = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_construction_work_daily_staffing',
    )

    class Meta:
        db_table = 'construction_work_daily_staffing'
        unique_together = [['construction_work', 'user', 'work_date']]
        indexes = [
            models.Index(fields=['construction_work_id', 'work_date'], name='cw_daily_work_date_idx'),
            models.Index(fields=['user_id', 'work_date'], name='cw_daily_user_date_idx'),
            models.Index(fields=['construction_work_id', 'user_id'], name='cw_daily_work_user_idx'),
        ]
        ordering = ['work_date', 'user_id']

    def __str__(self):
        return f"CW#{self.construction_work_id} - {self.user.full_name} @ {self.work_date}"


# =====================================================
# BACKUP - Sao lưu dữ liệu hệ thống
# =====================================================
class Backup(models.Model):
    STATUS_CHOICES = [
        ('in_progress', 'Đang xử lý'),
        ('completed', 'Hoàn thành'),
        ('failed', 'Thất bại'),
    ]
    
    filename = models.CharField(max_length=255, blank=True, null=True)
    file_path = models.CharField(max_length=500, blank=True, null=True)
    file_size = models.BigIntegerField(default=0, help_text='Kích thước file (bytes)')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='in_progress')
    description = models.TextField(blank=True, null=True)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='backups_created')
    schedule = models.ForeignKey(
        'BackupSchedule',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='backups',
        help_text='Lịch backup tạo bản ghi này (null = backup thủ công)',
    )
    DRIVE_PENDING = 'pending'
    DRIVE_UPLOADED = 'uploaded'
    DRIVE_FAILED = 'failed'
    DRIVE_REMOVED = 'removed'
    DRIVE_STATUS_CHOICES = [
        ('', 'Chưa đẩy'),
        (DRIVE_PENDING, 'Chờ đẩy'),
        (DRIVE_UPLOADED, 'Đã lên Drive'),
        (DRIVE_FAILED, 'Lỗi đẩy'),
        (DRIVE_REMOVED, 'Đã xóa trên Drive'),
    ]
    drive_status = models.CharField(max_length=20, blank=True, default='', choices=DRIVE_STATUS_CHOICES, db_index=True)
    drive_file_id = models.CharField(max_length=128, blank=True, default='')
    drive_uploaded_at = models.DateTimeField(null=True, blank=True)
    drive_attempts = models.PositiveSmallIntegerField(default=0)
    drive_last_attempt_at = models.DateTimeField(null=True, blank=True)
    drive_error = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        db_table = 'backups'
        indexes = [
            models.Index(fields=['status']),
            models.Index(fields=['created_at']),
        ]
        ordering = ['-created_at']
    
    def __str__(self):
        return self.filename or f'backup_{self.id}'


# =====================================================
# BACKUP SCHEDULE - Lịch backup tự động
# =====================================================
class BackupSchedule(models.Model):
    FREQUENCY_CHOICES = [
        ('daily', 'Hàng ngày'),
        ('weekly', 'Hàng tuần'),
        ('monthly', 'Hàng tháng'),
    ]
    
    WEEKDAY_CHOICES = [
        (0, 'Thứ Hai'),
        (1, 'Thứ Ba'),
        (2, 'Thứ Tư'),
        (3, 'Thứ Năm'),
        (4, 'Thứ Sáu'),
        (5, 'Thứ Bảy'),
        (6, 'Chủ Nhật'),
    ]
    
    name = models.CharField(max_length=255, help_text='Tên lịch backup')
    frequency = models.CharField(max_length=20, choices=FREQUENCY_CHOICES, default='daily', help_text='Tần suất backup')
    time = models.TimeField(help_text='Thời gian chạy backup (HH:MM)')
    day_of_week = models.IntegerField(choices=WEEKDAY_CHOICES, null=True, blank=True, help_text='Ngày trong tuần (chỉ dùng cho weekly)')
    days_of_week = models.JSONField(
        default=list,
        blank=True,
        help_text='Các ngày trong tuần chạy backup [0=Th2 … 6=CN]. Ưu tiên hơn day_of_week.',
    )
    day_of_month = models.IntegerField(null=True, blank=True, help_text='Ngày trong tháng (1-31, chỉ dùng cho monthly)')
    is_active = models.BooleanField(default=True, help_text='Kích hoạt lịch backup')
    max_backups = models.IntegerField(default=30, help_text='Số lượng backup tối đa được giữ lại (0 = không giới hạn)')
    storage_path = models.CharField(max_length=500, blank=True, null=True, help_text='Đường dẫn lưu trữ backup (để trống sẽ dùng thư mục mặc định)')
    description = models.TextField(blank=True, null=True, help_text='Mô tả')
    last_run = models.DateTimeField(null=True, blank=True, help_text='Lần chạy cuối cùng')
    next_run = models.DateTimeField(null=True, blank=True, help_text='Lần chạy tiếp theo')
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='backup_schedules_created')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        db_table = 'backup_schedules'
        indexes = [
            models.Index(fields=['is_active']),
            models.Index(fields=['frequency']),
            models.Index(fields=['next_run']),
        ]
        ordering = ['name']
    
    def __str__(self):
        return f"{self.name} ({self.get_frequency_display()})"


# =====================================================
# ADMIN ACTIVITY EVENT – Thông báo hoạt động cho Quản trị viên
# =====================================================
ADMIN_ACTIVITY_RETENTION_DAYS = 7
ADMIN_ACTIVITY_MAX_ROWS = 2000


class AdminActivityEvent(models.Model):
    EVENT_TYPE_CHOICES = [
        ('project_created', 'Tạo dự án'),
        ('project_status_changed', 'Đổi trạng thái dự án'),
        ('project_phase_status_changed', 'Đổi trạng thái giai đoạn'),
        ('project_item_status_changed', 'Đổi trạng thái hạng mục'),
        ('project_task_status_changed', 'Đổi trạng thái task dự án'),
        ('maintenance_created', 'Tạo công việc định kỳ'),
        ('maintenance_status_changed', 'Đổi trạng thái công việc định kỳ'),
        ('incident_created', 'Tạo công việc đột xuất'),
        ('incident_status_changed', 'Đổi trạng thái công việc đột xuất'),
        ('construction_created', 'Tạo công việc thi công'),
        ('construction_status_changed', 'Đổi trạng thái công việc thi công'),
        ('user_login', 'Đăng nhập hệ thống'),
        ('work_photo_uploaded', 'Người phụ trách tải ảnh'),
        ('work_completed', 'Người phụ trách xác nhận hoàn thành'),
        ('work_day_done', 'Người phụ trách xác nhận đã làm ngày này'),
    ]

    event_type = models.CharField(max_length=64, db_index=True, choices=EVENT_TYPE_CHOICES)
    actor = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='admin_activity_events',
    )
    actor_name = models.CharField(max_length=255, blank=True, default='')
    entity_type = models.CharField(max_length=64, blank=True, default='')
    entity_id = models.IntegerField(null=True, blank=True, db_index=True)
    entity_label = models.CharField(max_length=512, blank=True, default='')
    project_id = models.IntegerField(null=True, blank=True, db_index=True)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'admin_activity_events'
        ordering = ['id']
        indexes = [
            models.Index(fields=['created_at'], name='admin_activ_created_f45a24_idx'),
            models.Index(fields=['event_type', 'created_at'], name='admin_activ_event_t_8e5363_idx'),
        ]

    def __str__(self):
        return f'{self.event_type} #{self.id} by {self.actor_name or "?"}'


# =====================================================
# BELL EVENT – Chuông thông báo tạo task mới (mọi user)
# =====================================================
BELL_EVENT_RETENTION_DAYS = 7
BELL_EVENT_MAX_ROWS = 2000


class BellEvent(models.Model):
    EVENT_TYPE_CHOICES = [
        ('incident_created', 'Tạo sự cố'),
        ('repair_created', 'Tạo sửa chữa'),
        ('project_created', 'Tạo dự án'),
        ('construction_work_created', 'Tạo hạng mục nhỏ'),
        ('work_photo_uploaded', 'Người phụ trách tải ảnh'),
        ('work_completed', 'Người phụ trách xác nhận hoàn thành'),
        ('work_day_done', 'Người phụ trách xác nhận đã làm ngày này'),
    ]

    event_type = models.CharField(max_length=64, db_index=True, choices=EVENT_TYPE_CHOICES)
    actor = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='bell_events',
    )
    actor_name = models.CharField(max_length=255, blank=True, default='')
    entity_type = models.CharField(max_length=64, blank=True, default='')
    entity_id = models.IntegerField(null=True, blank=True, db_index=True)
    entity_label = models.CharField(max_length=512, blank=True, default='')
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'bell_events'
        ordering = ['id']
        indexes = [
            models.Index(fields=['created_at'], name='bell_events_created_idx'),
            models.Index(fields=['event_type', 'created_at'], name='bell_events_type_created_idx'),
        ]

    def __str__(self):
        return f'{self.event_type} #{self.id} by {self.actor_name or "?"}'


class WebPushSubscription(models.Model):
    """Thiết bị nhận thông báo đẩy (Web Push) của chuông — một trình duyệt / ứng dụng cài từ trình duyệt.

    Gửi qua services/web_push.py; bảng đọc qua `_tables_ready()` để worker chạy code mới
    trước khi migrate không lỗi.
    """

    CATEGORY_MINE = 'mine'
    CATEGORY_NEW = 'new'
    CATEGORY_DONE = 'done'
    CATEGORY_UPDATES = 'updates'
    CATEGORY_CHOICES = [
        (CATEGORY_MINE, 'Việc giao cho tôi'),
        (CATEGORY_NEW, 'Phiếu mới / giao việc'),
        (CATEGORY_DONE, 'Hoàn thành công việc'),
        (CATEGORY_UPDATES, 'Cập nhật của người phụ trách'),
    ]
    DEFAULT_CATEGORIES = [CATEGORY_MINE, CATEGORY_NEW, CATEGORY_DONE]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='push_subscriptions')
    endpoint = models.TextField()
    endpoint_hash = models.CharField(max_length=64, unique=True)
    p256dh = models.CharField(max_length=200)
    auth = models.CharField(max_length=64)
    categories = models.JSONField(default=list, blank=True)
    label = models.CharField(max_length=200, blank=True, default='', help_text='Tên thiết bị / trình duyệt')
    failures = models.PositiveIntegerField(default=0)
    last_error = models.CharField(max_length=255, blank=True, default='')
    last_sent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'web_push_subscriptions'
        ordering = ['-updated_at']

    def __str__(self):
        return f'Push #{self.id} {self.user_id} {self.label}'


class WebPushSettings(models.Model):
    """Cài đặt thông báo đẩy (singleton pk=1) — Hệ thống → Cài đặt.

    Ai được nhận = ô «Thông báo đẩy» (module `web_push`) trên ma trận Vai trò. Đọc qua
    services/web_push.get_settings (có kiểm tra bảng).
    """

    enabled = models.BooleanField(default=True, help_text='Bật thông báo đẩy cho toàn hệ thống')
    default_categories = models.JSONField(default=list, blank=True, help_text='Nhóm tin bật sẵn khi bật trên thiết bị mới')
    contact = models.CharField(
        max_length=200, blank=True, default='',
        help_text='Email hoặc https:// liên hệ gửi kèm (VAPID subject) — Apple / Google dùng khi cần báo lỗi',
    )
    updated_by = models.CharField(max_length=150, blank=True, default='')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'web_push_settings'

    def __str__(self):
        return 'Cài đặt thông báo đẩy'


# =====================================================
# SYSTEM LOG – Ghi nhận log hệ thống (thao tác trên Task)
# =====================================================
class SystemLog(models.Model):
    ACTION_CHOICES = [
        ('create', 'Tạo mới'),
        ('update', 'Cập nhật'),
        ('delete', 'Xóa'),
    ]
    
    TASK_TYPE_CHOICES = [
        ('project_task', 'Công việc dự án (ProjectTask)'),
        ('personnel_task', 'Công việc nhân sự (PersonnelTask)'),
    ]
    
    action = models.CharField(max_length=50, db_index=True, choices=ACTION_CHOICES, help_text='Hành động')
    task_type = models.CharField(max_length=50, db_index=True, choices=TASK_TYPE_CHOICES, help_text='Loại task')
    task_id = models.IntegerField(db_index=True, help_text='ID của task')
    task_name = models.CharField(max_length=255, blank=True, null=True, help_text='Tên task')
    
    # Thông tin người thực hiện
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='system_logs', help_text='Người thực hiện')
    user_name = models.CharField(max_length=255, blank=True, null=True, help_text='Tên người thực hiện')
    
    # Thông tin thay đổi (JSON)
    changes = models.JSONField(default=dict, blank=True, help_text='Chi tiết thay đổi: {"field": {"old": "...", "new": "..."}}')
    old_data = models.JSONField(default=dict, blank=True, help_text='Dữ liệu cũ (trước khi thay đổi)')
    new_data = models.JSONField(default=dict, blank=True, help_text='Dữ liệu mới (sau khi thay đổi)')
    
    # Mô tả
    description = models.TextField(blank=True, null=True, help_text='Mô tả chi tiết')
    
    # IP và User Agent
    ip_address = models.GenericIPAddressField(null=True, blank=True, help_text='Địa chỉ IP')
    user_agent = models.TextField(blank=True, null=True, help_text='User Agent')
    
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    
    class Meta:
        db_table = 'system_logs'
        indexes = [
            models.Index(fields=['action']),
            models.Index(fields=['task_type', 'task_id']),
            models.Index(fields=['user_id']),
            models.Index(fields=['created_at']),
        ]
        ordering = ['-created_at']
    
    def __str__(self):
        return f"{self.get_action_display()} {self.get_task_type_display()} #{self.task_id} by {self.user_name or 'Unknown'}"


# =====================================================
# ACTIVITY LOG – Nhật ký hoạt động hệ thống (3 tháng)
# =====================================================

class ActivityLog(models.Model):
    ACTION_CHOICES = [
        ('login', 'Đăng nhập'),
        ('logout', 'Đăng xuất'),
        ('password_reset', 'Mật khẩu'),
        ('create', 'Tạo mới'),
        ('update', 'Cập nhật'),
        ('delete', 'Xóa'),
    ]
    MODULE_CHOICES = [
        ('auth', 'Xác thực'),
        ('projects', 'Dự án'),
        ('maintenance', 'Bảo trì'),
        ('warranty', 'Bảo hành'),
        ('repair', 'Sửa chữa'),
        ('incident', 'Sự cố'),
        ('equipment', 'Thiết bị'),
        ('users', 'Người dùng'),
        ('buildings', 'Công trình'),
        ('assignments', 'Phân công'),
        ('hr', 'Nhân sự'),
        ('materials', 'Công cụ - Dụng cụ'),
        ('construction', 'Hạng mục nhỏ'),
        ('resources', 'Tài nguyên'),
    ]

    timestamp = models.DateTimeField(auto_now_add=True, db_index=True)
    user = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='activity_logs',
    )
    user_display = models.CharField(max_length=255, blank=True, default='')
    action = models.CharField(max_length=20, choices=ACTION_CHOICES, db_index=True)
    module = models.CharField(max_length=50, choices=MODULE_CHOICES, db_index=True)
    module_display = models.CharField(max_length=100, blank=True, default='')
    object_id = models.CharField(max_length=50, blank=True, default='')
    object_name = models.CharField(max_length=500, blank=True, default='')
    description = models.TextField(blank=True, default='')
    ip_address = models.GenericIPAddressField(null=True, blank=True)

    RETENTION_DAYS = 90

    class Meta:
        db_table = 'activity_logs'
        ordering = ['-timestamp']
        indexes = [
            models.Index(fields=['timestamp']),
            models.Index(fields=['module', 'action']),
            models.Index(fields=['user_id', 'timestamp']),
        ]

    def __str__(self):
        return f'[{self.get_action_display()}] {self.module_display} — {self.user_display}'

    @classmethod
    def log(cls, action, module, object_name='', object_id='', description='',
            user=None, ip_address=None):
        """Tạo một bản ghi ActivityLog. Tự lấy user từ thread-local nếu không truyền."""
        import random
        if user is None:
            try:
                from app.middleware.current_user import get_current_user
                user = get_current_user()
            except Exception:
                pass

        module_display = dict(cls.MODULE_CHOICES).get(module, module)
        action_display = dict(cls.ACTION_CHOICES).get(action, action)
        user_display = ''
        if user:
            user_display = getattr(user, 'full_name', '') or getattr(user, 'username', '') or str(user)

        if not description:
            description = f'{action_display} {module_display}: {object_name}' if object_name else f'{action_display} {module_display}'

        record = cls(
            user=user,
            user_display=user_display,
            action=action,
            module=module,
            module_display=module_display,
            object_id=str(object_id) if object_id else '',
            object_name=object_name,
            description=description,
            ip_address=ip_address,
        )
        record.save()

        # Xóa record cũ hơn 90 ngày (xác suất 2% mỗi lần ghi để tránh overhead)
        if random.random() < 0.02:
            cls.prune_old_records()

        return record

    @classmethod
    def prune_old_records(cls):
        from django.utils import timezone
        from datetime import timedelta
        cutoff = timezone.now() - timedelta(days=cls.RETENTION_DAYS)
        try:
            cls.objects.filter(timestamp__lt=cutoff).delete()
        except Exception:
            pass


# =====================================================
# HR MODULE – Quản lý Nhân sự
# =====================================================

class Timesheet(models.Model):
    """Bảng chấm công hàng ngày — mỗi bản ghi = 1 nhân viên × 1 ngày."""

    class AttendanceStatus(models.TextChoices):
        FULL      = 'FULL',      'V – Cả ngày'
        MORNING   = 'MORNING',   'S – Nửa buổi sáng'
        AFTERNOON = 'AFTERNOON', 'C – Nửa buổi chiều'
        LEAVE     = 'LEAVE',     'P – Nghỉ phép'
        ABSENT    = 'ABSENT',    'X – Vắng không phép'
        HOLIDAY   = 'HOLIDAY',   'H – Ngày lễ/Nghỉ bù'
        # Nghỉ bù từ công bù OT (2026-11-07): không trừ phép; số ngày nghỉ bù trong tháng ≤ công bù kiếm được
        # trong tháng đó (overtime_board.comp_days_by_employee). B = 0 công làm, BS / BC = 0,5 công làm.
        COMP           = 'COMP',           'B – Nghỉ bù cả ngày'
        COMP_MORNING   = 'COMP_MORNING',   'BS – Nghỉ bù buổi sáng'
        COMP_AFTERNOON = 'COMP_AFTERNOON', 'BC – Nghỉ bù buổi chiều'

    class Source(models.TextChoices):
        AUTO         = 'AUTO',         'Khởi tạo tự động'
        MANUAL       = 'MANUAL',       'Admin sửa tay'
        LEAVE_SYNC   = 'LEAVE_SYNC',   'Đồng bộ từ đơn nghỉ phép'

    # Số công nghỉ bù của từng ô (B = 1, BS / BC = 0,5) và phần đi làm của ô nghỉ bù nửa buổi
    COMP_WEIGHT = {'COMP': 1.0, 'COMP_MORNING': 0.5, 'COMP_AFTERNOON': 0.5}
    COMP_HALF = ('COMP_MORNING', 'COMP_AFTERNOON')

    employee   = models.ForeignKey(User, on_delete=models.CASCADE, related_name='timesheets')
    year       = models.PositiveSmallIntegerField(help_text='Năm (VD: 2026)')
    month      = models.PositiveSmallIntegerField(help_text='Tháng (1-12)')
    day        = models.PositiveSmallIntegerField(help_text='Ngày (1-31)')
    status     = models.CharField(max_length=20, choices=AttendanceStatus.choices, default=AttendanceStatus.FULL)
    source     = models.CharField(max_length=20, choices=Source.choices, default=Source.AUTO)
    note       = models.TextField(blank=True, null=True)
    created_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name='timesheets_created',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'timesheets'
        unique_together = ('employee', 'year', 'month', 'day')
        ordering = ['year', 'month', 'day', 'employee_id']
        indexes = [
            models.Index(fields=['year', 'month'],                name='timesheets_year_month_idx'),
            models.Index(fields=['employee_id', 'year', 'month'], name='timesheets_emp_ym_idx'),
            models.Index(fields=['status'],                       name='timesheets_status_idx'),
        ]

    def __str__(self):
        return f'{self.employee.full_name} – {self.year}/{self.month:02d}/{self.day:02d} [{self.status}]'


class PublicHoliday(models.Model):
    """Ngày nghỉ lễ / nghỉ bù — áp dụng toàn công ty trên bảng chấm công."""

    date       = models.DateField(unique=True, db_index=True, help_text='Ngày nghỉ lễ')
    name       = models.CharField(max_length=200, blank=True, default='', help_text='Tên ngày lễ (VD: Quốc khánh)')
    note       = models.TextField(blank=True, null=True)
    created_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name='holidays_created',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'public_holidays'
        ordering = ['date']
        indexes = [
            models.Index(fields=['date'], name='public_holidays_date_idx'),
        ]

    def __str__(self):
        label = self.name or 'Nghỉ lễ'
        return f'{self.date.isoformat()} – {label}'


class LeaveRequest(models.Model):
    """Đơn nghỉ phép. Đồng bộ 2 chiều với Timesheet."""

    class LeaveType(models.TextChoices):
        MORNING   = 'MORNING',   'Nửa buổi sáng'
        AFTERNOON = 'AFTERNOON', 'Nửa buổi chiều'
        FULL_DAY  = 'FULL_DAY',  'Cả ngày'
        MULTI_DAY = 'MULTI_DAY', 'Nhiều ngày'

    class Status(models.TextChoices):
        PENDING   = 'PENDING',   'Chờ duyệt'
        APPROVED  = 'APPROVED',  'Đã duyệt'
        REJECTED  = 'REJECTED',  'Từ chối'
        CANCELLED = 'CANCELLED', 'Đã hủy'

    class Source(models.TextChoices):
        MANUAL         = 'MANUAL',         'Nhân viên/Admin tạo'
        TIMESHEET_SYNC = 'TIMESHEET_SYNC', 'Đồng bộ từ bảng công'

    employee        = models.ForeignKey(User, on_delete=models.CASCADE, related_name='leave_requests')
    start_date      = models.DateField()
    end_date        = models.DateField()
    leave_type      = models.CharField(max_length=20, choices=LeaveType.choices)
    reason          = models.TextField(blank=True, default='')
    status          = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING, db_index=True)
    source          = models.CharField(max_length=20, choices=Source.choices, default=Source.MANUAL)
    approved_by     = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name='approved_leave_requests',
    )
    approved_at     = models.DateTimeField(null=True, blank=True)
    rejected_reason = models.TextField(blank=True, null=True)
    created_at      = models.DateTimeField(auto_now_add=True)
    updated_at      = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'leave_requests'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['employee_id', 'start_date'], name='leave_requests_emp_start_idx'),
            models.Index(fields=['status'],                    name='leave_requests_status_idx'),
            models.Index(fields=['start_date', 'end_date'],   name='leave_requests_date_range_idx'),
        ]

    def __str__(self):
        return f'{self.employee.full_name} – {self.start_date} → {self.end_date} [{self.get_status_display()}]'


class EmployeeKPI(models.Model):
    """KPI tổng hợp theo tháng cho từng kỹ thuật viên."""

    employee           = models.ForeignKey(User, on_delete=models.CASCADE, related_name='kpis')
    year               = models.PositiveSmallIntegerField()
    month              = models.PositiveSmallIntegerField()

    # Số lượng công việc thực hiện (từ PersonnelTask / ConstructionWork / Repair / ProjectTask)
    maintenance_count  = models.PositiveIntegerField(default=0, help_text='Số phiếu bảo trì')
    construction_count = models.PositiveIntegerField(default=0, help_text='Số công tác thi công')
    repair_count       = models.PositiveIntegerField(default=0, help_text='Số lần sửa chữa')
    project_task_count = models.PositiveIntegerField(default=0, help_text='Số công việc dự án')

    # Thời gian làm việc
    total_ot_hours     = models.DecimalField(max_digits=6, decimal_places=2, default=0, help_text='Tổng giờ OT trong tháng')
    sunday_work_count  = models.PositiveIntegerField(default=0, help_text='Số ngày Chủ Nhật đi làm')
    workday_count      = models.PositiveIntegerField(default=0, help_text='Số ngày công thực tế (từ bảng chấm công)')
    leave_days         = models.DecimalField(max_digits=4, decimal_places=1, default=0, help_text='Số ngày nghỉ phép trong tháng')

    # Điểm KPI (tính bởi scoring algorithm)
    performance_score  = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True, help_text='Điểm KPI tổng hợp (0–100)')
    score_breakdown    = models.JSONField(default=dict, blank=True, help_text='Chi tiết điểm thành phần: {"volume":30,"ot":20,...}')
    last_calculated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'employee_kpis'
        unique_together = ('employee', 'year', 'month')
        ordering = ['-year', '-month', 'employee_id']
        indexes = [
            models.Index(fields=['year', 'month'],       name='employee_kpis_year_month_idx'),
            models.Index(fields=['employee_id', 'year'], name='employee_kpis_emp_year_idx'),
        ]

    def __str__(self):
        return f'KPI {self.employee.full_name} – {self.year}/{self.month:02d}'


class LeaveBalance(models.Model):
    """Số dư ngày phép của nhân viên theo năm và loại phép."""

    class LeaveCategory(models.TextChoices):
        ANNUAL   = 'ANNUAL',   'Phép năm'
        SICK     = 'SICK',     'Nghỉ bệnh'
        PERSONAL = 'PERSONAL', 'Phép cá nhân'
        COMP_OFF = 'COMP_OFF', 'Nghỉ bù'

    employee       = models.ForeignKey(User, on_delete=models.CASCADE, related_name='leave_balances')
    year           = models.PositiveSmallIntegerField()
    leave_category = models.CharField(max_length=20, choices=LeaveCategory.choices, default=LeaveCategory.ANNUAL)
    total_days     = models.DecimalField(max_digits=4, decimal_places=1, default=12, help_text='Tổng ngày phép được cấp')
    used_days      = models.DecimalField(max_digits=4, decimal_places=1, default=0, help_text='Số ngày đã sử dụng')
    adjusted_days  = models.DecimalField(max_digits=4, decimal_places=1, default=0, help_text='Điều chỉnh thủ công (+/-)')
    note           = models.TextField(blank=True, null=True)
    updated_at     = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'leave_balances'
        unique_together = ('employee', 'year', 'leave_category')
        ordering = ['-year', 'employee_id']
        indexes = [
            models.Index(fields=['employee_id', 'year'], name='leave_balances_emp_year_idx'),
            models.Index(fields=['year'],                name='leave_balances_year_idx'),
        ]

    @property
    def remaining_days(self):
        return self.total_days + self.adjusted_days - self.used_days

    def __str__(self):
        return f'{self.employee.full_name} – {self.get_leave_category_display()} {self.year}: còn {self.remaining_days} ngày'


class OvertimeRecord(models.Model):
    """Bản ghi OT pre-computed từ Lịch công tác — phục vụ Tab OT trong Chấm Công."""

    class SourceType(models.TextChoices):
        MAINTENANCE  = 'MAINTENANCE',  'Bảo trì'
        INCIDENT     = 'INCIDENT',     'Sự cố'
        CONSTRUCTION = 'CONSTRUCTION', 'Thi công'
        REPAIR       = 'REPAIR',       'Sửa chữa'
        PROJECT_TASK = 'PROJECT_TASK', 'Công việc dự án'

    employee       = models.ForeignKey(User, on_delete=models.CASCADE, related_name='overtime_records')
    source_type    = models.CharField(max_length=20, choices=SourceType.choices, db_index=True)
    source_id      = models.PositiveIntegerField(help_text='ID bản ghi nguồn (PersonnelTask, ConstructionWork...)')
    source_code    = models.CharField(max_length=100, blank=True, default='', help_text='Mã phiếu nguồn (nội bộ)')
    building_name  = models.CharField(max_length=255, blank=True, default='', help_text='Tên công trình (từ Lịch công tác)')
    work_type      = models.CharField(
        max_length=20,
        blank=True,
        default='',
        db_index=True,
        help_text='Loại trên Lịch công tác: maintenance/incident/construction/repair/project',
    )
    work_date      = models.DateField(db_index=True, help_text='Ngày làm OT')
    ot_start_time  = models.TimeField(null=True, blank=True, help_text='Giờ bắt đầu OT (Khoản ngoài giờ)')
    ot_end_time    = models.TimeField(null=True, blank=True, help_text='Giờ kết thúc OT (Khoản ngoài giờ)')
    gross_hours    = models.DecimalField(
        max_digits=4, decimal_places=2, default=0,
        help_text='Số giờ gộp (time_to − time_from), chưa trừ nghỉ',
    )
    break_minutes  = models.PositiveSmallIntegerField(
        default=0,
        help_text='Phút nghỉ trong khoảng OT (không tính vào ot_hours)',
    )
    ot_hours       = models.DecimalField(max_digits=4, decimal_places=2, default=0, help_text='Số giờ OT thực tế (đã trừ nghỉ)')
    is_sunday      = models.BooleanField(default=False, db_index=True, help_text='Rơi vào Chủ Nhật')
    is_after_hours = models.BooleanField(default=False, help_text='Sau giờ hành chính (>17:00)')
    note           = models.TextField(blank=True, null=True)
    manual_override = models.BooleanField(
        default=False,
        db_index=True,
        help_text='Đã chỉnh tay trên Tab Ngoài giờ — sync từ Lịch công tác không ghi đè.',
    )
    created_at     = models.DateTimeField(auto_now_add=True)
    updated_at     = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'overtime_records'
        # 1 bản ghi OT / nhân viên / nguồn / ngày (khớp expand theo ngày trên Lịch công tác)
        unique_together = ('employee', 'source_type', 'source_id', 'work_date')
        ordering = ['-work_date', 'employee_id']
        indexes = [
            models.Index(fields=['employee_id', 'work_date'],  name='overtime_records_emp_date_idx'),
            models.Index(fields=['work_date'],                  name='overtime_records_date_idx'),
            models.Index(fields=['source_type', 'source_id'],  name='overtime_records_source_idx'),
        ]

    def __str__(self):
        return f'{self.employee.full_name} – OT {self.work_date} ({self.ot_hours}h)'


# =====================================================
# WORK SCHEDULE SETTINGS – Giờ hành chính / ngoài giờ
# =====================================================
class WorkScheduleSettings(models.Model):
    """Singleton: khung giờ hành chính để xác định ngoài giờ trên Lịch công tác."""
    business_hour_start = models.TimeField(default='08:00:00', help_text='Giờ bắt đầu hành chính')
    business_hour_end = models.TimeField(default='17:00:00', help_text='Giờ kết thúc hành chính')
    after_hours_grace_minutes = models.PositiveSmallIntegerField(
        default=60,
        help_text='Ngưỡng phút sau giờ kết thúc HC để tự tính ngoài giờ (ví dụ: 30/45/60).',
    )
    saturday_off = models.BooleanField(default=False, help_text='Thứ Bảy là ngày nghỉ (ngoài giờ). Mặc định: Thứ Bảy là ngày hành chính.')
    sunday_off = models.BooleanField(default=True, help_text='Chủ nhật là ngày nghỉ (ngoài giờ)')
    default_lunch_break_minutes = models.PositiveSmallIntegerField(
        default=90,
        help_text='Phút nghỉ mặc định trừ khỏi OT khi break_mode=auto (vd. nghỉ trưa CN full ca).',
    )
    auto_break_min_ot_minutes = models.PositiveSmallIntegerField(
        default=360,
        help_text='Chỉ auto-trừ nghỉ khi OT (ngày nghỉ) dài tối thiểu số phút này, hoặc bao phủ full khung HC.',
    )
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='work_schedule_settings_updates',
    )

    class Meta:
        db_table = 'work_schedule_settings'
        verbose_name = 'Cài đặt lịch công tác'
        verbose_name_plural = 'Cài đặt lịch công tác'

    @classmethod
    def get_singleton(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    def __str__(self):
        return f'Giờ HC {self.business_hour_start:%H:%M}–{self.business_hour_end:%H:%M}'


# =====================================================
# STAFF TASK – Việc được giao cho từng nhân viên
# =====================================================
class StaffTask(models.Model):
    """Một phần việc của một nhân viên trên phiếu Hạng mục nhỏ / Bảo trì / Sự cố / Sửa chữa."""

    SOURCE_CONSTRUCTION = 'construction'
    SOURCE_MAINTENANCE = 'maintenance'
    SOURCE_INCIDENT = 'incident'
    SOURCE_REPAIR = 'repair'
    SOURCE_PROJECT = 'project'
    SOURCE_CHOICES = [
        (SOURCE_CONSTRUCTION, 'Hạng mục nhỏ'),
        (SOURCE_MAINTENANCE, 'Bảo trì'),
        (SOURCE_INCIDENT, 'Sự cố'),
        (SOURCE_REPAIR, 'Sửa chữa'),
        (SOURCE_PROJECT, 'Dự án'),
    ]

    ROLE_LEAD = 'lead'
    ROLE_WORKER = 'worker'
    ROLE_BOTH = 'both'
    ROLE_CHOICES = [
        (ROLE_LEAD, 'Phụ trách'),
        (ROLE_WORKER, 'Thực hiện'),
        (ROLE_BOTH, 'Phụ trách + Thực hiện'),
    ]

    STATUS_ASSIGNED = 'assigned'
    STATUS_IN_PROGRESS = 'in_progress'
    STATUS_DONE = 'done'
    STATUS_HANDED_OVER = 'handed_over'
    STATUS_CANCELLED = 'cancelled'
    STATUS_CHOICES = [
        (STATUS_ASSIGNED, 'Chờ thực hiện'),
        (STATUS_IN_PROGRESS, 'Đang làm'),
        (STATUS_DONE, 'Hoàn thành'),
        (STATUS_HANDED_OVER, 'Đã bàn giao'),
        (STATUS_CANCELLED, 'Đã hủy'),
    ]
    OPEN_STATUSES = (STATUS_ASSIGNED, STATUS_IN_PROGRESS)

    source_type = models.CharField(max_length=20, choices=SOURCE_CHOICES, db_index=True)
    source_id = models.PositiveIntegerField(db_index=True)
    assignee = models.ForeignKey(User, on_delete=models.CASCADE, related_name='staff_tasks')
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default=ROLE_WORKER, db_index=True)
    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default=STATUS_ASSIGNED,
        db_index=True,
    )
    title = models.CharField(max_length=255, blank=True, default='')
    site_name = models.CharField(max_length=255, blank=True, default='')
    summary = models.TextField(blank=True, default='')
    start_at = models.DateTimeField(null=True, blank=True, db_index=True)
    due_at = models.DateTimeField(null=True, blank=True, db_index=True)
    progress_note = models.TextField(blank=True, default='')
    handed_over_to = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='staff_tasks_received',
    )
    handover_reason = models.TextField(blank=True, default='')
    handover_note = models.TextField(blank=True, default='')
    handed_over_at = models.DateTimeField(null=True, blank=True)
    parent_task = models.ForeignKey(
        'self',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='handoff_children',
    )
    completed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'staff_tasks'
        ordering = ['due_at', 'start_at', '-id']
        indexes = [
            models.Index(fields=['assignee', 'status'], name='staff_task_user_status_idx'),
            models.Index(fields=['source_type', 'source_id'], name='staff_task_source_idx'),
            models.Index(fields=['status', 'due_at'], name='staff_task_status_due_idx'),
        ]

    def __str__(self):
        return f'{self.get_source_type_display()} #{self.source_id} → {self.assignee_id}'


class WorkPhoto(models.Model):
    """Ảnh hiện trường theo ngày, gắn phiếu nguồn (đi theo phiếu khi bàn giao)."""

    PHASE_BEFORE = 'before'
    PHASE_DURING = 'during'
    PHASE_AFTER = 'after'
    PHASE_ISSUE = 'issue'
    PHASE_HANDOVER = 'handover'
    PHASE_COMPLETE = 'complete'
    # Ảnh mở / đóng phiên ngoài giờ: chỉ tạo qua services OT (có in dấu giờ máy chủ), không tải lên tay.
    PHASE_OT_START = 'ot_start'
    PHASE_OT_END = 'ot_end'
    OT_PHASES = frozenset({PHASE_OT_START, PHASE_OT_END})
    PHASE_CHOICES = [
        (PHASE_BEFORE, 'Trước'),
        (PHASE_DURING, 'Đang làm'),
        (PHASE_AFTER, 'Sau'),
        (PHASE_ISSUE, 'Phát sinh'),
        (PHASE_HANDOVER, 'Bàn giao'),
        (PHASE_COMPLETE, 'Hoàn thành'),
        (PHASE_OT_START, 'Bắt đầu OT'),
        (PHASE_OT_END, 'Kết thúc OT'),
    ]

    source_type = models.CharField(max_length=20, choices=StaffTask.SOURCE_CHOICES, db_index=True)
    source_id = models.PositiveIntegerField(db_index=True)
    staff_task = models.ForeignKey(
        StaffTask,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='photos',
    )
    work_date = models.DateField(db_index=True)
    phase = models.CharField(max_length=20, choices=PHASE_CHOICES, default=PHASE_DURING, db_index=True)
    file = models.ImageField(upload_to='work_photos/%Y/%m/', max_length=500)
    thumb = models.ImageField(upload_to='work_photos/thumbs/%Y/%m/', max_length=500, blank=True)
    caption = models.CharField(max_length=300, blank=True, default='')
    taken_at = models.DateTimeField(null=True, blank=True)
    uploaded_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='work_photos',
    )
    checksum = models.CharField(max_length=64, blank=True, default='', db_index=True)
    width = models.PositiveIntegerField(default=0)
    height = models.PositiveIntegerField(default=0)
    file_size = models.PositiveIntegerField(default=0)
    deleted_at = models.DateTimeField(null=True, blank=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'work_photos'
        ordering = ['-work_date', '-created_at']
        indexes = [
            models.Index(fields=['source_type', 'source_id', 'work_date'], name='work_photo_source_date_idx'),
            models.Index(fields=['uploaded_by', 'work_date'], name='work_photo_user_date_idx'),
        ]

    def __str__(self):
        return f'{self.source_type}#{self.source_id} {self.work_date} {self.phase}'


class WorkDailyNote(models.Model):
    """Ghi chú tiến độ theo ngày, gắn phiếu nguồn."""

    source_type = models.CharField(max_length=20, choices=StaffTask.SOURCE_CHOICES, db_index=True)
    source_id = models.PositiveIntegerField(db_index=True)
    work_date = models.DateField(db_index=True)
    body = models.TextField(blank=True, default='')
    done_at = models.DateTimeField(null=True, blank=True)
    done_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='work_days_marked',
    )
    updated_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='work_daily_notes',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'work_daily_notes'
        unique_together = [['source_type', 'source_id', 'work_date']]
        ordering = ['-work_date', '-id']

    def __str__(self):
        return f'{self.source_type}#{self.source_id} {self.work_date}'


# =====================================================
# OVERTIME SESSION – Phiên làm ngoài giờ (vào / ra ca kèm ảnh)
# =====================================================
class OvertimeSession(models.Model):
    """
    Một lần đội làm ngoài giờ trên một việc. Người phụ trách mở phiên cho cả đội.

    Giờ bắt đầu / kết thúc = lúc máy chủ nhận ảnh bắt đầu / kết thúc (không ai gõ giờ).
    Kết thúc có thể rơi vào ngày hôm sau; work_date = ngày bắt đầu (ngày công).
    Phiên chỉ được tạo khi đã có ảnh bắt đầu.
    """

    # Trạng thái thực hiện (đặc tả 10.1): planned = Chưa bắt đầu, open = Đang OT, closed = Đã xong,
    # auto_closed = Thiếu ảnh Xong việc quá hạn chót (không tự tính giờ), cancelled = Hủy.
    STATUS_PLANNED = 'planned'
    STATUS_OPEN = 'open'
    STATUS_CLOSED = 'closed'
    STATUS_AUTO_CLOSED = 'auto_closed'
    STATUS_CANCELLED = 'cancelled'
    STATUS_CHOICES = [
        (STATUS_PLANNED, 'Chưa bắt đầu'),
        (STATUS_OPEN, 'Đang OT'),
        (STATUS_CLOSED, 'Đã xong'),
        (STATUS_AUTO_CLOSED, 'Thiếu ảnh Xong việc'),
        (STATUS_CANCELLED, 'Hủy'),
    ]
    # Nguồn kích hoạt (đặc tả mục 5) — quy tắc tính giờ khác nhau theo nguồn.
    SOURCE_PLANNED = 'A'
    SOURCE_URGENT = 'B1'
    SOURCE_OVERRUN = 'B2'
    SOURCE_REQUESTED = 'B3'
    # Phiếu di chuyển (2026-11-19): giờ đi tới / về từ công trình, hệ số 1, chỉ phần ngoài giờ hành chính
    # (services/ot_travel.py). Không ghi OvertimeRecord, không quy đổi nghỉ bù, không tính KPI.
    SOURCE_TRAVEL_OUT = 'T1'
    SOURCE_TRAVEL_BACK = 'T2'
    SOURCE_CHOICES_OT = [
        (SOURCE_PLANNED, 'Có kế hoạch'),
        (SOURCE_URGENT, 'Xử lý ngay ngoài giờ'),
        (SOURCE_OVERRUN, 'Làm ngoài giờ'),
        (SOURCE_REQUESTED, 'Quản lý yêu cầu'),
        (SOURCE_TRAVEL_OUT, 'Di chuyển đi'),
        (SOURCE_TRAVEL_BACK, 'Di chuyển về'),
    ]
    # Trạng thái duyệt của phiếu (đặc tả 10.1).
    APPROVAL_PRE = 'pre_approved'
    APPROVAL_PENDING = 'pending'
    APPROVAL_POST = 'post'
    APPROVAL_APPROVED = 'approved'
    APPROVAL_REJECTED = 'rejected'
    APPROVAL_CHOICES = [
        (APPROVAL_PRE, 'Đã duyệt trước'),
        (APPROVAL_PENDING, 'Chờ duyệt'),
        (APPROVAL_POST, 'Duyệt sau'),
        (APPROVAL_APPROVED, 'Đã duyệt'),
        (APPROVAL_REJECTED, 'Từ chối'),
    ]

    CHANNEL_TELEGRAM = 'telegram'
    CHANNEL_WEB = 'web'
    CHANNEL_CHOICES = [
        (CHANNEL_TELEGRAM, 'Telegram'),
        (CHANNEL_WEB, 'Web / Mobile'),
    ]

    source_type = models.CharField(max_length=20, choices=StaffTask.SOURCE_CHOICES, db_index=True)
    source_id = models.PositiveIntegerField(db_index=True)
    staff_task = models.ForeignKey(
        StaffTask,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='overtime_sessions',
    )
    project_task = models.ForeignKey(
        'ProjectTask',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='overtime_sessions',
        help_text='Công việc dự án (source_type=project)',
    )
    lead = models.ForeignKey(
        User,
        on_delete=models.PROTECT,
        related_name='overtime_sessions_led',
        help_text='Người phụ trách mở phiên',
    )
    work_date = models.DateField(db_index=True, help_text='Ngày công = ngày bắt đầu phiên')
    started_at = models.DateTimeField(null=True, blank=True, help_text='Giờ máy chủ nhận ảnh bắt đầu (trống = chưa bắt đầu)')
    ended_at = models.DateTimeField(null=True, blank=True, help_text='Giờ máy chủ nhận ảnh kết thúc / tự đóng')
    start_photo = models.ForeignKey(
        WorkPhoto,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='+',
    )
    end_photo = models.ForeignKey(
        WorkPhoto,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='+',
    )
    start_photo_hash = models.CharField(
        max_length=16, blank=True, default='', db_index=True,
        help_text='Mã băm hình ảnh (dHash) để phát hiện ảnh cũ gửi lại',
    )
    end_photo_hash = models.CharField(max_length=16, blank=True, default='', db_index=True)
    status = models.CharField(max_length=16, choices=STATUS_CHOICES, default=STATUS_OPEN, db_index=True)
    channel = models.CharField(max_length=16, choices=CHANNEL_CHOICES, default=CHANNEL_TELEGRAM)
    closed_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='overtime_sessions_closed',
    )
    last_activity_at = models.DateTimeField(
        null=True, blank=True,
        help_text='Ảnh / ghi chú / thao tác gần nhất — mốc tự đóng khi quên kết thúc',
    )
    reminded_at = models.DateTimeField(null=True, blank=True, help_text='Lần nhắc kết thúc gần nhất')
    note = models.TextField(blank=True, default='')
    ot_source = models.CharField(max_length=4, choices=SOURCE_CHOICES_OT, default=SOURCE_OVERRUN, db_index=True)
    approval = models.CharField(max_length=16, choices=APPROVAL_CHOICES, default=APPROVAL_POST, db_index=True)
    planned_start = models.DateTimeField(null=True, blank=True, help_text='Giờ dự kiến bắt đầu (null = chưa rõ)')
    planned_end = models.DateTimeField(null=True, blank=True)
    reason = models.CharField(max_length=500, blank=True, default='', help_text='Lý do ở lại (B2)')
    must_travel = models.BooleanField(default=False, help_text='B3: phải đến công trình khác → áp mức tối thiểu gọi ra')
    cancel_reason = models.CharField(max_length=120, blank=True, default='')
    policy = models.ForeignKey(
        'OvertimePolicy',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='+',
        help_text='Bản Cài đặt OT đã dùng để tính giờ',
    )
    approved_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='+',
    )
    approved_at = models.DateTimeField(null=True, blank=True)
    review_reminded_at = models.DateTimeField(null=True, blank=True, help_text='Lần nhắc duyệt gần nhất')
    escalated_at = models.DateTimeField(null=True, blank=True, help_text='Đã chuyển cấp trên')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'overtime_sessions'
        ordering = ['-started_at', '-id']
        indexes = [
            models.Index(fields=['source_type', 'source_id', 'work_date'], name='ot_session_source_date_idx'),
            models.Index(fields=['lead', 'work_date'], name='ot_session_lead_date_idx'),
        ]

    def __str__(self):
        return f'OT {self.source_type}#{self.source_id} {self.work_date} ({self.status})'


class OvertimeSessionMember(models.Model):
    """Một người trong phiên ngoài giờ: giờ riêng (về sớm), tự xác nhận, cờ kiểm tra, duyệt, số phút đã tính."""

    CONFIRM_PENDING = 'pending'
    CONFIRM_AGREED = 'agreed'
    CONFIRM_DISPUTED = 'disputed'
    CONFIRM_AUTO = 'auto_agreed'
    CONFIRM_CHOICES = [
        (CONFIRM_PENDING, 'Chờ xác nhận'),
        (CONFIRM_AGREED, 'Đúng'),
        (CONFIRM_DISPUTED, 'Không đúng'),
        (CONFIRM_AUTO, 'Tự đồng ý (quá hạn xác nhận)'),
    ]

    REVIEW_PENDING = 'pending'
    REVIEW_APPROVED = 'approved'
    REVIEW_AUTO_APPROVED = 'auto_approved'
    REVIEW_REJECTED = 'rejected'
    REVIEW_CHOICES = [
        (REVIEW_PENDING, 'Chờ duyệt'),
        (REVIEW_APPROVED, 'Đã duyệt'),
        (REVIEW_AUTO_APPROVED, 'Tự duyệt'),
        (REVIEW_REJECTED, 'Từ chối'),
    ]

    session = models.ForeignKey(OvertimeSession, on_delete=models.CASCADE, related_name='members')
    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name='overtime_session_members')
    started_at = models.DateTimeField(null=True, blank=True, help_text='Giờ bắt đầu của người này (= giờ mở phiên; trống khi phiếu chưa bắt đầu)')
    left_at = models.DateTimeField(
        null=True, blank=True,
        help_text='Giờ về sớm (bấm «Có người về»); trống = theo giờ kết thúc phiên',
    )

    confirm_status = models.CharField(
        max_length=16, choices=CONFIRM_CHOICES, default=CONFIRM_PENDING, db_index=True,
    )
    confirmed_at = models.DateTimeField(null=True, blank=True)
    dispute_note = models.CharField(max_length=500, blank=True, default='')

    flags = models.JSONField(default=list, blank=True, help_text='Mã cờ cần quản lý xem, vd. ["disputed", "over_12h"]')

    # Số phút đã tính khi đóng phiên (theo khung giờ HC, ngày nghỉ, ngày lễ; ban đêm 22:00–06:00 tách riêng).
    gross_minutes = models.PositiveIntegerField(default=0, help_text='Tổng phút có mặt, chưa trừ nghỉ')
    break_minutes = models.PositiveIntegerField(default=0)
    ot_weekday_minutes = models.PositiveIntegerField(default=0, help_text='OT ngày thường')
    ot_rest_day_minutes = models.PositiveIntegerField(default=0, help_text='OT ngày nghỉ hằng tuần')
    ot_holiday_minutes = models.PositiveIntegerField(default=0, help_text='OT ngày lễ')
    night_minutes = models.PositiveIntegerField(default=0, help_text='Phần OT rơi vào 22:00–06:00')
    bonus_minutes = models.PositiveIntegerField(default=0, help_text='Phút bù cho đủ mức tối thiểu gọi ra')
    presence_confirmed = models.BooleanField(default=False, help_text='Thành viên bấm 👍 có mặt')

    review_status = models.CharField(
        max_length=16, choices=REVIEW_CHOICES, default=REVIEW_PENDING, db_index=True,
    )
    reviewed_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='overtime_members_reviewed',
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    review_note = models.CharField(max_length=500, blank=True, default='')

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'overtime_session_members'
        unique_together = [['session', 'user']]
        ordering = ['session_id', 'id']
        indexes = [
            models.Index(fields=['user', 'review_status'], name='ot_member_user_review_idx'),
        ]

    @property
    def actual_minutes(self) -> int:
        return self.ot_weekday_minutes + self.ot_rest_day_minutes + self.ot_holiday_minutes

    @property
    def ot_minutes(self) -> int:
        """Giờ ghi nhận = thực tế + phần bù tối thiểu gọi ra."""
        return self.actual_minutes + self.bonus_minutes

    def __str__(self):
        return f'{self.user_id} @ {self.session_id} ({self.review_status})'


class OvertimeSessionEvent(models.Model):
    """Nhật ký phiên ngoài giờ — chỉ thêm, không sửa (giờ gốc luôn còn khi quản lý chỉnh)."""

    KIND_OPEN = 'open'
    KIND_MEMBER_LEFT = 'member_left'
    KIND_MEMBER_JOIN = 'member_join'
    KIND_CLOSE = 'close'
    KIND_AUTO_CLOSE = 'auto_close'
    KIND_REMIND = 'remind'
    KIND_CONFIRM = 'confirm'
    KIND_DISPUTE = 'dispute'
    KIND_REVIEW = 'review'
    KIND_ADJUST = 'adjust'
    KIND_CANCEL = 'cancel'
    KIND_PLAN = 'plan'
    KIND_APPROVE = 'approve'
    KIND_REVIEW_REMIND = 'review_remind'
    KIND_ESCALATE = 'escalate'
    KIND_REPLAN = 'replan'
    KIND_CHOICES = [
        (KIND_OPEN, 'Mở phiên'),
        (KIND_MEMBER_LEFT, 'Có người về'),
        (KIND_MEMBER_JOIN, 'Có người đến'),
        (KIND_CLOSE, 'Kết thúc'),
        (KIND_AUTO_CLOSE, 'Thiếu ảnh Xong việc'),
        (KIND_REMIND, 'Nhắc kết thúc'),
        (KIND_CONFIRM, 'Xác nhận đúng'),
        (KIND_DISPUTE, 'Báo không đúng'),
        (KIND_REVIEW, 'Duyệt / từ chối'),
        (KIND_ADJUST, 'Chỉnh giờ'),
        (KIND_CANCEL, 'Hủy phiên'),
        (KIND_PLAN, 'Tạo phiếu'),
        (KIND_APPROVE, 'Duyệt phiếu'),
        (KIND_REVIEW_REMIND, 'Nhắc duyệt'),
        (KIND_ESCALATE, 'Chuyển cấp trên'),
        (KIND_REPLAN, 'Sửa kế hoạch'),
    ]

    session = models.ForeignKey(OvertimeSession, on_delete=models.CASCADE, related_name='events')
    member = models.ForeignKey(
        OvertimeSessionMember,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='events',
    )
    actor = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='overtime_session_events',
    )
    kind = models.CharField(max_length=16, choices=KIND_CHOICES, db_index=True)
    at = models.DateTimeField(default=timezone.now, db_index=True)
    data = models.JSONField(default=dict, blank=True, help_text='Giá trị trước / sau, lý do…')

    class Meta:
        db_table = 'overtime_session_events'
        ordering = ['at', 'id']

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise ValueError('Nhật ký phiên ngoài giờ không được sửa.')
        super().save(*args, **kwargs)

    def __str__(self):
        return f'{self.kind} @ {self.session_id}'


class OvertimePlanCell(models.Model):
    """Ô Tăng ca trên lưới phân công (đặc tả OT 6 + 14.1): một người · một ngày · một phiếu việc.

    Bảng riêng, không thêm cột vào 4 bảng lưới. Các ô cùng việc (dự án: cùng Công việc) cùng ngày gom thành
    một phiếu OT nguồn A Đã duyệt trước (services.ot_plan). planned_start trống = «Chưa rõ giờ».
    """

    source_type = models.CharField(max_length=20, choices=StaffTask.SOURCE_CHOICES, db_index=True)
    source_id = models.PositiveIntegerField(db_index=True)
    project_task = models.ForeignKey('ProjectTask', on_delete=models.CASCADE, null=True, blank=True, related_name='+')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='overtime_plan_cells')
    work_date = models.DateField(db_index=True)
    planned_start = models.TimeField(null=True, blank=True)
    planned_end = models.TimeField(null=True, blank=True)
    note = models.CharField(max_length=255, blank=True, default='')
    ticket = models.ForeignKey(OvertimeSession, on_delete=models.SET_NULL, null=True, blank=True, related_name='plan_cells')
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    updated_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'overtime_plan_cells'
        ordering = ['work_date', 'user_id']
        indexes = [models.Index(fields=['source_type', 'source_id', 'work_date'])]

    def __str__(self):
        return f'OT {self.source_type}#{self.source_id} {self.user_id} {self.work_date}'


def _ot_default_weekday_hours():
    return [['08:00', '11:30'], ['13:00', '17:00']]


def _ot_default_saturday_hours():
    return [['08:00', '11:30'], ['13:00', '16:00']]


def _ot_default_weekly_off():
    return [6]


def _ot_default_b2_kinds():
    return ['incident', 'repair', 'construction']


def _ot_default_quick_hours():
    return [18, 19, 20, 21, 22]


class OvertimePolicy(models.Model):
    """Thông số OT theo phiên bản (đặc tả OT mục 11.1–11.6). Phiếu tính theo bản hiệu lực ở ngày bắt đầu.

    Mỗi lần lưu = một bản có «Áp dụng từ ngày»; bản cũ giữ nguyên để phiếu cũ không bị tính lại.
    Đọc qua services.ot_policy.policy_for(day). Giờ hành chính ở đây là nguồn duy nhất (Lịch công tác đọc lại).
    """

    effective_from = models.DateField(unique=True, db_index=True)
    # 11.1 Khung giờ làm việc (giờ dạng "HH:MM"; T7 rỗng = nghỉ cả ngày)
    weekday_hours = models.JSONField(default=_ot_default_weekday_hours)
    saturday_hours = models.JSONField(default=_ot_default_saturday_hours)
    weekly_off_days = models.JSONField(default=_ot_default_weekly_off, help_text='Thứ trong tuần nghỉ: 0 = Thứ Hai … 6 = Chủ nhật')
    lunch_start = models.TimeField(default='11:30:00')
    lunch_end = models.TimeField(default='13:00:00')
    deduct_lunch_off_days = models.BooleanField(default=True, help_text='Trừ nghỉ trưa vào ngày nghỉ / lễ')
    night_start = models.TimeField(default='22:00:00')
    night_end = models.TimeField(default='06:00:00')
    # 11.3 Nhắc việc
    remind_planned_minutes = models.PositiveSmallIntegerField(default=30)
    unknown_time_prompt = models.TimeField(null=True, blank=True, help_text='Trống = giờ kết thúc hành chính của ngày')
    b2_remind_minutes = models.PositiveSmallIntegerField(default=30)
    b2_kinds = models.JSONField(default=_ot_default_b2_kinds)
    missing_end_photo_minutes = models.PositiveSmallIntegerField(default=60)
    end_photo_deadline = models.TimeField(default='06:00:00')
    quick_hours = models.JSONField(default=_ot_default_quick_hours)
    # 11.4 Tính giờ
    b2_threshold_minutes = models.PositiveSmallIntegerField(default=30)
    callout_minimum_minutes = models.PositiveSmallIntegerField(default=120)
    callout_merge_minutes = models.PositiveSmallIntegerField(default=120)
    planned_tolerance_minutes = models.PositiveSmallIntegerField(default=30)
    rounding_minutes = models.PositiveSmallIntegerField(default=15, help_text='0 = không làm tròn; làm tròn xuống')
    # 11.5 Duyệt và xác nhận
    pending_start_after_minutes = models.PositiveSmallIntegerField(default=30)
    staff_auto_agree_hours = models.PositiveSmallIntegerField(default=24)
    review_remind_hours = models.PositiveSmallIntegerField(default=24)
    escalate_hours = models.PositiveSmallIntegerField(default=48)
    auto_approve = models.BooleanField(default=False)
    escalate_user_ids = models.JSONField(default=list, blank=True, help_text='Người nhận khi chuyển cấp trên')
    # 11.6 Kiểm soát
    gps_required = models.BooleanField(default=False)
    gps_radius_m = models.PositiveIntegerField(default=300)
    allow_gallery = models.BooleanField(default=False)
    # Nghỉ giữa ca khi OT (2026-11-07, migration 0197 — đọc qua ot_policy.value vì worker có thể chạy trước migrate):
    # một lượt OT ngày thường (gồm làm đêm) / ngày nghỉ, lễ dài ≥ «sau» phút thì trừ «phút nghỉ». 0 = không trừ.
    weekday_break_minutes = models.PositiveSmallIntegerField(default=0)
    weekday_break_after_minutes = models.PositiveSmallIntegerField(default=240)
    offday_break_minutes = models.PositiveSmallIntegerField(default=0)
    offday_break_after_minutes = models.PositiveSmallIntegerField(default=240)
    # Phiếu Duyệt trước không có giờ dự kiến xong: làm quá số phút này thì gắn cờ quản lý xem lại. 0 = không gắn.
    open_end_flag_minutes = models.PositiveSmallIntegerField(default=240)
    note = models.CharField(max_length=255, blank=True, default='')
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'overtime_policies'
        ordering = ['-effective_from']

    def __str__(self):
        return f'OT policy từ {self.effective_from}'


class OvertimePayRate(models.Model):
    """Hệ số lương OT theo phiên bản (đặc tả 11.7). Chỉ quyền ot_settings.edit_pay sửa được."""

    effective_from = models.DateField(unique=True, db_index=True)
    weekday_rate = models.DecimalField(max_digits=4, decimal_places=2, default=1.5)
    rest_day_rate = models.DecimalField(max_digits=4, decimal_places=2, default=2.0)
    holiday_rate = models.DecimalField(max_digits=4, decimal_places=2, null=True, blank=True)
    night_allowance_percent = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    # Quy đổi OT ngày thường ra ngày công (services/ot_convert.py): giờ OT × hệ số ngày thường ≥ ngưỡng
    # → mỗi ngưỡng = 1 công bù, phần dư là giờ OT (đã × hệ số). Tắt = toàn bộ OT tính công tác phí.
    convert_enabled = models.BooleanField(default=False)
    convert_threshold_minutes = models.PositiveIntegerField(default=450, help_text='Giờ đã × hệ số = 1 công (phút)')
    note = models.CharField(max_length=255, blank=True, default='')
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'overtime_pay_rates'
        ordering = ['-effective_from']

    def __str__(self):
        return f'OT pay từ {self.effective_from}'


class OvertimePolicyChange(models.Model):
    """Lịch sử sửa Cài đặt OT: ai, khi nào, áp dụng từ ngày nào, trường nào cũ → mới."""

    KIND_POLICY = 'policy'
    KIND_PAY = 'pay'
    KIND_CHOICES = [(KIND_POLICY, 'Thông số OT'), (KIND_PAY, 'Hệ số lương')]

    kind = models.CharField(max_length=10, choices=KIND_CHOICES)
    effective_from = models.DateField()
    action = models.CharField(max_length=10, default='save', help_text='save / delete')
    changes = models.JSONField(default=list, blank=True, help_text='[[trường, nhãn, cũ, mới], …]')
    changed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    changed_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'overtime_policy_changes'
        ordering = ['-changed_at', '-id']

    def __str__(self):
        return f'{self.kind} {self.effective_from} {self.action}'


class OvertimeMonthLock(models.Model):
    """Chốt tháng OT (Bảng OT, 2026-11-07): tháng đã chốt thì không đồng bộ Lịch công tác, không duyệt / chỉnh giờ /
    hủy phiếu, không sửa tay dòng OT — số đã gửi kế toán không bị đổi. Người duyệt OT chốt; chỉ admin mở chốt (lý do).
    Bảng riêng, đọc qua services/ot_lock.py có kiểm tra bảng."""

    year = models.PositiveSmallIntegerField()
    month = models.PositiveSmallIntegerField()
    is_locked = models.BooleanField(default=True)
    locked_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    locked_at = models.DateTimeField(null=True, blank=True)
    unlocked_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    unlocked_at = models.DateTimeField(null=True, blank=True)
    note = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'overtime_month_locks'
        unique_together = ('year', 'month')

    def __str__(self):
        return f'Chốt OT {self.month:02d}/{self.year}: {self.is_locked}'


class OvertimeReviewer(models.Model):
    """Danh sách «Người duyệt OT» (Cài đặt OT, chỉ admin sửa). Có người trong danh sách → chỉ những người này
    (còn quyền Duyệt OT) duyệt được và nhận tin Telegram duyệt OT. Trống = mọi người có quyền Duyệt OT như trước.
    Bảng riêng (không thêm cột vào overtime_settings / overtime_policies) để worker chạy code mới trước migrate
    không lỗi — services/ot_reviewers.py đọc qua kiểm tra bảng."""

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='ot_reviewer')
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'overtime_reviewers'
        ordering = ['user__full_name', 'id']

    def __str__(self):
        return f'Người duyệt OT: {self.user_id}'


class OvertimeSettings(models.Model):
    """Singleton pk=1: cài đặt ghi nhận OT bằng phiên (Chấm công → Ngoài giờ → Cài đặt OT).

    Khung giờ hành chính / ngày nghỉ hằng tuần lấy từ WorkScheduleSettings (Lịch công tác), ngày lễ từ PublicHoliday.
    Đọc qua services.overtime_settings.get_ot_settings() (có kiểm bảng: worker chạy code mới trước migrate không lỗi).
    """

    enabled = models.BooleanField(default=False, help_text='Bật ghi nhận OT bằng phiên (Telegram + web)')
    allow_weekday = models.BooleanField(default=True, help_text='Ngày làm việc: trước / sau giờ hành chính')
    allow_rest_day = models.BooleanField(default=True, help_text='Ngày nghỉ hằng tuần (Chủ nhật, Thứ Bảy nếu nghỉ)')
    allow_holiday = models.BooleanField(default=True, help_text='Ngày lễ')
    end_of_day_prompt = models.BooleanField(default=True, help_text='Hỏi người phụ trách «làm tiếp ngoài giờ?» sau giờ HC')
    pilot_lead_ids = models.JSONField(
        default=list, blank=True,
        help_text='Chỉ những người phụ trách này dùng được (trống = tất cả)',
    )
    confirm_hours = models.PositiveSmallIntegerField(default=24, help_text='Không trả lời sau ngần này giờ = đồng ý')
    auto_approve_days = models.PositiveSmallIntegerField(default=3, help_text='Phiên không cờ tự duyệt sau ngần này ngày')
    remind_idle_hours = models.PositiveSmallIntegerField(default=3, help_text='Nhắc kết thúc khi phiên không hoạt động')
    auto_close_time = models.TimeField(default='06:00:00', help_text='Quên kết thúc: tự đóng lúc này sáng hôm sau')
    long_session_hours = models.PositiveSmallIntegerField(default=12, help_text='Gắn cờ phiên dài hơn ngần này giờ')
    sessions_from = models.DateField(
        null=True, blank=True,
        help_text='Từ ngày này việc do phiên quản lý không tự tính OT từ Lịch công tác (đặt khi bật lần đầu)',
    )
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='overtime_settings_updates',
    )

    class Meta:
        db_table = 'overtime_settings'
        verbose_name = 'Cài đặt OT'
        verbose_name_plural = 'Cài đặt OT'

    def __str__(self):
        return f'OT {"bật" if self.enabled else "tắt"}'


# =====================================================
# TELEGRAM – Cài đặt bot và nhật ký gửi việc
# =====================================================
class TelegramSettings(models.Model):
    SEND_TODAY = 'today'
    SEND_TOMORROW = 'tomorrow'
    SEND_TARGET_CHOICES = [
        (SEND_TODAY, 'Hôm nay'),
        (SEND_TOMORROW, 'Ngày mai'),
    ]

    is_active = models.BooleanField(default=False, help_text='Bật gửi tin Telegram')
    bot_token = models.CharField(max_length=255, blank=True, default='', help_text='Token bot đã mã hóa (secret_box)')
    bot_username = models.CharField(max_length=64, blank=True, default='')
    app_base_url = models.CharField(max_length=255, blank=True, default='', help_text='Địa chỉ UI gắn vào tin')
    send_time = models.TimeField(default='06:30:00', help_text='Giờ gửi việc trong ngày')
    send_target = models.CharField(max_length=16, choices=SEND_TARGET_CHOICES, default=SEND_TODAY)
    notify_maintenance = models.BooleanField(default=True)
    notify_repair = models.BooleanField(default=True)
    notify_incident = models.BooleanField(default=True)
    notify_construction = models.BooleanField(default=True)
    notify_project = models.BooleanField(default=True)
    notify_lead = models.BooleanField(default=True)
    notify_executor = models.BooleanField(default=True)
    incident_immediate = models.BooleanField(default=True, help_text='Sự cố gửi ngay khi lưu lưới')
    repair_immediate = models.BooleanField(default=True, help_text='Sửa chữa gửi ngay khi lưu lưới')
    construction_immediate = models.BooleanField(default=True, help_text='Hạng mục nhỏ gửi ngay khi lưu lưới')
    maintenance_immediate = models.BooleanField(default=True, help_text='Bảo trì gửi ngay khi lưu lưới')
    project_immediate = models.BooleanField(default=True, help_text='Dự án gửi ngay khi lưu lưới')
    notify_on_change = models.BooleanField(default=True, help_text='Gửi khi rút khỏi lưới hoặc đổi ca')
    notify_warehouse = models.BooleanField(default=True, help_text='Gửi tin xác nhận mượn / trả / chuyển công cụ - dụng cụ')
    last_run = models.DateTimeField(null=True, blank=True)
    next_run = models.DateTimeField(null=True, blank=True)
    update_offset = models.BigIntegerField(default=0, help_text='Offset getUpdates của bot')
    bot_ok = models.BooleanField(default=False)
    bot_checked_at = models.DateTimeField(null=True, blank=True)
    alert_enabled = models.BooleanField(default=False, help_text='Gửi cảnh báo hệ thống qua Telegram')
    alert_user_ids = models.JSONField(default=list, blank=True, help_text='Người nhận cảnh báo hệ thống (user id)')
    alert_disk_percent = models.PositiveSmallIntegerField(default=85, help_text='Cảnh báo khi ổ đĩa vượt mức %')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'telegram_settings'

    def __str__(self):
        return 'Telegram'


class TelegramDigestStamp(models.Model):
    """Dấu lần gửi theo ngày để không gửi lại khi lịch không đổi."""

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='telegram_digest_stamps')
    work_date = models.DateField(db_index=True)
    fingerprint = models.CharField(max_length=64)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'telegram_digest_stamps'
        unique_together = [['user', 'work_date']]

    def __str__(self):
        return f'{self.user_id} @ {self.work_date}'


class TelegramMessageLog(models.Model):
    KIND_SCHEDULED = 'scheduled'
    KIND_IMMEDIATE = 'immediate'
    KIND_CHANGE = 'change'
    KIND_REMOVAL = 'removal'
    KIND_TEST = 'test'
    KIND_ALERT = 'alert'
    KIND_WAREHOUSE = 'warehouse'
    KIND_ACTION = 'action'
    KIND_WATCH = 'watch'
    KIND_ACCOUNT = 'account'
    KIND_EVENT = 'event'
    KIND_REMINDER = 'reminder'
    KIND_CHOICES = [
        (KIND_SCHEDULED, 'Theo giờ'),
        (KIND_IMMEDIATE, 'Gửi ngay'),
        (KIND_CHANGE, 'Đổi lịch'),
        (KIND_REMOVAL, 'Rút phân công'),
        (KIND_TEST, 'Tin thử'),
        (KIND_ALERT, 'Cảnh báo hệ thống'),
        (KIND_WAREHOUSE, 'Mượn / trả công cụ - dụng cụ'),
        (KIND_ACTION, 'Bấm nút trên tin'),
        (KIND_WATCH, 'Giám sát'),
        (KIND_ACCOUNT, 'Tài khoản / mật khẩu'),
        (KIND_EVENT, 'Thiệp mời'),
        (KIND_REMINDER, 'Nhắc việc'),
    ]
    STATUS_SENT = 'sent'
    STATUS_SKIPPED = 'skipped'
    STATUS_FAILED = 'failed'
    STATUS_CHOICES = [
        (STATUS_SENT, 'Đã gửi'),
        (STATUS_SKIPPED, 'Bỏ qua'),
        (STATUS_FAILED, 'Lỗi'),
    ]

    user = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='telegram_message_logs',
    )
    recipient_name = models.CharField(max_length=255, blank=True, default='')
    source_type = models.CharField(max_length=20, blank=True, default='')
    source_id = models.PositiveIntegerField(null=True, blank=True)
    work_date = models.DateField(null=True, blank=True)
    kind = models.CharField(max_length=20, choices=KIND_CHOICES, default=KIND_SCHEDULED, db_index=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_SENT, db_index=True)
    detail = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'telegram_message_logs'
        ordering = ['-created_at', '-id']

    def __str__(self):
        return f'{self.kind} {self.status} {self.recipient_name}'

class TelegramWatcher(models.Model):
    """Người nhận giám sát: nhận tin tạo mới / cập nhật / hoàn thành của các loại việc đã chọn."""

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='telegram_watcher')
    kinds = models.JSONField(default=list, blank=True, help_text='incident, repair, maintenance, construction, project')
    events = models.JSONField(default=list, blank=True, help_text='created, updated, completed')
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'telegram_watchers'

    def __str__(self):
        return f'watcher {self.user_id}'


class TelegramWatchEvent(models.Model):
    """Hàng đợi sự kiện cho người giám sát; gom theo phiếu rồi gửi (services/telegram_watch.py)."""

    source_type = models.CharField(max_length=20)
    source_id = models.PositiveIntegerField()
    event = models.CharField(max_length=16)
    label = models.CharField(max_length=255, blank=True, default='')
    changes = models.JSONField(default=list, blank=True)
    actor = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    actor_name = models.CharField(max_length=255, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    dispatched_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'telegram_watch_events'
        indexes = [
            models.Index(fields=['dispatched_at', 'created_at'], name='tg_watch_pending_idx'),
            models.Index(fields=['source_type', 'source_id'], name='tg_watch_source_idx'),
        ]

    def __str__(self):
        return f'{self.event} {self.source_type}#{self.source_id}'


class TelegramReminderSettings(models.Model):
    """Nhắc việc qua bot (singleton pk=1, services/telegram_reminders.py; người dùng chốt 2026-12-18).

    Bảng riêng, không thêm cột vào TelegramSettings (worker đọc bảng đó, chạy code mới trước migrate sẽ lỗi)."""

    start_enabled = models.BooleanField(default=False, help_text='Nhắc người phụ trách bấm Bắt đầu khi tới giờ làm')
    start_delay_minutes = models.PositiveIntegerField(default=30, help_text='Nhắc sau giờ bắt đầu bao nhiêu phút')
    escalate_enabled = models.BooleanField(default=False, help_text='Vẫn chưa bắt đầu sau N phút → báo quản lý')
    escalate_minutes = models.PositiveIntegerField(default=60)
    escalate_user_ids = models.JSONField(default=list, blank=True)
    day_end_enabled = models.BooleanField(default=False, help_text='Nhắc cập nhật cuối ngày')
    day_end_time = models.TimeField(default='17:00', help_text='Giờ nhắc cuối ngày')
    kinds = models.JSONField(default=list, blank=True, help_text='Loại việc áp dụng; trống = cả 5 loại')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'telegram_reminder_settings'

    def __str__(self):
        return 'Nhắc việc qua bot'


class TelegramCleanupSettings(models.Model):
    """Tự dọn tin Telegram khi việc hoàn thành (singleton pk=1, services/telegram_cleanup.py).

    Bảng riêng, không thêm cột vào TelegramSettings: worker đọc bảng đó, chạy code mới trước migrate sẽ lỗi."""

    MODE_DELETE = 'delete'
    MODE_MARK = 'mark'
    MODE_CHOICES = [
        (MODE_DELETE, 'Xóa tin (quá 48 giờ thì đánh dấu đã xong)'),
        (MODE_MARK, 'Chỉ đánh dấu đã xong, bỏ nút'),
    ]

    is_active = models.BooleanField(default=True)
    kinds = models.JSONField(
        default=list, blank=True,
        help_text='Loại việc được dọn: incident, repair, maintenance, construction, project',
    )
    mode = models.CharField(max_length=10, choices=MODE_CHOICES, default=MODE_DELETE)
    delete_user_media = models.BooleanField(
        default=True, help_text='Xóa ảnh / ghi chú nhân viên đã gửi khi máy chủ đã lưu thành công',
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'telegram_cleanup_settings'

    def __str__(self):
        return 'Cài đặt dọn tin Telegram'


class TelegramSentMessage(models.Model):
    """Một tin trong chat riêng gắn với một việc, để dọn khi việc xong (services/telegram_cleanup.py)."""

    PURPOSE_CARD = 'card'
    PURPOSE_LEAD_CARD = 'lead_card'
    PURPOSE_SESSION = 'session'
    PURPOSE_USER_PHOTO = 'user_photo'
    PURPOSE_USER_NOTE = 'user_note'
    PURPOSE_JUNK = 'junk'
    PURPOSE_CHOICES = [
        (PURPOSE_CARD, 'Thẻ việc'),
        (PURPOSE_LEAD_CARD, 'Thẻ việc có nút (phụ trách)'),
        (PURPOSE_SESSION, 'Phiên ảnh / ghi chú'),
        (PURPOSE_USER_PHOTO, 'Ảnh nhân viên gửi'),
        (PURPOSE_USER_NOTE, 'Ghi chú nhân viên gửi'),
        (PURPOSE_JUNK, 'Tin tạm'),
    ]
    STATE_ACTIVE = 'active'
    STATE_DUE = 'due'
    STATE_DELETED = 'deleted'
    STATE_EDITED = 'edited'
    STATE_KEPT = 'kept'
    STATE_FAILED = 'failed'
    STATE_CHOICES = [
        (STATE_ACTIVE, 'Đang dùng'),
        (STATE_DUE, 'Chờ dọn'),
        (STATE_DELETED, 'Đã xóa'),
        (STATE_EDITED, 'Đã đánh dấu xong'),
        (STATE_KEPT, 'Giữ lại'),
        (STATE_FAILED, 'Lỗi'),
    ]

    chat_id = models.BigIntegerField()
    message_id = models.BigIntegerField()
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    purpose = models.CharField(max_length=12, choices=PURPOSE_CHOICES, default=PURPOSE_CARD)
    source_type = models.CharField(max_length=20, blank=True, default='')
    source_id = models.PositiveIntegerField(null=True, blank=True)
    sent_at = models.DateTimeField(default=timezone.now)
    state = models.CharField(max_length=10, choices=STATE_CHOICES, default=STATE_ACTIVE)
    due_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    error = models.CharField(max_length=255, blank=True, default='')
    done_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'telegram_sent_messages'
        indexes = [
            models.Index(fields=['source_type', 'source_id'], name='tg_sent_source_idx'),
            models.Index(fields=['state', 'due_at'], name='tg_sent_due_idx'),
            models.Index(fields=['sent_at'], name='tg_sent_at_idx'),
        ]
        constraints = [
            models.UniqueConstraint(fields=['chat_id', 'message_id'], name='tg_sent_chat_msg_uniq'),
        ]

    def __str__(self):
        return f'{self.purpose} {self.source_type}#{self.source_id} {self.state}'


# =====================================================
# TÁC VỤ NỀN – Nhật ký chạy job và trạng thái cảnh báo hệ thống
# =====================================================
class JobRun(models.Model):
    STATUS_RUNNING = 'running'
    STATUS_OK = 'ok'
    STATUS_FAILED = 'failed'
    STATUS_CHOICES = [
        (STATUS_RUNNING, 'Đang chạy'),
        (STATUS_OK, 'Thành công'),
        (STATUS_FAILED, 'Lỗi'),
    ]
    TRIGGER_SCHEDULE = 'schedule'
    TRIGGER_MANUAL = 'manual'
    TRIGGER_CHOICES = [
        (TRIGGER_SCHEDULE, 'Theo lịch'),
        (TRIGGER_MANUAL, 'Chạy tay'),
    ]

    job = models.CharField(max_length=40, db_index=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_RUNNING, db_index=True)
    trigger = models.CharField(max_length=20, choices=TRIGGER_CHOICES, default=TRIGGER_SCHEDULE)
    started_at = models.DateTimeField(db_index=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    duration_ms = models.PositiveIntegerField(null=True, blank=True)
    detail = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'job_runs'
        ordering = ['-started_at', '-id']
        indexes = [models.Index(fields=['job', '-started_at'], name='job_runs_job_started_idx')]

    def __str__(self):
        return f'{self.job} {self.status} {self.started_at}'


class SystemAlertState(models.Model):
    """Một dòng cho mỗi loại cảnh báo. Dùng để chống gửi lặp và báo khi đã ổn."""

    key = models.CharField(max_length=80, unique=True)
    active = models.BooleanField(default=False, db_index=True)
    message = models.TextField(blank=True, default='')
    first_seen_at = models.DateTimeField(null=True, blank=True)
    last_sent_at = models.DateTimeField(null=True, blank=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'system_alert_states'
        ordering = ['key']

    def __str__(self):
        return f'{self.key} {"active" if self.active else "ok"}'


# =====================================================
# BACKUP GOOGLE DRIVE – Đẩy bản backup lên Shared Drive bằng service account
# =====================================================
class BackupDriveSettings(models.Model):
    is_active = models.BooleanField(default=False, help_text='Tự đẩy bản backup mới lên Google Drive')
    credentials = models.TextField(blank=True, default='', help_text='Khóa JSON service account (đã mã hóa)')
    service_account_email = models.CharField(max_length=255, blank=True, default='')
    folder_id = models.CharField(max_length=128, blank=True, default='', help_text='ID thư mục trong Shared Drive')
    folder_name = models.CharField(max_length=255, blank=True, default='')
    drive_id = models.CharField(max_length=128, blank=True, default='', help_text='ID Shared Drive chứa thư mục')
    keep_count = models.PositiveSmallIntegerField(default=15, help_text='Số bản giữ lại trên Drive')
    last_check_at = models.DateTimeField(null=True, blank=True)
    last_check_ok = models.BooleanField(default=False)
    last_error = models.TextField(blank=True, default='')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'backup_drive_settings'

    def __str__(self):
        return 'Google Drive'


class MediaDriveState(models.Model):
    """Sao lưu thư mục media (ảnh hiện trường, PDF, tài liệu) lên Google Drive — singleton pk=1 (2026-11-12).

    Bản backup chỉ chứa database; file trong MEDIA_ROOT được đẩy từng file (chỉ file mới / đã đổi) vào
    thư mục con «media» của thư mục backup. Dùng chung xác thực + thư mục của BackupDriveSettings.
    Bảng riêng, đọc qua services/gdrive_media._tables_ready: worker chạy code mới trước migrate không lỗi.
    """

    is_active = models.BooleanField(default=False, help_text='Tự đẩy ảnh / file mới lên Google Drive')
    folder_id = models.CharField(max_length=128, blank=True, default='', help_text='ID thư mục con «media» trên Drive')
    parent_folder_id = models.CharField(
        max_length=128, blank=True, default='',
        help_text='Thư mục backup lúc tạo thư mục con — đổi thư mục backup thì tạo lại',
    )
    last_run_at = models.DateTimeField(null=True, blank=True)
    last_ok = models.BooleanField(default=False)
    last_error = models.TextField(blank=True, default='')
    scan_files = models.PositiveIntegerField(default=0, help_text='Số file trên máy chủ ở lần quét cuối')
    scan_bytes = models.BigIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'media_drive_state'

    def __str__(self):
        return 'Sao lưu media lên Google Drive'


class MediaDriveFile(models.Model):
    """Một file trong MEDIA_ROOT đã / chưa lên Drive. `path` tương đối MEDIA_ROOT, dấu / ."""

    path = models.CharField(max_length=500)
    # unique trên băm SHA-1 của path: MySQL không cho unique CharField > 255 ký tự (mysql.W003)
    path_hash = models.CharField(max_length=40, unique=True, editable=False)
    size = models.BigIntegerField(default=0)
    mtime = models.FloatField(default=0)
    drive_file_id = models.CharField(max_length=128, blank=True, default='')
    uploaded_at = models.DateTimeField(null=True, blank=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    last_attempt_at = models.DateTimeField(null=True, blank=True)
    error = models.TextField(blank=True, default='')
    missing_since = models.DateTimeField(
        null=True, blank=True, help_text='File đã xóa khỏi máy chủ — bản trên Drive giữ thêm một thời gian',
    )

    class Meta:
        db_table = 'media_drive_files'

    @staticmethod
    def hash_path(path):
        import hashlib
        return hashlib.sha1(path.encode('utf-8')).hexdigest()

    def save(self, *args, **kwargs):
        self.path_hash = self.hash_path(self.path)
        super().save(*args, **kwargs)

    def __str__(self):
        return self.path


class GeminiSettings(models.Model):
    """Cài đặt Google Gemini (singleton pk=1) — dịch tài liệu ở công cụ PDF sang Word / Excel.

    Đọc qua services/gemini_translate.get_settings (có kiểm tra bảng): worker nền chạy code mới
    trước khi migrate không được lỗi.
    """

    api_key = models.CharField(max_length=512, blank=True, default='', help_text='API key đã mã hóa (secret_box)')
    # 'auto' = chọn theo hạn mức gói miễn phí (services/gemini_models.py); hoặc tên model chọn tay.
    model = models.CharField(max_length=64, blank=True, default='auto', help_text='Model dùng để dịch')
    ocr_model = models.CharField(max_length=64, blank=True, default='auto', help_text='Model dùng để OCR PDF scan')
    chat_model = models.CharField(max_length=64, blank=True, default='auto', help_text='Model dùng cho Trợ lý tra cứu')
    # Trợ lý tra cứu (services/assistant/): một câu hỏi tốn 2–4 request Gemini.
    chat_enabled = models.BooleanField(default=True, help_text='Bật Trợ lý tra cứu')
    chat_user_daily_limit = models.PositiveIntegerField(default=30, help_text='Số câu hỏi / người / ngày')
    chat_daily_budget = models.PositiveIntegerField(
        default=300, help_text='Số request Gemini / ngày dành cho trợ lý (chừa phần còn lại cho dịch / OCR)',
    )
    key_ok = models.BooleanField(null=True, blank=True, help_text='Kết quả lần kiểm tra key gần nhất')
    key_checked_at = models.DateTimeField(null=True, blank=True)
    updated_by = models.CharField(max_length=150, blank=True, default='')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'gemini_settings'

    def __str__(self):
        return 'Cài đặt Gemini'


class CompanyProfile(models.Model):
    """Thông tin công ty (singleton pk=1): tên, địa chỉ, hotline, logo — Hệ thống → Cài đặt → Liên hệ.

    Dùng cho trang Đăng nhập, favicon và đầu mọi báo cáo xuất (Excel / PDF / In).
    Logo lưu thẳng trong CSDL (PNG đã thu nhỏ, vài chục KB) để nằm trong bản backup — backup không chứa media/.
    Đọc qua services/company_profile.get_profile (có kiểm tra bảng).
    """

    name = models.CharField(max_length=200, blank=True, default='')
    address = models.CharField(max_length=300, blank=True, default='')
    hotline = models.CharField(max_length=100, blank=True, default='')
    # Đầu menu (sidebar): tên ứng dụng, tên viết tắt khi thu gọn, website thay dòng chữ dưới tên
    app_title = models.CharField(max_length=100, blank=True, default='')
    app_short = models.CharField(max_length=12, blank=True, default='')
    website = models.CharField(max_length=200, blank=True, default='')
    login_logo_size = models.PositiveSmallIntegerField(default=76, help_text='Chiều cao logo trang Đăng nhập (px)')
    logo = models.BinaryField(null=True, blank=True)
    logo_version = models.CharField(max_length=32, blank=True, default='', help_text='Mã băm logo — đổi logo = đổi URL')
    updated_by = models.CharField(max_length=150, blank=True, default='')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'company_profile'

    def __str__(self):
        return 'Thông tin công ty'


class LoginThemeSettings(models.Model):
    """Chủ đề trang Đăng nhập theo ngày lễ (singleton pk=1) — services/login_theme.py.

    mode: auto = tự chọn theo ngày · manual = luôn dùng `manual_key` · off = giao diện thường.
    """

    MODE_CHOICES = [('auto', 'Tự động theo ngày'), ('manual', 'Chọn tay'), ('off', 'Tắt')]

    mode = models.CharField(max_length=10, choices=MODE_CHOICES, default='auto')
    manual_key = models.CharField(max_length=40, blank=True, default='')
    updated_by = models.CharField(max_length=150, blank=True, default='')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'login_theme_settings'

    def __str__(self):
        return 'Chủ đề trang Đăng nhập'


class LoginTheme(models.Model):
    """Một chủ đề ngày lễ. Chủ đề có sẵn (`builtin`) khai báo trong code, dòng ở đây chỉ giữ phần đã sửa
    (bật, số ngày trước / sau, lời chào, ảnh); chủ đề admin tự thêm lưu đủ mọi trường.
    Ảnh nền: WebP đã nén lưu trong CSDL (nằm trong backup, không phụ thuộc media/).
    """

    CALENDAR_CHOICES = [('solar', 'Dương lịch'), ('lunar', 'Âm lịch')]

    key = models.CharField(max_length=40, unique=True)
    builtin = models.BooleanField(default=False)
    name = models.CharField(max_length=100, blank=True, default='')
    calendar = models.CharField(max_length=5, choices=CALENDAR_CHOICES, default='solar')
    month = models.PositiveSmallIntegerField(default=1)
    day = models.PositiveSmallIntegerField(default=1)
    year = models.PositiveSmallIntegerField(null=True, blank=True, help_text='Chỉ năm này (trống = hằng năm)')
    span_days = models.PositiveSmallIntegerField(default=1, help_text='Số ngày của dịp lễ')
    days_before = models.PositiveSmallIntegerField(default=3)
    days_after = models.PositiveSmallIntegerField(default=0)
    enabled = models.BooleanField(default=True)
    greeting = models.CharField(max_length=150, blank=True, default='')
    decor = models.CharField(max_length=20, blank=True, default='festive')
    image = models.BinaryField(null=True, blank=True)
    image_version = models.CharField(max_length=32, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'login_themes'
        ordering = ['id']

    def __str__(self):
        return self.name or self.key


class AssistantQueryLog(models.Model):
    """Nhật ký Trợ lý tra cứu: câu hỏi, hàm đọc dữ liệu đã gọi, model, thời gian — không lưu câu trả lời.

    Dữ liệu vận hành (không phải dữ liệu nghiệp vụ), ghi ngoài lớp chỉ đọc; giữ 90 ngày.
    """

    STATUS_CHOICES = [
        ('ok', 'Đã trả lời'),
        ('error', 'Lỗi'),
        ('limited', 'Vượt giới hạn'),
        ('cancelled', 'Đã dừng'),
    ]

    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='assistant_queries')
    user_name = models.CharField(max_length=255, blank=True, default='')
    conversation_id = models.CharField(max_length=32, blank=True, default='', db_index=True)
    question = models.TextField(blank=True, default='')
    tools = models.JSONField(default=list, blank=True, help_text='[{name, args, rows, error, ms}]')
    model = models.CharField(max_length=64, blank=True, default='')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='ok', db_index=True)
    error = models.CharField(max_length=300, blank=True, default='')
    requests = models.PositiveSmallIntegerField(default=0, help_text='Số request Gemini')
    input_tokens = models.PositiveIntegerField(default=0)
    output_tokens = models.PositiveIntegerField(default=0)
    duration_ms = models.PositiveIntegerField(default=0)
    blocked_writes = models.PositiveSmallIntegerField(default=0, help_text='Số lệnh ghi bị lớp chỉ đọc chặn')
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'assistant_query_logs'
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.user_name}: {self.question[:40]}'


class UserPasswordState(models.Model):
    """
    Trạng thái mật khẩu của tài khoản đăng nhập (bảng riêng, không thêm cột vào users:
    worker nền đọc users mỗi phút, cột mới chưa migrate sẽ làm hỏng worker).

    - must_change_password: lần đăng nhập tới phải đổi mật khẩu (mật khẩu tạm qua Telegram,
      hoặc admin vừa đặt mật khẩu cho người khác).
    - temp_password: hash mật khẩu tạm của «Quên mật khẩu». Mật khẩu cũ vẫn dùng được
      cho tới khi mật khẩu tạm được dùng; hết hạn sau temp_expires_at.
    - temp_chat_id / temp_message_id: tin Telegram chứa mật khẩu, xóa sau khi đổi mật khẩu.
    """
    user = models.OneToOneField(
        User, on_delete=models.CASCADE, primary_key=True, related_name='password_state',
    )
    must_change_password = models.BooleanField(default=False)
    must_change_reason = models.CharField(max_length=20, blank=True, default='', help_text='temp | admin_set')
    temp_password = models.CharField(max_length=128, blank=True, default='')
    temp_expires_at = models.DateTimeField(null=True, blank=True)
    temp_chat_id = models.BigIntegerField(null=True, blank=True)
    temp_message_id = models.BigIntegerField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'user_password_states'

    def __str__(self):
        return f'{self.user_id}: must_change={self.must_change_password}'


class UserAvatar(models.Model):
    """Ảnh đại diện của tài khoản (bảng riêng — không thêm cột vào users, worker nền đọc users).

    Ảnh WEBP vuông ≤ 256 px lưu trong CSDL (nằm trong backup). `version` = mã băm ảnh: URL ảnh
    mang mã này nên đổi ảnh = URL mới, và chỉ ai đã biết mã (qua API có JWT) mới tải được.
    Đọc / ghi qua services/user_avatar.py (có kiểm bảng).
    """
    user = models.OneToOneField(
        User, on_delete=models.CASCADE, primary_key=True, related_name='avatar',
    )
    image = models.BinaryField()
    version = models.CharField(max_length=32)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'user_avatars'

    def __str__(self):
        return f'Avatar {self.user_id}'


class KpiStaffGroup(models.Model):
    """Nhóm KPI của nhân viên (tab Thống kê KPI) — bảng riêng, không thêm cột vào users.

    'manager' = Quản lý (vd. Trưởng phòng kỹ thuật): vẫn hiện số việc nhưng không chấm điểm,
    không xếp loại, không tính vào KPI trung bình. Đọc / ghi qua services/kpi_groups.py.
    """
    GROUP_CHOICES = [('manager', 'Quản lý — không chấm KPI')]

    user = models.OneToOneField(
        User, on_delete=models.CASCADE, primary_key=True, related_name='kpi_group',
    )
    group = models.CharField(max_length=20, choices=GROUP_CHOICES, default='manager')
    updated_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+',
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'kpi_staff_groups'

    def __str__(self):
        return f'KPI group {self.user_id}: {self.group}'


class WorkPlanSettings(models.Model):
    """Mốc bắt đầu áp kế hoạch gốc (singleton pk=1, ghi bởi migration lúc triển khai).

    Chỉ việc có ngày bắt đầu kế hoạch từ `started_on` trở đi mới chụp kế hoạch gốc; việc cũ / việc
    đang dở lúc triển khai giữ luật KPI cũ (người dùng chốt 2026-11-14: không đổi dữ liệu trước đó).
    """
    started_on = models.DateField()

    class Meta:
        db_table = 'work_plan_settings'


class WorkPlanBaseline(models.Model):
    """Kế hoạch gốc của một việc — bảng riêng, không thêm cột vào bảng phiếu (services/work_plan.py).

    Chụp tự động khi việc bắt đầu (lần lưu đầu tiên sau ngày bắt đầu kế hoạch / lúc hoàn thành), lấy giờ
    kế hoạch TRƯỚC lần sửa đó. Sửa kế hoạch về sau không đổi mốc này, trừ khi «Gia hạn» (có lý do).
    source_type: maintenance (PersonnelTask) · incident · repair · construction · project_task.
    """
    DELAY_REASONS = [
        ('team', 'Do đội'),
        ('customer', 'Khách hàng / chủ nhà'),
        ('material', 'Thiếu vật tư'),
        ('weather', 'Thời tiết'),
        ('other', 'Khác'),
    ]

    source_type = models.CharField(max_length=20)
    source_id = models.PositiveIntegerField()
    planned_start = models.DateTimeField(null=True, blank=True)
    planned_end = models.DateTimeField(help_text='Hạn đang áp (gồm gia hạn)')
    original_end = models.DateTimeField(help_text='Hạn lúc chụp, trước mọi gia hạn')
    extensions = models.JSONField(default=list, blank=True, help_text='[{at, by, by_name, from, to, reason}]')
    captured_at = models.DateTimeField(auto_now_add=True)
    delay_reason = models.CharField(max_length=20, blank=True, default='', choices=DELAY_REASONS)
    delay_note = models.CharField(max_length=255, blank=True, default='')
    delay_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    delay_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'work_plan_baselines'
        unique_together = ('source_type', 'source_id')

    def __str__(self):
        return f'Plan {self.source_type}#{self.source_id}'


class WorkPlanTarget(models.Model):
    """«Số ngày thực hiện» của một việc — thước đo Tiến độ KPI (người dùng chốt 2026-11-19).

    Bảng riêng (không thêm cột vào bảng phiếu hay `work_plan_baselines` — worker đọc các bảng đó):
    - `planned_days`: số người lập phiếu nhập (bước 0,5), lưu cả khi phiếu chưa có ngày bắt đầu; sửa tự do
      tới khi việc bắt đầu.
    - `baseline_days`: số đã CHỐT khi chụp kế hoạch gốc (việc bắt đầu); sau đó chỉ đổi qua «Gia hạn».
    Không có dòng / số trống → số ngày dự kiến tính từ ngày bắt đầu → kết thúc như trước.
    """
    source_type = models.CharField(max_length=20)
    source_id = models.PositiveIntegerField()
    planned_days = models.DecimalField(max_digits=5, decimal_places=1, null=True, blank=True)
    baseline_days = models.DecimalField(max_digits=5, decimal_places=1, null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')

    class Meta:
        db_table = 'work_plan_targets'
        unique_together = ('source_type', 'source_id')

    def __str__(self):
        return f'Plan days {self.source_type}#{self.source_id}'


class WorkCompletion(models.Model):
    """
    Lần xác nhận hoàn thành của một việc (Bảo trì, Sự cố, Sửa chữa, Hạng mục nhỏ) — 2026-11-13.

    Tách «Hoàn thành lúc» (giờ thực tế, ghi vào giờ kết thúc của phiếu) khỏi «lúc xác nhận»: xác nhận trễ
    không kéo dài lưới phân công. Bảng riêng (không thêm cột vào 4 bảng phiếu mà worker nền đọc mỗi phút),
    đọc / ghi qua services/work_completion.py (có kiểm tra bảng). Mở lại phiếu → xóa dòng.
    """
    source_type = models.CharField(max_length=20, help_text='maintenance | incident | repair | construction')
    source_id = models.PositiveIntegerField()
    completed_at = models.DateTimeField(help_text='Hoàn thành lúc (giờ thực tế)')
    planned_end = models.DateTimeField(null=True, blank=True, help_text='Giờ kết thúc kế hoạch lúc xác nhận')
    confirmed_at = models.DateTimeField(help_text='Lúc bấm xác nhận')
    confirmed_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+',
    )
    leader = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+',
        help_text='Người phụ trách lúc xác nhận',
    )
    on_behalf = models.BooleanField(default=False, help_text='Người khác xác nhận thay người phụ trách')
    time_entered = models.BooleanField(default=False, help_text='Người xác nhận tự nhập giờ hoàn thành')
    note = models.TextField(blank=True, default='')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'work_completions'
        unique_together = [('source_type', 'source_id')]
        indexes = [
            models.Index(fields=['confirmed_at']),
            models.Index(fields=['leader', 'confirmed_at']),
        ]

    def __str__(self):
        return f'{self.source_type}#{self.source_id} @ {self.completed_at}'


# =====================================================
# SỰ KIỆN & THIỆP MỜI — services/invite_events.py
# =====================================================
class InviteEvent(models.Model):
    """Sự kiện có thiệp mời online (Tất niên, Team building, Sinh nhật công ty, Gala, tiệc mini).

    Thiệp công khai ở tên miền riêng (sukien.…) qua `api/public/invite/<mã>/` — chỉ đọc 2 bảng này.
    `content` = nội dung các khối (lời mời, chương trình, hành trình…), kiểm tra bằng
    invite_events.clean_content. Link chỉ mở khi `is_active` và trong [valid_from, valid_to];
    trước đó = «Thiệp sẽ mở…», sau đó = trang cảm ơn.
    """

    EFFECT_CHOICES = [('strong', 'Mạnh'), ('soft', 'Nhẹ'), ('off', 'Tắt')]

    slug = models.CharField(max_length=60, unique=True, help_text='Đường dẫn link chung')
    title = models.CharField(max_length=200)
    layout = models.CharField(max_length=20, default='led', help_text='Mẫu thiệp — invite_events.LAYOUT_PALETTES')
    palette = models.CharField(max_length=30, blank=True, default='')
    effects = models.CharField(max_length=10, choices=EFFECT_CHOICES, default='strong')
    is_active = models.BooleanField(default=False, help_text='Bật = link hoạt động trong thời gian hiệu lực')
    valid_from = models.DateTimeField(null=True, blank=True, help_text='Link mở từ')
    valid_to = models.DateTimeField(null=True, blank=True, help_text='Sau mốc này link thành trang cảm ơn')
    rsvp_deadline = models.DateTimeField(null=True, blank=True)
    start_at = models.DateTimeField(null=True, blank=True, help_text='Giờ đón khách / bắt đầu')
    end_at = models.DateTimeField(null=True, blank=True)
    venue = models.CharField(max_length=200, blank=True, default='')
    address = models.CharField(max_length=300, blank=True, default='')
    map_url = models.CharField(max_length=500, blank=True, default='')
    dress_code = models.CharField(max_length=200, blank=True, default='')
    content = models.JSONField(default=dict, blank=True)
    # GĐ2 — gửi thiệp / nhắc / báo ban tổ chức qua Telegram (services/invite_telegram.py)
    remind_rsvp_days = models.PositiveSmallIntegerField(default=2, help_text='Nhắc người chưa xác nhận N ngày trước hạn; 0 = tắt')
    remind_event_days = models.PositiveSmallIntegerField(default=1, help_text='Nhắc người tham dự N ngày trước sự kiện; 0 = tắt')
    notify_user_ids = models.JSONField(default=list, blank=True, help_text='Người nhận báo cáo phản hồi (Telegram)')
    daily_summary = models.BooleanField(default=True, help_text='Tóm tắt phản hồi mỗi sáng cho ban tổ chức')
    rsvp_notified_until = models.DateTimeField(null=True, blank=True)
    summary_sent_on = models.DateField(null=True, blank=True)
    # GĐ3 — ảnh nền riêng (WebP trong CSDL, nằm trong backup); trống = nền mặc định của mẫu
    background = models.BinaryField(null=True, blank=True)
    background_version = models.CharField(max_length=32, blank=True, default='')
    background_dim = models.PositiveSmallIntegerField(default=55, help_text='Độ tối lớp phủ trên ảnh nền (%)')
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'invite_events'
        ordering = ['-start_at', '-id']

    def __str__(self):
        return self.title


class InviteGuest(models.Model):
    """Khách mời của một sự kiện: link + QR riêng theo `code` (ngẫu nhiên, không đoán được)."""

    GROUP_CHOICES = [
        ('internal', 'Nội bộ'),
        ('customer', 'Khách hàng'),
        ('partner', 'Đối tác'),
        ('vip', 'VIP'),
    ]
    RSVP_CHOICES = [('pending', 'Chưa trả lời'), ('yes', 'Tham dự'), ('no', 'Không tham dự')]

    event = models.ForeignKey(InviteEvent, on_delete=models.CASCADE, related_name='guests')
    code = models.CharField(max_length=16, unique=True)
    salutation = models.CharField(max_length=20, blank=True, default='')
    name = models.CharField(max_length=150)
    title = models.CharField(max_length=150, blank=True, default='', help_text='Chức vụ')
    company = models.CharField(max_length=200, blank=True, default='')
    phone = models.CharField(max_length=30, blank=True, default='')
    group = models.CharField(max_length=20, choices=GROUP_CHOICES, default='customer')
    table_no = models.CharField(max_length=20, blank=True, default='')
    staff = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+',
        help_text='Hồ sơ nhân viên (khách nội bộ)',
    )
    internal_note = models.CharField(max_length=300, blank=True, default='', help_text='Ghi chú của ban tổ chức')
    first_viewed_at = models.DateTimeField(null=True, blank=True)
    last_viewed_at = models.DateTimeField(null=True, blank=True)
    view_count = models.PositiveIntegerField(default=0)
    rsvp = models.CharField(max_length=10, choices=RSVP_CHOICES, default='pending')
    rsvp_at = models.DateTimeField(null=True, blank=True)
    rsvp_answers = models.JSONField(default=dict, blank=True)
    rsvp_note = models.CharField(max_length=500, blank=True, default='')
    checkin_at = models.DateTimeField(null=True, blank=True)
    checkin_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    # Gửi thiệp: telegram = bot gửi · manual = nhân sự copy lời mời gửi Zalo / email
    SEND_CHANNEL_CHOICES = [('telegram', 'Telegram'), ('manual', 'Gửi tay')]
    sent_at = models.DateTimeField(null=True, blank=True)
    sent_channel = models.CharField(max_length=10, blank=True, default='')
    send_status = models.CharField(max_length=10, blank=True, default='', help_text='queued | sending | sent | failed')
    send_error = models.CharField(max_length=200, blank=True, default='')
    send_count = models.PositiveSmallIntegerField(default=0)
    reminded_rsvp_at = models.DateTimeField(null=True, blank=True)
    reminded_event_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'invite_guests'
        ordering = ['id']
        # MySQL cho nhiều dòng staff = NULL trong unique → khách ngoài không vướng
        unique_together = [('event', 'staff')]

    def __str__(self):
        return f'{self.name} @ {self.event_id}'


class InviteTemplate(models.Model):
    """«Mẫu của công ty» (GĐ4): khung + bảng màu + hiệu ứng + nội dung + ảnh nền lưu từ một sự kiện,
    dùng lại khi tạo sự kiện mới. Không chứa khách mời, ngày giờ, địa điểm."""

    name = models.CharField(max_length=100)
    layout = models.CharField(max_length=20, default='led')
    palette = models.CharField(max_length=30, blank=True, default='')
    effects = models.CharField(max_length=10, default='strong')
    content = models.JSONField(default=dict, blank=True)
    background = models.BinaryField(null=True, blank=True)
    background_version = models.CharField(max_length=32, blank=True, default='')
    background_dim = models.PositiveSmallIntegerField(default=55)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'invite_templates'
        ordering = ['name', 'id']

    def __str__(self):
        return self.name


class InviteAlbumPhoto(models.Model):
    """Album ảnh trang cảm ơn sau sự kiện (GĐ4). WebP trong CSDL: bản xem ≤ 1600 px + ảnh nhỏ ≤ 480 px."""

    event = models.ForeignKey(InviteEvent, on_delete=models.CASCADE, related_name='album')
    image = models.BinaryField()
    thumb = models.BinaryField()
    version = models.CharField(max_length=32)
    caption = models.CharField(max_length=200, blank=True, default='')
    position = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'invite_album_photos'
        ordering = ['position', 'id']


class Announcement(models.Model):
    """Thông báo nghỉ lễ / sự kiện trong năm (trang Thông báo, 2026-11-27).

    Một thông báo = một poster, hai bản (nhân viên / khách hàng) dựng từ cùng dữ liệu. Danh mục dịp,
    ngày theo luật, tự điền ngày nghỉ từ PublicHoliday: services/announcements.py. `content` chỉ nhận
    khóa của announcements.clean_content. Mẫu poster (`layout`) nằm ở frontend
    (pages/announcements/templates) — backend chỉ kiểm dạng mã.
    """

    STATUS_CHOICES = [('draft', 'Nháp'), ('ready', 'Đã chốt')]

    theme = models.CharField(max_length=30, help_text='Dịp — announcements.THEMES')
    year = models.PositiveSmallIntegerField()
    title = models.CharField(max_length=200)
    layout = models.CharField(max_length=30, blank=True, default='', help_text='Mẫu poster (frontend)')
    start_date = models.DateField(null=True, blank=True, help_text='Nghỉ từ ngày')
    end_date = models.DateField(null=True, blank=True, help_text='Đến hết ngày')
    return_date = models.DateField(null=True, blank=True, help_text='Ngày làm việc lại')
    content = models.JSONField(default=dict, blank=True)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default='draft')
    # GĐ2 — ảnh nền riêng (WebP trong CSDL, nằm trong backup) cho các mẫu «Ảnh nền»
    background = models.BinaryField(null=True, blank=True)
    background_version = models.CharField(max_length=32, blank=True, default='')
    background_dim = models.PositiveSmallIntegerField(default=45, help_text='Độ tối lớp phủ trên ảnh nền (%)')
    # GĐ3 — ảnh poster đã dựng (JPEG 1080×1350, trình duyệt dựng rồi tải lên) cho Telegram + link công khai
    image_staff = models.BinaryField(null=True, blank=True)
    image_cust = models.BinaryField(null=True, blank=True)
    image_version = models.CharField(max_length=32, blank=True, default='')
    public_code = models.CharField(max_length=16, blank=True, default='', db_index=True, help_text='Mã link công khai /tb/<mã>')
    is_public = models.BooleanField(default=False, help_text='Bật = link công khai cho khách hoạt động')
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'announcements'
        ordering = ['-year', 'start_date', 'id']
        indexes = [models.Index(fields=['year', 'theme'])]

    def __str__(self):
        return self.title


class AnnouncementTemplate(models.Model):
    """«Mẫu của công ty» cho trang Thông báo (GĐ2): mẫu poster + lời gửi / lời chúc / hotline / người trực + ảnh nền.
    Không gồm ngày nghỉ, tiêu đề poster (theo năm). `theme` trống = dùng cho mọi dịp."""

    name = models.CharField(max_length=100)
    theme = models.CharField(max_length=30, blank=True, default='')
    layout = models.CharField(max_length=30, blank=True, default='')
    content = models.JSONField(default=dict, blank=True)
    background = models.BinaryField(null=True, blank=True)
    background_version = models.CharField(max_length=32, blank=True, default='')
    background_dim = models.PositiveSmallIntegerField(default=45)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'announcement_templates'
        ordering = ['name', 'id']

    def __str__(self):
        return self.name


class AnnouncementSend(models.Model):
    """Gửi thông báo cho một nhân viên qua bot (GĐ3). `person` = hồ sơ nhân viên (chat theo
    announce_share.chat_user: chính hồ sơ hoặc tài khoản đăng nhập trỏ tới nó). `channel` = kênh đã gửi
    (telegram | zalo; '' = bản gửi trước 2026-12-04, khi chỉ có Telegram)."""

    STATUS_CHOICES = [('queued', 'Chờ gửi'), ('sending', 'Đang gửi'), ('sent', 'Đã gửi'), ('failed', 'Lỗi')]

    announcement = models.ForeignKey(Announcement, on_delete=models.CASCADE, related_name='sends')
    person = models.ForeignKey(User, on_delete=models.CASCADE, related_name='+')
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default='queued')
    error = models.CharField(max_length=200, blank=True, default='')
    sent_at = models.DateTimeField(null=True, blank=True)
    send_count = models.PositiveSmallIntegerField(default=0)
    channel = models.CharField(max_length=10, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'announcement_sends'
        unique_together = [('announcement', 'person')]



# =====================================================
# THIỆP CHÚC MỪNG (2026-12-04) — tab «Thiệp chúc mừng» trong trang Sự kiện. Luật: services/greetings.py
# =====================================================

class GreetingSettings(models.Model):
    """Cài đặt thiệp chúc mừng (singleton pk=1). `types` = {loại: {enabled, send_time, template, eyebrow,
    headline, message}} cho sinh nhật / kỷ niệm năm làm việc / chào mừng nhân viên mới / tuyên dương."""

    show_company = models.BooleanField(default=True)
    show_logo = models.BooleanField(default=True)
    company_label = models.CharField(max_length=80, blank=True, default='',
                                     help_text='Tên công ty trong lời chúc ({cong_ty}); trống = tên ngắn ở Cài đặt')
    types = models.JSONField(default=dict, blank=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')

    class Meta:
        db_table = 'greeting_settings'


class GreetingCard(models.Model):
    """Một thiệp gửi riêng cho một nhân viên (hồ sơ). Thiệp tự động chỉ thành dòng khi tới giờ gửi hoặc khi
    người quản lý sửa / bỏ qua trước (`auto_key` = loại:hồ sơ:ngày, chống tạo trùng); thiệp tuyên dương do
    người quản lý lập. `image` = ảnh JPEG đã gửi (dựng lúc gửi)."""

    KIND_CHOICES = [
        ('birthday', 'Sinh nhật'), ('anniversary', 'Kỷ niệm năm làm việc'),
        ('welcome', 'Chào mừng nhân viên mới'), ('commend', 'Tuyên dương / khen thưởng'),
    ]
    STATUS_CHOICES = [
        ('scheduled', 'Chờ gửi'), ('sending', 'Đang gửi'), ('sent', 'Đã gửi'),
        ('failed', 'Lỗi'), ('skipped', 'Bỏ qua'),
    ]

    kind = models.CharField(max_length=20, choices=KIND_CHOICES)
    person = models.ForeignKey(User, on_delete=models.CASCADE, related_name='+')
    occasion_date = models.DateField()
    send_at = models.DateTimeField(null=True, blank=True, help_text='Trống = theo giờ gửi của loại thiệp')
    auto_key = models.CharField(max_length=60, unique=True, null=True, blank=True)
    years = models.PositiveSmallIntegerField(null=True, blank=True)
    repeat_yearly = models.BooleanField(default=False, help_text='Gửi xong thì tự lập thiệp cùng ngày năm sau')
    template = models.CharField(max_length=40, blank=True, default='')
    eyebrow = models.CharField(max_length=60, blank=True, default='')
    headline = models.CharField(max_length=120, blank=True, default='')
    message = models.TextField(blank=True, default='')
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default='scheduled', db_index=True)
    channel = models.CharField(max_length=10, blank=True, default='')
    error = models.CharField(max_length=200, blank=True, default='')
    sent_at = models.DateTimeField(null=True, blank=True)
    image = models.BinaryField(null=True, blank=True)
    image_version = models.CharField(max_length=32, blank=True, default='')
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'greeting_cards'
        ordering = ['-occasion_date', '-id']
        indexes = [models.Index(fields=['status', 'occasion_date'], name='greeting_status_date_idx')]


# =====================================================
# KHÁCH HÀNG (2026-11-28, GĐ1) — Nhóm → Khách hàng → Công trình
# Bảng riêng, chưa có cột nào trên phiếu / công trình (liên kết ở GĐ2). Luật: services/customers.py
# =====================================================
class CustomerGroup(models.Model):
    name = models.CharField(max_length=100, unique=True)
    color = models.CharField(max_length=20, blank=True, default='', help_text='Mã màu nhãn (#rrggbb), trống = mặc định')
    sort_order = models.PositiveSmallIntegerField(default=0)
    description = models.CharField(max_length=255, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'customer_groups'
        ordering = ['sort_order', 'name']

    def __str__(self):
        return self.name


class Customer(models.Model):
    KIND_COMPANY = 'company'
    KIND_PERSON = 'person'
    KIND_CHOICES = [(KIND_COMPANY, 'Doanh nghiệp / tổ chức'), (KIND_PERSON, 'Cá nhân')]
    STATUS_CHOICES = [('active', 'Đang hợp tác'), ('inactive', 'Ngừng hợp tác')]

    code = models.CharField(max_length=20, unique=True, help_text='Mã khách hàng KH-0001 (tự cấp)')
    name = models.CharField(max_length=255, db_index=True)
    kind = models.CharField(max_length=10, choices=KIND_CHOICES, default=KIND_COMPANY)
    group = models.ForeignKey(CustomerGroup, on_delete=models.SET_NULL, null=True, blank=True, related_name='customers')
    tax_code = models.CharField(max_length=30, blank=True, default='')
    address = models.TextField(blank=True, default='')
    phone = models.CharField(max_length=50, blank=True, default='')
    email = models.CharField(max_length=254, blank=True, default='')
    note = models.TextField(blank=True, default='')
    # Các tên đã gõ trên phiếu cũ (Sửa chữa, Hạng mục nhỏ…) — dùng để gắn phiếu vào khách hàng (GĐ2)
    aliases = models.JSONField(default=list, blank=True)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default='active', db_index=True)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'customers'
        ordering = ['name']

    def __str__(self):
        return f'{self.code} - {self.name}'


class CustomerContact(models.Model):
    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name='contacts')
    name = models.CharField(max_length=150)
    position = models.CharField(max_length=100, blank=True, default='')
    phone = models.CharField(max_length=50, blank=True, default='')
    email = models.CharField(max_length=254, blank=True, default='')
    note = models.CharField(max_length=255, blank=True, default='')
    is_primary = models.BooleanField(default=False)
    sort_order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        db_table = 'customer_contacts'
        ordering = ['-is_primary', 'sort_order', 'id']

    def __str__(self):
        return self.name


class CustomerLink(models.Model):
    """Gắn công trình / phiếu vào khách hàng (GĐ2, 2026-11-28). Bảng riêng (kind + object_id), KHÔNG thêm cột
    vào buildings / repairs / construction_works / projects / warranty_projects — worker nền đọc các bảng đó.
    `customer` trống = đã xác nhận «không thuộc khách hàng nào» (không tự gắn lại). Sự cố, Bảo trì suy theo
    công trình (kind building). Luật: services/customer_links.py."""

    KIND_CHOICES = [
        ('building', 'Công trình bảo trì'),
        ('repair', 'Sửa chữa'),
        ('construction', 'Hạng mục nhỏ'),
        ('project', 'Dự án'),
        ('warranty', 'Công trình bảo hành'),
    ]
    METHOD_CHOICES = [('auto', 'Tự gắn theo tên'), ('manual', 'Chọn tay'), ('site', 'Theo công trình')]

    kind = models.CharField(max_length=20, choices=KIND_CHOICES)
    object_id = models.PositiveIntegerField()
    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, null=True, blank=True, related_name='links')
    method = models.CharField(max_length=10, choices=METHOD_CHOICES, default='manual')
    linked_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    linked_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'customer_links'
        constraints = [models.UniqueConstraint(fields=['kind', 'object_id'], name='customer_link_unique_object')]
        indexes = [models.Index(fields=['customer', 'kind'], name='customer_link_cust_kind_idx')]


class SiteContact(models.Model):
    """Người liên hệ tại một công trình (2026-12-03) — mỗi cửa hàng / công trình một SĐT riêng, khác liên hệ chung
    của khách hàng. Bảng riêng, không thêm cột vào `buildings` (worker nền đọc bảng đó)."""

    building = models.ForeignKey(Building, on_delete=models.CASCADE, related_name='site_contacts')
    name = models.CharField(max_length=120)
    position = models.CharField(max_length=120, blank=True, default='')
    phone = models.CharField(max_length=40, blank=True, default='')
    note = models.CharField(max_length=255, blank=True, default='')
    is_primary = models.BooleanField(default=False)
    sort_order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        db_table = 'site_contacts'
        ordering = ['-is_primary', 'sort_order', 'id']


class WorkSite(models.Model):
    """Công trình của phiếu Sửa chữa / Hạng mục nhỏ (2026-12-03) — hai loại phiếu chỉ có tên công trình gõ tay.
    Dự án dùng khóa `Project.building` sẵn có. Bảng riêng (kind + object_id), không thêm cột vào repairs /
    construction_works. Luật: services/customer_sites.py."""

    KIND_CHOICES = [('repair', 'Sửa chữa'), ('construction', 'Hạng mục nhỏ')]

    kind = models.CharField(max_length=20, choices=KIND_CHOICES)
    object_id = models.PositiveIntegerField()
    building = models.ForeignKey(Building, on_delete=models.CASCADE, related_name='work_sites')
    linked_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'work_sites'
        constraints = [models.UniqueConstraint(fields=['kind', 'object_id'], name='work_site_unique_object')]
        indexes = [models.Index(fields=['building', 'kind'], name='work_site_building_kind_idx')]


class RepairCostNote(models.Model):
    """Lý do thực thu lệch chi phí dự kiến của phiếu Sửa chữa thu phí (lộ trình E6, 2026-12-03,
    services/repair_cost_note.py). Bảng riêng — không thêm cột vào `repairs` (worker nền đọc bảng đó)."""

    repair = models.OneToOneField(Repair, on_delete=models.CASCADE, related_name='cost_note')
    reason = models.TextField()
    created_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+',
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'repair_cost_notes'

    def __str__(self):
        return f'Lý do giá #{self.repair_id}'


class RepairCode(models.Model):
    """Mã phiếu Sửa chữa máy tự cấp `SC-<viết tắt công trình>-<YY>-<STT>` (2026-12-03, services/repair_code.py).
    Bảng riêng — không thêm cột vào `repairs` (worker nền đọc bảng đó). Phiếu cũ gõ mã tay ở dòng đầu mô tả
    (`SC26-T11-123E`) không có dòng ở đây; mã hiển thị của chúng đọc từ mô tả."""

    repair = models.OneToOneField(Repair, on_delete=models.CASCADE, related_name='code_row')
    code = models.CharField(max_length=64, unique=True)
    prefix = models.CharField(max_length=56, db_index=True, help_text='SC-<viết tắt>-<YY>')
    abbrev = models.CharField(max_length=48, db_index=True, blank=True, default='',
                              help_text='Viết tắt riêng của công trình (trùng thì thêm chữ của từ cuối)')
    site_key = models.CharField(max_length=255, db_index=True, blank=True, default='',
                                help_text='Tên công trình chuẩn hóa — mỗi công trình một viết tắt')
    seq = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'repair_codes'
        constraints = [models.UniqueConstraint(fields=['prefix', 'seq'], name='repair_code_prefix_seq')]

    def __str__(self):
        return self.code


class MaintenanceRoundWaiver(models.Model):
    """Đề xuất bỏ / gộp một đợt bảo trì trễ (lộ trình D2, 2026-12-04, services/round_waivers.py).

    Một dòng / (hợp đồng, số đợt). Đợt «Đã duyệt» không còn tính tới hạn / quá hạn — đợt kế tiếp
    thành đợt cần theo dõi. Người đề xuất không tự duyệt. Bảng riêng, đọc qua `table_ready()`."""

    KIND_CHOICES = [('skip', 'Bỏ đợt'), ('merge', 'Gộp vào đợt sau')]
    STATUS_CHOICES = [('pending', 'Chờ duyệt'), ('approved', 'Đã duyệt'), ('rejected', 'Từ chối')]

    schedule = models.ForeignKey(MaintenanceSchedule, on_delete=models.CASCADE, related_name='round_waivers')
    dot = models.PositiveIntegerField()
    kind = models.CharField(max_length=10, choices=KIND_CHOICES, default='skip')
    reason = models.TextField()
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default='pending', db_index=True)
    requested_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    requested_at = models.DateTimeField(auto_now_add=True)
    reviewed_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    reviewed_at = models.DateTimeField(null=True, blank=True)
    review_note = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'maintenance_round_waivers'
        constraints = [models.UniqueConstraint(fields=['schedule', 'dot'], name='round_waiver_schedule_dot')]

    def __str__(self):
        return f'Waiver {self.schedule_id}#{self.dot} {self.status}'


class MaintenanceMakeupRound(models.Model):
    """Việc Điều phối làm bù một đợt còn nợ của HĐ đã hết hạn (2026-12-05, services/round_debts.py).

    Việc làm sau ngày hết HĐ không thuộc kỳ HĐ nào theo ngày → bảng này gắn nó về đúng (HĐ, đợt).
    Một việc / dòng. Bảng riêng, đọc qua `round_debts.table_ready()`. Khóa DO_NOTHING + không ràng buộc
    DB: xóa việc / HĐ không truy vấn bảng này (máy chưa migrate vẫn xóa được); dòng mồ côi bị bỏ qua khi
    đọc và dọn bằng signal post_delete của PersonnelTask."""

    task = models.OneToOneField(
        'PersonnelTask', on_delete=models.DO_NOTHING, db_constraint=False, related_name='makeup_round',
    )
    schedule = models.ForeignKey(
        MaintenanceSchedule, on_delete=models.DO_NOTHING, db_constraint=False, related_name='makeup_rounds',
    )
    dot = models.PositiveIntegerField()
    created_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'maintenance_makeup_rounds'

    def __str__(self):
        return f'Makeup {self.schedule_id}#{self.dot} task {self.task_id}'


class ZaloSettings(models.Model):
    """Bot Zalo (singleton pk=1, services/zalo_service.py). Bảng riêng: worker Telegram không đọc bảng này.

    Giai đoạn thử nghiệm: token, trạng thái bot, cách nhận tin. Gửi việc / liên kết nhân viên làm ở GĐ1+."""

    is_active = models.BooleanField(default=False, help_text='Bật bot Zalo: nhận tin (poller / webhook) + gửi tin công việc')
    bot_token = models.TextField(blank=True, default='', help_text='Token bot, mã hóa bằng secret_box')
    bot_ok = models.BooleanField(default=False)
    bot_id = models.CharField(max_length=64, blank=True, default='')
    bot_name = models.CharField(max_length=128, blank=True, default='')
    bot_checked_at = models.DateTimeField(null=True, blank=True)
    webhook_on = models.BooleanField(default=False)
    last_update_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'zalo_settings'

    def __str__(self):
        return 'Cài đặt bot Zalo'


class MessagingSettings(models.Model):
    """Bật / tắt kênh gửi tin công việc (singleton pk=1, services/messaging.py).

    Kênh Zalo = ZaloSettings.is_active. Bảng riêng: không thêm cột vào telegram_settings (worker đọc bảng đó)."""

    telegram_enabled = models.BooleanField(default=True, help_text='Gửi tin công việc qua Telegram')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'messaging_settings'

    def __str__(self):
        return 'Kênh gửi tin'


class ZaloChat(models.Model):
    """Người đã nhắn bot Zalo (chat id do Zalo cấp). GĐ1 sẽ gắn với nhân viên qua mã liên kết."""

    chat_id = models.CharField(max_length=128, unique=True)
    chat_type = models.CharField(max_length=16, blank=True, default='')
    display_name = models.CharField(max_length=255, blank=True, default='')
    user = models.ForeignKey(
        'User', null=True, blank=True, on_delete=models.SET_NULL, related_name='zalo_chats',
    )
    first_seen_at = models.DateTimeField(auto_now_add=True)
    last_in_at = models.DateTimeField(null=True, blank=True)
    last_out_at = models.DateTimeField(null=True, blank=True)
    last_out_ok = models.BooleanField(null=True, blank=True)
    linked_at = models.DateTimeField(null=True, blank=True)
    prefer = models.BooleanField(
        default=False, help_text='Người có cả Telegram: nhận ở Zalo thay vì Telegram (kênh chính, services/messaging.py)',
    )

    class Meta:
        db_table = 'zalo_chats'
        ordering = ['-last_in_at']

    def __str__(self):
        return self.display_name or self.chat_id


class ZaloMessageLog(models.Model):
    """Nhật ký tin Zalo đến / đi (giữ tối đa zalo_service.LOG_KEEP dòng). Không lưu token."""

    DIR_IN = 'in'
    DIR_OUT = 'out'
    DIR_CHOICES = [(DIR_IN, 'Đến'), (DIR_OUT, 'Đi')]

    direction = models.CharField(max_length=3, choices=DIR_CHOICES)
    chat_id = models.CharField(max_length=128, blank=True, default='')
    display_name = models.CharField(max_length=255, blank=True, default='')
    kind = models.CharField(max_length=40, blank=True, default='', help_text='Sự kiện Zalo hoặc loại tin thử')
    ok = models.BooleanField(default=True)
    text = models.TextField(blank=True, default='')
    detail = models.TextField(blank=True, default='', help_text='Lỗi / mô tả kết quả')
    photo_url = models.TextField(blank=True, default='')
    ms = models.PositiveIntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'zalo_message_logs'
        ordering = ['-id']


class WorkReportBotSettings(models.Model):
    """Báo cáo tổng hợp tự gửi qua bot (singleton pk=1; services/work_report_bot.py).

    Báo cáo tuần (tuần trước, gửi vào `weekly_weekday` 0 = Thứ Hai) và / hoặc báo cáo tháng (tháng trước,
    gửi ngày `monthly_day`) lúc `send_time`, cho các tài khoản `recipient_ids` (phải có quyền Xem Báo cáo tổng hợp).
    Báo cáo ngày (chủ app chốt 2026-12-10): mọi ngày lúc `daily_time` (trừ Chủ nhật khi `daily_skip_sunday`),
    kỳ = hôm nay — việc tính tới thời điểm gửi.
    `kinds` trống = mọi loại việc. Bảng riêng — worker đọc qua `tables_ready()`."""

    weekly_enabled = models.BooleanField(default=False)
    weekly_weekday = models.PositiveSmallIntegerField(default=0)
    monthly_enabled = models.BooleanField(default=False)
    monthly_day = models.PositiveSmallIntegerField(default=1)
    send_time = models.TimeField(default='07:30:00')
    daily_enabled = models.BooleanField(default=False)
    daily_time = models.TimeField(default='17:30:00')
    daily_skip_sunday = models.BooleanField(default=True)
    kinds = models.JSONField(default=list, blank=True)
    recipient_ids = models.JSONField(default=list, blank=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')

    class Meta:
        db_table = 'work_report_bot_settings'


# ── Công tác phí (2026-12-11, services/travel_allowance.py) ──
# Bảng riêng — không thêm cột vào buildings / users (worker nền đọc các bảng đó). Đọc qua `tables_ready()`.


class TravelAllowanceRate(models.Model):
    """Mức công tác phí theo phiên bản (bản có `effective_from` lớn nhất ≤ ngày công tác được dùng)."""

    effective_from = models.DateField(unique=True, db_index=True)
    site_half_amount = models.PositiveIntegerField(default=20000, help_text='PC công trình TP.HCM một buổi (đ)')
    site_full_amount = models.PositiveIntegerField(default=40000, help_text='PC công trình TP.HCM cả ngày (đ)')
    lunch_min_km = models.DecimalField(max_digits=6, decimal_places=1, default=25)
    lunch_amount = models.PositiveIntegerField(default=30000)
    km_per_liter = models.DecimalField(max_digits=5, decimal_places=1, default=45)
    fuel_price = models.PositiveIntegerField(default=0, help_text='Giá xăng đ / lít')
    province_per_day = models.PositiveIntegerField(default=120000)
    province_sunday_rest = models.BooleanField(default=True, help_text='Chủ nhật nghỉ lại ở tỉnh vẫn tính')
    sunday_city_normal = models.BooleanField(default=True, help_text='Chủ nhật đi công trình TP.HCM tính như ngày thường')
    night_enabled = models.BooleanField(default=True, help_text='PC tăng ca đêm ở công trình xe máy (ngày thường)')
    night_min_hours = models.DecimalField(max_digits=4, decimal_places=1, default=4, help_text='Từ số giờ này = mức cao')
    night_half_amount = models.PositiveIntegerField(default=20000, help_text='PC đêm dưới mốc giờ (đ)')
    night_full_amount = models.PositiveIntegerField(default=40000, help_text='PC đêm từ mốc giờ trở lên (đ)')
    night_meal_amount = models.PositiveIntegerField(default=30000, help_text='Cơm tối (đ)')
    night_meal_min_km = models.DecimalField(max_digits=6, decimal_places=1, default=25)
    night_meal_near_enabled = models.BooleanField(default=False, help_text='Cơm tối cả công trình dưới mốc km')
    note = models.CharField(max_length=255, blank=True, default='')
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'travel_allowance_rates'
        ordering = ['-effective_from']


class TravelSiteProfile(models.Model):
    """Cách đi + km một chiều từ công ty tới công trình."""

    MODE_CITY = 'city'
    MODE_NEAR = 'near'
    MODE_PROVINCE = 'province'
    MODE_CHOICES = [
        (MODE_CITY, 'Xe máy · TP.HCM'),
        (MODE_NEAR, 'Xe máy · ngoài TP.HCM'),
        (MODE_PROVINCE, 'Công tác tỉnh'),
    ]

    building = models.OneToOneField(Building, on_delete=models.CASCADE, related_name='travel_profile')
    mode = models.CharField(max_length=10, choices=MODE_CHOICES, default=MODE_CITY)
    km_from_company = models.DecimalField(max_digits=6, decimal_places=1, null=True, blank=True)
    updated_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'travel_site_profiles'


class TravelSiteDistance(models.Model):
    """Km giữa hai công trình (nhập tay một lần, dùng lại). Luôn lưu site_a_id < site_b_id."""

    site_a = models.ForeignKey(Building, on_delete=models.CASCADE, related_name='+')
    site_b = models.ForeignKey(Building, on_delete=models.CASCADE, related_name='+')
    km = models.DecimalField(max_digits=6, decimal_places=1)
    updated_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'travel_site_distances'
        constraints = [models.UniqueConstraint(fields=['site_a', 'site_b'], name='travel_distance_unique_pair')]


class TravelAllowanceBotSettings(models.Model):
    """Tự gửi phiếu công tác tuần qua bot cho từng nhân viên (singleton pk=1; services/travel_allowance_bot.py).

    Bật `weekly_enabled` → vào thứ `weekday` (0 = Thứ Hai) lúc `send_time`, mỗi nhân viên có phiếu tuần trước
    nhận ảnh phiếu của chính mình; `include_external` = gửi cả Đội ngoài. Bảng riêng — đọc qua `tables_ready()`."""

    weekly_enabled = models.BooleanField(default=False)
    weekday = models.PositiveSmallIntegerField(default=0)
    send_time = models.TimeField(default='08:00:00')
    include_external = models.BooleanField(default=False)
    # Tên hiển thị các mục phụ cấp do người dùng đặt (site_pc, lunch, night_pc, night_meal) — chung cho cả module
    item_labels = models.JSONField(default=dict, blank=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')

    class Meta:
        db_table = 'travel_allowance_bot_settings'


class TravelDayAmount(models.Model):
    """Người quản lý sửa tay số tiền một mục phụ cấp của một người / một ngày (site_pc, lunch, night_pc,
    night_meal), bắt buộc lý do — thay số tự tính."""

    ITEMS = ('site_pc', 'lunch', 'night_pc', 'night_meal')

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='+')
    work_date = models.DateField()
    item = models.CharField(max_length=20)
    amount = models.PositiveIntegerField()
    note = models.CharField(max_length=255)
    updated_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'travel_day_amounts'
        constraints = [models.UniqueConstraint(fields=['user', 'work_date', 'item'], name='travel_amount_unique')]


class TravelDayOverride(models.Model):
    """Sửa một ngày của một người, bắt buộc lý do: nhập km (vd. trưa về công ty rồi chiều đi lại)
    hoặc đánh dấu Công tác tỉnh (công trình chưa đặt cách đi / thật sự đi tỉnh)."""

    MODE_KM = 'km'
    MODE_PROVINCE = 'province'
    MODE_CHOICES = [(MODE_KM, 'Nhập km'), (MODE_PROVINCE, 'Công tác tỉnh')]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='+')
    work_date = models.DateField()
    mode = models.CharField(max_length=10, choices=MODE_CHOICES, default=MODE_KM)
    km = models.DecimalField(max_digits=6, decimal_places=1, null=True, blank=True)
    note = models.CharField(max_length=255)
    updated_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'travel_day_overrides'
        constraints = [models.UniqueConstraint(fields=['user', 'work_date'], name='travel_override_unique_day')]
