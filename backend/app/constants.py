"""
Application Constants
Centralized constants to avoid hard-coding values throughout the codebase
"""
from django.db import models


# =====================================================
# USER ROLES
# =====================================================
class UserRole:
    """User role constants"""
    ADMIN = 'admin'
    MANAGER = 'manager'
    TECHNICIAN = 'technician'
    PROJECT_MANAGER = 'project_manager'
    OFFICE = 'office'
    SALE = 'sale'

    CHOICES = [
        (ADMIN, 'Administrator'),
        (MANAGER, 'Manager'),
        (TECHNICIAN, 'Technician'),
        (PROJECT_MANAGER, 'Project Manager'),
        (OFFICE, 'Office Staff'),
        (SALE, 'Sale'),
    ]

    # Roles that are NOT allowed to log in via the web UI
    NO_UI_ROLES = [TECHNICIAN]

    # Hồ sơ trang Nhân viên / chấm công (không phải tài khoản tab Quản trị)
    HR_EMPLOYEE_ROLES = [TECHNICIAN]

    # Roles with full admin/manager privileges (bypass permission checks)
    ADMIN_ROLES = [ADMIN, MANAGER]

    @classmethod
    def is_hr_employee(cls, role):
        return role in cls.HR_EMPLOYEE_ROLES

    @classmethod
    def get_all(cls):
        """Get all role codes"""
        return [cls.ADMIN, cls.MANAGER, cls.TECHNICIAN, cls.PROJECT_MANAGER, cls.OFFICE, cls.SALE]
    
    @classmethod
    def is_valid(cls, role):
        """Check if role is valid (built-in or registered in roles table)."""
        if role in cls.get_all():
            return True
        try:
            from app.models import Role
            return Role.objects.filter(code=role, status='active').exists()
        except Exception:
            return False


# =====================================================
# STATUS VALUES
# =====================================================
class Status:
    """Common status values"""
    ACTIVE = 'active'
    INACTIVE = 'inactive'
    PENDING = 'pending'
    COMPLETED = 'completed'
    CANCELLED = 'cancelled'
    DELETED = 'deleted'
    
    CHOICES = [
        (ACTIVE, 'Active'),
        (INACTIVE, 'Inactive'),
        (PENDING, 'Pending'),
        (COMPLETED, 'Completed'),
        (CANCELLED, 'Cancelled'),
        (DELETED, 'Deleted'),
    ]
    
    @classmethod
    def get_active_statuses(cls):
        """Get statuses that indicate active state"""
        return [cls.ACTIVE, cls.PENDING]


# =====================================================
# INCIDENT STATUS
# =====================================================
class IncidentStatus:
    """Incident status values"""
    PENDING = 'pending'
    ASSIGNED = 'assigned'
    IN_PROGRESS = 'in_progress'
    RESOLVED = 'resolved'
    CLOSED = 'closed'
    CANCELLED = 'cancelled'
    
    CHOICES = [
        (PENDING, 'Pending'),
        (ASSIGNED, 'Assigned'),
        (IN_PROGRESS, 'In Progress'),
        (RESOLVED, 'Resolved'),
        (CLOSED, 'Closed'),
        (CANCELLED, 'Cancelled'),
    ]


# =====================================================
# REPAIR STATUS
# =====================================================
class RepairStatus:
    """Repair status values"""
    PENDING = 'pending'
    IN_PROGRESS = 'in_progress'
    COMPLETED = 'completed'
    CANCELLED = 'cancelled'
    
    CHOICES = [
        (PENDING, 'Pending'),
        (IN_PROGRESS, 'In Progress'),
        (COMPLETED, 'Completed'),
        (CANCELLED, 'Cancelled'),
    ]


# =====================================================
# WARRANTY STATUS
# =====================================================
class WarrantyStatus:
    """Warranty status values"""
    IN_WARRANTY = 'in_warranty'
    OUT_OF_WARRANTY = 'out_of_warranty'
    EXPIRED = 'expired'
    
    CHOICES = [
        (IN_WARRANTY, 'In Warranty'),
        (OUT_OF_WARRANTY, 'Out of Warranty'),
        (EXPIRED, 'Expired'),
    ]


# =====================================================
# MAINTENANCE CYCLE
# =====================================================
class MaintenanceCycle:
    """Maintenance cycle values (in months)"""
    THREE_MONTHS = 3
    FOUR_MONTHS = 4
    SIX_MONTHS = 6
    TWELVE_MONTHS = 12
    
    CHOICES = [
        (THREE_MONTHS, '3 Months'),
        (FOUR_MONTHS, '4 Months'),
        (SIX_MONTHS, '6 Months'),
        (TWELVE_MONTHS, '12 Months'),
    ]
    
    @classmethod
    def get_all(cls):
        """Get all cycle values"""
        return [cls.THREE_MONTHS, cls.FOUR_MONTHS, cls.SIX_MONTHS, cls.TWELVE_MONTHS]


# =====================================================
# PERMISSIONS
# =====================================================
class Permission:
    """Permission constants"""
    # Module names
    MODULE_USERS = 'users'
    MODULE_BUILDINGS = 'buildings'
    MODULE_EQUIPMENT = 'equipment'
    MODULE_MAINTENANCE = 'maintenance'
    MODULE_INCIDENTS = 'incidents'
    MODULE_REPAIRS = 'repairs'
    MODULE_REPORTS = 'reports'
    
    # Actions
    ACTION_VIEW = 'view'
    ACTION_CREATE = 'create'
    ACTION_UPDATE = 'update'
    ACTION_DELETE = 'delete'
    ACTION_MANAGE = 'manage'  # Full access
    
    @classmethod
    def get_all_modules(cls):
        """Get all module names"""
        return [
            cls.MODULE_USERS,
            cls.MODULE_BUILDINGS,
            cls.MODULE_EQUIPMENT,
            cls.MODULE_MAINTENANCE,
            cls.MODULE_INCIDENTS,
            cls.MODULE_REPAIRS,
            cls.MODULE_REPORTS,
        ]
    
    @classmethod
    def get_all_actions(cls):
        """Get all action names"""
        return [
            cls.ACTION_VIEW,
            cls.ACTION_CREATE,
            cls.ACTION_UPDATE,
            cls.ACTION_DELETE,
            cls.ACTION_MANAGE,
        ]


# =====================================================
# DEFAULT VALUES
# =====================================================
class Defaults:
    """Default values for various fields"""
    USER_ROLE = UserRole.TECHNICIAN
    USER_STATUS = Status.ACTIVE
    PAGE_SIZE = 20
    MAX_PAGE_SIZE = 100


# =====================================================
# ERROR MESSAGES
# =====================================================
class ErrorMessages:
    """Standard error messages"""
    PERMISSION_DENIED = "You don't have permission to perform this action"
    NOT_FOUND = "Resource not found"
    VALIDATION_ERROR = "Validation error"
    REQUIRED_FIELD = "This field is required"
    INVALID_ROLE = "Invalid user role"
    INVALID_STATUS = "Invalid status value"
    PASSWORD_REQUIRED = "Password is required for new users"
    USERNAME_EXISTS = "Username already exists"
    EMAIL_EXISTS = "Email already exists"
