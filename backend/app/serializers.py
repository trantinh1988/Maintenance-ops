import os
import re
import unicodedata
import logging

from django.db import IntegrityError
from django.utils import timezone
from rest_framework import serializers
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from datetime import date

from .models import (
    User, Role, Department, Organization, Building, SystemType, BuildingSystemType,
    MaintenanceSchedule, MaintenancePlan, MaintenancePlanItem, MaintenanceHistory, MaintenanceLog,
    MaintenanceReport,
    Equipment, EquipmentAsset, EquipmentAssetCategory, EquipmentMovement,
    Incident, IncidentEquipment, IncidentAssignment, UserBuildingAssignment, PersonnelTask,
    PersonnelTaskDailyStaffing, WorkLog,
    Project, ProjectPhase, ProjectItem, ProjectAssignment, ProjectTask, ProjectTaskAssignment, ProjectAcceptance,
    ProjectTaskDocument, ProjectFile, ProjectScheduleDependency, ProjectScheduleLog,
    ProjectBaseline, ProjectBaselineItem,
    MaintenanceCycle, Repair, ConstructionWork, ConstructionWorkAssignment, ConstructionWorkFile,
    ResourceBrand, ResourceFile, WarrantyProject,
    Backup, BackupSchedule, LoginHistory, SystemLog, BellEvent,
    WorkScheduleSettings,
    Timesheet, LeaveRequest, EmployeeKPI, LeaveBalance, OvertimeRecord, PublicHoliday,
)

User = get_user_model()
logger = logging.getLogger(__name__)


def _coerce_json_list(value):
    """JSONField list: không cho phép null (MySQL NOT NULL)."""
    if value is None:
        return []
    if isinstance(value, str):
        import json
        try:
            parsed = json.loads(value) if value.strip() else []
            if isinstance(parsed, list):
                return parsed
            return [parsed] if parsed else []
        except (json.JSONDecodeError, AttributeError):
            return [value] if value else []
    if isinstance(value, list):
        return value
    return [value] if value else []


def _coerce_json_dict(value):
    if value is None:
        return {}
    if isinstance(value, str):
        import json
        try:
            parsed = json.loads(value) if value.strip() else {}
            return parsed if isinstance(parsed, dict) else {}
        except (json.JSONDecodeError, AttributeError):
            return {}
    if isinstance(value, dict):
        return value
    return {}


def active_admins_besides(user):
    """Quản trị viên khác đang hoạt động — luôn phải còn ít nhất một người."""
    return User.objects.filter(role='admin', status='active', is_terminated=False).exclude(pk=user.pk)


def _normalize_schedule_json_fields(attrs):
    """Chuẩn hóa excluded/overtime JSON trên create/update."""
    for field in ('excluded_dates', 'overtime_dates'):
        if field in attrs:
            attrs[field] = _coerce_json_list(attrs[field])
    for field in ('excluded_date_notes', 'overtime_date_notes'):
        if field in attrs:
            attrs[field] = _coerce_json_dict(attrs[field])
    return attrs


class UserSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, required=False, allow_blank=True)
    username = serializers.CharField(required=False, allow_blank=True)
    email = serializers.EmailField(required=False, allow_blank=True)
    permissions = serializers.JSONField(required=False, allow_null=True)
    emergency_contact = serializers.JSONField(required=False, allow_null=True)
    telegram_linked = serializers.SerializerMethodField()
    zalo_linked = serializers.SerializerMethodField()
    message_channel = serializers.SerializerMethodField()
    staff_profile = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.all(), required=False, allow_null=True,
    )
    staff_profile_detail = serializers.SerializerMethodField()
    login_account = serializers.SerializerMethodField()
    avatar_url = serializers.SerializerMethodField()

    # Chỉ quản trị viên được ghi các trường này: chống leo quyền qua API người dùng.
    ADMIN_ONLY_FIELDS = ('password', 'permissions', 'staff_profile')

    class Meta:
        model = User
        fields = [
            'id', 'username', 'email', 'full_name', 'phone', 'department',
            'role', 'status', 'permissions', 'password', 'created_at', 'last_login',
            # HR fields
            'employee_code', 'contract_type', 'contract_start_date', 'contract_end_date',
            'probation_end_date', 'date_of_birth', 'id_card_number', 'emergency_contact',
            'is_terminated', 'termination_date', 'termination_reason',
            'telegram_linked', 'telegram_username', 'zalo_linked', 'message_channel',
            'staff_profile', 'staff_profile_detail', 'login_account', 'avatar_url',
        ]
        read_only_fields = [
            'id', 'created_at', 'last_login', 'is_terminated', 'termination_date', 'termination_reason',
            'telegram_linked', 'telegram_username', 'zalo_linked', 'message_channel', 'avatar_url',
        ]

    # Hồ sơ nhân sự riêng tư: danh sách /users/ mọi người đăng nhập đọc được (dropdown chọn người), nên các trường
    # này chỉ trả cho admin, chính người đó (kể cả hồ sơ mà tài khoản của họ trỏ tới) hoặc người có quyền Xem
    # Nhân viên / Chấm công (tab Nghỉ việc); còn lại = null (2026-11-28).
    HR_PRIVATE_FIELDS = (
        'id_card_number', 'date_of_birth', 'emergency_contact', 'contract_type', 'contract_start_date',
        'contract_end_date', 'probation_end_date', 'termination_reason',
    )

    def _may_see_hr_details(self, obj):
        request = self.context.get('request')
        actor = getattr(request, 'user', None)
        if actor is None or not getattr(actor, 'is_authenticated', False):
            # Gọi nội bộ (vd. phản hồi đăng nhập trả chính người đó) — không có người xem khác
            return request is None
        if obj.pk in (actor.pk, getattr(actor, 'staff_profile_id', None)):
            return True
        root = self.root
        cached = getattr(root, '_hr_details_allowed', None)
        if cached is None:
            from .permissions import user_has_module_action

            cached = root._hr_details_allowed = bool(
                getattr(actor, 'role', None) == 'admin'
                or user_has_module_action(actor, 'hr_employees', 'view')
                or user_has_module_action(actor, 'hr_attendance', 'view')
            )
        return cached

    def get_telegram_linked(self, obj):
        return bool(getattr(obj, 'telegram_chat_id', None))

    def _zalo_map(self):
        """{user_id: prefer} của mọi người đã liên kết Zalo — đọc một lần cho cả danh sách."""
        root = self.root
        cached = getattr(root, '_zalo_prefer', None)
        if cached is None:
            cached = {}
            try:
                from app.services import zalo_service

                if zalo_service.tables_ready():
                    from app.models import ZaloChat

                    cached = dict(ZaloChat.objects.filter(user_id__isnull=False).values_list('user_id', 'prefer'))
            except Exception:
                cached = {}
            root._zalo_prefer = cached
        return cached

    def get_zalo_linked(self, obj):
        return obj.pk in self._zalo_map()

    def get_message_channel(self, obj):
        """Kênh nhận tin công việc: telegram | zalo | None (services/messaging.channel_of)."""
        zalo = self._zalo_map()
        has_tg = bool(getattr(obj, 'telegram_chat_id', None))
        if obj.pk in zalo and (zalo[obj.pk] or not has_tg):
            return 'zalo'
        return 'telegram' if has_tg else None

    def get_avatar_url(self, obj):
        # Danh sách: đọc bảng ảnh một lần cho cả trang (chỉ cột version, không đọc ảnh).
        from app.services.user_avatar import avatar_url, versions_for

        # Hồ sơ nhân viên (không đăng nhập) dùng ảnh của tài khoản đăng nhập trỏ tới nó (staff_profile).
        root = self.root
        cached = getattr(root, '_avatar_versions', None)
        if cached is None:
            versions = versions_for()
            by_profile = {}
            if versions:
                by_profile = dict(
                    User.objects.filter(pk__in=list(versions), staff_profile__isnull=False)
                    .values_list('staff_profile_id', 'id')
                )
            cached = root._avatar_versions = (versions, by_profile)
        versions, by_profile = cached
        if obj.pk in versions:
            return avatar_url(obj.pk, versions[obj.pk])
        account_id = by_profile.get(obj.pk)
        return avatar_url(account_id, versions.get(account_id)) if account_id else None

    def get_staff_profile_detail(self, obj):
        profile = obj.staff_profile if obj.staff_profile_id else None
        if profile is None:
            return None
        return {
            'id': profile.id,
            'full_name': profile.full_name,
            'employee_code': profile.employee_code or '',
            'department': profile.department or '',
            'telegram_linked': bool(profile.telegram_chat_id),
            'is_terminated': bool(profile.is_terminated),
        }

    def get_login_account(self, obj):
        try:
            account = obj.login_account
        except User.DoesNotExist:
            return None
        return {'id': account.id, 'username': account.username, 'role': account.role, 'status': account.status,
                'telegram_linked': bool(account.telegram_chat_id)}

    def validate(self, attrs):
        from .constants import UserRole

        request = self.context.get('request')
        actor = getattr(request, 'user', None)
        target = self.instance
        is_admin = getattr(actor, 'role', None) == UserRole.ADMIN

        if actor is not None and not is_admin:
            # HR / Quản lý chỉ quản lý hồ sơ nhân viên; tài khoản đăng nhập do quản trị viên cấp.
            attrs.pop('permissions', None)
            if not (attrs.get('password') or '').strip():
                attrs.pop('password', None)
            if 'password' in attrs or 'staff_profile' in attrs:
                raise serializers.ValidationError({'detail': 'Chỉ quản trị viên được đặt mật khẩu hoặc liên kết tài khoản.'})
            if target is not None and target.role != UserRole.TECHNICIAN:
                raise serializers.ValidationError({'detail': 'Chỉ quản trị viên được sửa tài khoản đăng nhập.'})
            if attrs.get('role', UserRole.TECHNICIAN) != UserRole.TECHNICIAN:
                raise serializers.ValidationError({'role': 'Chỉ quản trị viên được gán vai trò này.'})

        if target is not None and actor is not None and target.pk == actor.pk:
            if 'role' in attrs and attrs['role'] != target.role:
                raise serializers.ValidationError({'role': 'Không tự đổi vai trò của chính mình.'})
            if attrs.get('status', 'active') != 'active':
                raise serializers.ValidationError({'status': 'Không tự ngừng tài khoản đang đăng nhập.'})

        if target is not None and target.role == UserRole.ADMIN and target.status == 'active':
            leaving = attrs.get('role', UserRole.ADMIN) != UserRole.ADMIN or attrs.get('status', 'active') != 'active'
            if leaving and not active_admins_besides(target).exists():
                raise serializers.ValidationError({'detail': 'Cần giữ ít nhất một quản trị viên đang hoạt động.'})

        if attrs.get('staff_profile') is not None:
            self._validate_staff_profile(attrs['staff_profile'], target)

        password = (attrs.get('password') or '').strip()
        if password:
            probe = target or User(
                username=attrs.get('username') or '',
                full_name=attrs.get('full_name') or '',
                email=attrs.get('email') or '',
            )
            try:
                validate_password(password, probe)
            except DjangoValidationError as exc:
                raise serializers.ValidationError({'password': list(exc.messages)})
        return attrs

    @staticmethod
    def _validate_staff_profile(profile, target):
        from .constants import UserRole

        if target is not None and profile.pk == target.pk:
            raise serializers.ValidationError({'staff_profile': 'Không liên kết tài khoản với chính nó.'})
        if profile.role != UserRole.TECHNICIAN or not (profile.employee_code or '').strip():
            raise serializers.ValidationError({'staff_profile': 'Chỉ liên kết với hồ sơ nhân viên có mã NV.'})
        if profile.staff_profile_id:
            raise serializers.ValidationError({'staff_profile': 'Bản ghi này là tài khoản đăng nhập, không phải hồ sơ nhân viên.'})
        owner = User.objects.filter(staff_profile=profile)
        if target is not None:
            owner = owner.exclude(pk=target.pk)
        owner = owner.first()
        if owner is not None:
            raise serializers.ValidationError({
                'staff_profile': f'Hồ sơ này đã liên kết với tài khoản {owner.username}.',
            })
    
    def to_representation(self, instance):
        """Override to safely handle permissions JSONField"""
        try:
            data = super().to_representation(instance)
            # Quyền hiệu lực lấy từ Role (tab Vai trò) — không dùng snapshot cũ trên User
            try:
                from app.services.role_permissions import resolve_effective_permissions
                data['permissions'] = resolve_effective_permissions(instance)
            except Exception:
                if data.get('permissions') is None:
                    data['permissions'] = {}
                elif not isinstance(data.get('permissions'), dict):
                    try:
                        import json
                        if isinstance(data['permissions'], str):
                            data['permissions'] = json.loads(data['permissions'])
                        else:
                            data['permissions'] = {}
                    except Exception:
                        data['permissions'] = {}
            if not self._may_see_hr_details(instance):
                for field in self.HR_PRIVATE_FIELDS:
                    if field in data:
                        data[field] = None
            return data
        except Exception as e:
            # Nếu có lỗi khi serialize, trả về dữ liệu cơ bản
            import logging
            logger = logging.getLogger(__name__)
            logger.error(f"Error in UserSerializer.to_representation: {e}")
            return {
                'id': instance.id,
                'username': getattr(instance, 'username', ''),
                'email': getattr(instance, 'email', ''),
                'full_name': getattr(instance, 'full_name', ''),
                'role': getattr(instance, 'role', ''),
                'status': getattr(instance, 'status', 'active'),
                'permissions': {}
            }

    
    def generate_username(self, email=None, phone=None, full_name=None):
        """Generate username from email, phone, or full_name"""
        base_username = None
        
        # Priority: email > phone > full_name
        if email:
            base_username = email.split('@')[0]
        elif phone:
            # Remove spaces and special characters from phone
            base_username = phone.replace(' ', '').replace('-', '').replace('(', '').replace(')', '')
        elif full_name:
            # Convert Vietnamese name to username (remove spaces, lowercase)
            base_username = full_name.lower().replace(' ', '').replace('đ', 'd').replace('Đ', 'd')
            # Remove Vietnamese accents (simplified)
            import unicodedata
            base_username = ''.join(c for c in unicodedata.normalize('NFD', base_username) 
                                  if unicodedata.category(c) != 'Mn')
        
        if not base_username:
            # Fallback: use timestamp
            import time
            base_username = f"user{int(time.time())}"
        
        username = base_username
        counter = 1
        # Ensure username is unique
        while User.objects.filter(username=username).exists():
            username = f"{base_username}{counter}"
            counter += 1
        return username
    
    @staticmethod
    def _sanitize_email_local(raw):
        if not raw:
            return 'user'
        text = unicodedata.normalize('NFD', str(raw))
        text = ''.join(c for c in text if unicodedata.category(c) != 'Mn')
        text = text.lower().replace(' ', '')
        text = re.sub(r'[^a-z0-9._+-]', '', text)
        return (text[:64] or 'user')

    @staticmethod
    def _normalize_permissions(value):
        if not value or not isinstance(value, dict):
            return {}
        cleaned = {}
        for module, actions in value.items():
            if isinstance(actions, dict):
                cleaned[str(module)] = {
                    str(k): bool(v) for k, v in actions.items()
                }
        return cleaned

    def _ensure_unique_email(self, email, username, role=None):
        """Tránh trùng email khi tạo tài khoản mới (vd. project_manager từ nhân viên)."""
        username = (username or '').strip() or 'user'
        preferred = (email or '').strip()

        def unique_from_local(local_part, domain):
            domain = (domain or 'example.com').strip().lower()
            local = self._sanitize_email_local(local_part or username)
            candidate = f"{local}@{domain}"
            counter = 0
            while User.objects.filter(email=candidate).exists():
                counter += 1
                candidate = f"{local}{counter}@{domain}"
            return candidate

        if preferred and '@' in preferred and not User.objects.filter(email=preferred).exists():
            return preferred

        if preferred and '@' in preferred:
            _, _, domain = preferred.partition('@')
            return unique_from_local(username, domain)

        return unique_from_local(username, 'example.com')

    def _ensure_unique_username(self, username, role=None):
        """Sinh username duy nhất — project_manager ưu tiên hậu tố .pm."""
        from .constants import UserRole

        base = (username or '').strip()
        if not base:
            return base

        if not User.objects.filter(username=base).exists():
            return base

        if role == UserRole.PROJECT_MANAGER:
            candidate = f"{base}.pm"
            if not User.objects.filter(username=candidate).exists():
                return candidate

        counter = 1
        candidate = f"{base}{counter}"
        while User.objects.filter(username=candidate).exists():
            counter += 1
            candidate = f"{base}{counter}"
        return candidate
    
    def _require_password_change(self, user, password):
        """Admin đặt mật khẩu cho người khác → người đó phải đổi ở lần đăng nhập đầu (chốt 2026-11-11)."""
        if not (password and str(password).strip()):
            return
        request = self.context.get('request')
        actor = getattr(request, 'user', None)
        if actor is not None and getattr(actor, 'pk', None) == user.pk:
            return
        from app.services.password_reset import require_change
        require_change(user)

    def create(self, validated_data):
        password = validated_data.get('password')
        user = self._create_user(validated_data)
        self._require_password_change(user, password)
        return user

    def _create_user(self, validated_data):
        password = validated_data.pop('password', None)
        username = validated_data.pop('username', None)
        email = validated_data.pop('email', None)
        phone = validated_data.get('phone', None)
        full_name = validated_data.get('full_name', None)
        role = validated_data.get('role')

        # Luôn gắn permissions theo Role hiện tại (tab Vai trò)
        from app.services.role_permissions import get_role_permissions_by_code
        if 'permissions' in validated_data and validated_data.get('permissions'):
            validated_data['permissions'] = self._normalize_permissions(validated_data.get('permissions'))
        else:
            validated_data['permissions'] = get_role_permissions_by_code(role)
        
        # Xử lý username: loại bỏ khoảng trắng và kiểm tra rỗng
        if username:
            username = username.strip()
        if not username:
            username = self.generate_username(email=email, phone=phone, full_name=full_name)

        username = self._ensure_unique_username(username, role=role)
        
        if email:
            email = str(email).strip()
        email = self._ensure_unique_email(email, username, role=role)
        
        if not password or (isinstance(password, str) and not password.strip()):
            # Không có mật khẩu mặc định: hồ sơ nhân viên không đăng nhập được
            # cho tới khi quản trị viên cấp tài khoản.
            password = None

        try:
            return User.objects.create_user(
                username=username,
                email=email,
                password=password,
                **validated_data
            )
        except IntegrityError as exc:
            err = str(exc).lower()
            logger.warning('[UserSerializer.create] IntegrityError: %s', exc)
            if 'username' in err:
                raise serializers.ValidationError({'username': 'Tên đăng nhập đã tồn tại'})
            if 'email' in err:
                retry_email = self._ensure_unique_email(None, f"{username}pm", role=role)
                try:
                    return User.objects.create_user(
                        username=username,
                        email=retry_email,
                        password=password,
                        **validated_data
                    )
                except IntegrityError as retry_exc:
                    logger.error('[UserSerializer.create] email retry failed: %s', retry_exc)
                    raise serializers.ValidationError({
                        'email': 'Không thể tạo email duy nhất. Thử đổi tên đăng nhập.',
                    })
            raise serializers.ValidationError({
                'detail': 'Không thể tạo người dùng — dữ liệu trùng hoặc không hợp lệ.',
            })
        except ValueError as exc:
            logger.warning('[UserSerializer.create] ValueError: %s', exc)
            raise serializers.ValidationError({'detail': str(exc)})
        except Exception as exc:
            err = str(exc).lower()
            logger.exception('[UserSerializer.create] unexpected error')
            if 'unknown column' in err or 'permissions' in err and 'does not exist' in err:
                raise serializers.ValidationError({
                    'detail': 'Database chưa cập nhật. Chạy: python3 manage.py migrate app --noinput',
                })
            raise
    
    def update(self, instance, validated_data):
        password = validated_data.pop('password', None)
        email = validated_data.pop('email', None)
        username = validated_data.pop('username', None)
        
        # Xử lý username: không cho phép thay đổi username khi update
        # Username chỉ có thể được set khi tạo user mới
        if username is not None:
            # Nếu có username trong request, bỏ qua (giữ nguyên username cũ)
            pass
        
        # Xử lý email: chỉ cập nhật nếu được gửi lên và khác với email hiện tại
        if email is not None:
            if email and email.strip():
                # Kiểm tra xem email có trùng với user khác không (trừ chính user này)
                if User.objects.filter(email=email).exclude(id=instance.id).exists():
                    raise serializers.ValidationError({'email': 'Email này đã được sử dụng bởi người dùng khác'})
                instance.email = email
            # Nếu email rỗng, giữ nguyên email cũ
        # Nếu email không được gửi lên, giữ nguyên email cũ

        role_changed = 'role' in validated_data and validated_data.get('role') != instance.role
        if 'permissions' in validated_data:
            validated_data['permissions'] = self._normalize_permissions(validated_data.get('permissions'))
        elif role_changed:
            from app.services.role_permissions import get_role_permissions_by_code
            validated_data['permissions'] = get_role_permissions_by_code(validated_data.get('role'))
        
        # Cập nhật các trường khác
        for attr, value in validated_data.items():
            # Bỏ qua các trường read-only
            if attr in self.Meta.read_only_fields:
                continue
            # Email và username đã được xử lý ở trên
            if attr in ['email', 'username']:
                continue
            setattr(instance, attr, value)
        
        # Chỉ cập nhật password nếu có giá trị và không rỗng
        if password and password.strip():
            instance.set_password(password)
        
        try:
            instance.save()
        except Exception as e:
            # Xử lý lỗi database
            if 'email' in str(e).lower() or 'duplicate' in str(e).lower():
                raise serializers.ValidationError({'email': 'Email này đã được sử dụng'})
            raise

        self._require_password_change(instance, password)
        return instance


class RoleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Role
        fields = ['id', 'code', 'name', 'description', 'permissions', 'status', 'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at']

    def validate_permissions(self, value):
        from app.services.role_permissions import normalize_permissions
        return normalize_permissions(value)

    def to_representation(self, instance):
        # Ô quyền mới (vd. tasks.view_all) hiện đúng giá trị đang áp dụng, kể cả khi vai trò chưa lưu lại
        from app.services.role_permissions import apply_permission_defaults, normalize_permissions
        data = super().to_representation(instance)
        data['permissions'] = apply_permission_defaults(instance.code, normalize_permissions(data.get('permissions')))
        return data


class DepartmentSerializer(serializers.ModelSerializer):
    employee_count = serializers.SerializerMethodField()

    class Meta:
        model = Department
        fields = ['id', 'name', 'description', 'status', 'employee_count', 'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at']

    def get_employee_count(self, obj):
        from .models import User as UserModel
        from .services.people import profile_q
        # Chỉ đếm hồ sơ nhân viên — không đếm tài khoản đăng nhập (kể cả tài khoản kỹ thuật cùng phòng)
        return UserModel.objects.filter(profile_q(), department=obj.name, status='active').count()


class OrganizationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Organization
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at']


def _customer_cache(serializer, key):
    """Bộ nhớ theo lần trả lời: danh sách bản ghi của root (danh sách = 1 truy vấn khách hàng, không N+1)."""
    from django.db.models import Model

    root = serializer.root
    caches = getattr(root, '_customer_caches', None)
    if caches is None:
        caches = root._customer_caches = {}
    if key not in caches:
        inst = root.instance
        if inst is None:
            objs = []
        elif isinstance(inst, Model):
            objs = [inst]
        else:
            objs = list(inst)
        caches[key] = {'objs': objs}
    return caches[key]



class RepairCodeFieldMixin:
    """`code` = mã phiếu Sửa chữa (services/repair_code.py): mã máy cấp, không có thì mã gõ tay đời cũ ở dòng đầu
    mô tả, không có nữa = None. Chỉ đọc; danh sách đọc một truy vấn."""

    def get_fields(self):
        fields = super().get_fields()
        fields['code'] = serializers.SerializerMethodField()
        return fields

    def get_code(self, obj):
        from app.services.repair_code import codes_for

        cache = _customer_cache(self, 'repair_code')
        if 'map' not in cache or obj.pk not in cache['keys']:
            objs = [o for o in cache['objs'] if hasattr(o, 'pk')] + [obj]
            cache['map'] = codes_for(objs)
            cache['keys'] = {o.pk for o in objs}
        return cache['map'].get(obj.pk) or None


class RepairReturnWaitMixin:
    """Chờ trả khách bao lâu (lộ trình E3, `incidents_repairs_kpi.return_wait`): `return_wait_days`, `return_overdue`."""

    def to_representation(self, instance):
        from app.services.incidents_repairs_kpi import RETURN_WAIT_DAYS, return_wait

        data = super().to_representation(instance)
        wait = return_wait(instance)
        data['return_wait_days'] = wait['days']
        data['return_overdue'] = wait['overdue']
        data['return_wait_limit'] = RETURN_WAIT_DAYS
        return data

class RepairCostNoteMixin:
    """Lý do thực thu lệch dự kiến (lộ trình E6, services/repair_cost_note.py) — không phải cột của model:
    ghi `cost_diff_reason` (chuỗi), đọc `cost_diff_reason` + `cost_diff_threshold` (phần trăm, FE dùng để hiện ô).
    Danh sách đọc một truy vấn."""

    def get_fields(self):
        fields = super().get_fields()
        if not getattr(self.Meta, 'read_only_fields', None) == getattr(self.Meta, 'fields', None):
            fields['cost_diff_reason'] = serializers.CharField(
                write_only=True, required=False, allow_null=True, allow_blank=True, max_length=500,
            )
        return fields

    def to_representation(self, instance):
        from app.services import repair_cost_note as rcn

        data = super().to_representation(instance)
        cache = _customer_cache(self, 'repair_cost_note')
        if 'map' not in cache or instance.pk not in cache['keys']:
            objs = [o for o in cache['objs'] if hasattr(o, 'pk')] + [instance]
            cache['map'] = rcn.reasons_for([o.pk for o in objs])
            cache['keys'] = {o.pk for o in objs}
        data['cost_diff_reason'] = cache['map'].get(instance.pk) or ''
        data['cost_diff_threshold'] = rcn.THRESHOLD_PERCENT
        return data

    def _save_cost_reason(self, instance, reason):
        from app.services import repair_cost_note as rcn

        request = self.context.get('request')
        rcn.save_reason(instance, reason or '', getattr(request, 'user', None))

    def create(self, validated_data):
        reason = validated_data.pop('cost_diff_reason', None)
        instance = super().create(validated_data)
        self._save_cost_reason(instance, reason)
        return instance

    def update(self, instance, validated_data):
        reason = validated_data.pop('cost_diff_reason', None)
        instance = super().update(instance, validated_data)
        self._save_cost_reason(instance, reason)
        return instance


class CustomerFieldMixin:
    """Khách hàng của phiếu / công trình (2026-11-28, services/customer_links.py) — không phải cột của model:
      • đọc `customer` = {id, code, name} | None;
      • ghi `customer_id`: id = gắn, null / '' = xác nhận không thuộc khách hàng nào; không gửi = giữ nguyên.
    Lớp con đặt `customer_kind` (building · repair · construction · project · warranty) hoặc
    `customer_via_building = True` (Sự cố, Bảo trì: chỉ đọc, theo công trình).
    Công trình của phiếu (2026-12-03, services/customer_sites.py) — lớp con đặt `site_kind` (repair · construction ·
    project): đọc `site` = {id, name, code, type, address, contact_name, contact_phone, contacts, customer} | None;
    ghi `site_id`: id = gắn công trình (khách hàng của phiếu theo công trình), null / '' / 'none' = bỏ, không gửi =
    giữ nguyên."""

    customer_kind = None
    customer_via_building = False
    site_kind = None

    def get_fields(self):
        fields = super().get_fields()
        fields['customer'] = serializers.SerializerMethodField()
        if self.customer_kind and not self.customer_via_building:
            fields['customer_id'] = serializers.CharField(
                write_only=True, required=False, allow_null=True, allow_blank=True,
            )
        if self.site_kind:
            fields['site'] = serializers.SerializerMethodField()
            fields['site_id'] = serializers.CharField(
                write_only=True, required=False, allow_null=True, allow_blank=True,
            )
        return fields

    def get_site(self, obj):
        from app.services import customer_sites

        cache = _customer_cache(self, f'site:{self.site_kind}')
        if 'map' not in cache or obj.pk not in cache['keys']:
            objs = [o for o in cache['objs'] if hasattr(o, 'pk')] + [obj]
            ids = {o.pk for o in objs}
            try:
                if self.site_kind == 'project':
                    bmap = {o.pk: o.building_id for o in objs if getattr(o, 'building_id', None)}
                else:
                    bmap = customer_sites.site_ids_for(self.site_kind, list(ids))
                sites = customer_sites.sites_by_id(bmap.values())
            except Exception:  # bảng chưa migrate
                bmap, sites = {}, {}
            cache['map'] = {oid: sites.get(bid) for oid, bid in bmap.items()}
            cache['keys'] = ids
        return cache['map'].get(obj.pk)

    def validate_site_id(self, value):
        from app.models import Building

        if value in (None, '', 'null', 'none'):
            return None
        try:
            bid = int(value)
        except (TypeError, ValueError):
            raise serializers.ValidationError('Công trình không hợp lệ.')
        if not Building.objects.filter(pk=bid, building_type__in=('building', 'site')).exists():
            raise serializers.ValidationError('Công trình không tồn tại.')
        return bid

    def _apply_site(self, instance, missing, bid, cid):
        from app.services import customer_sites

        if missing or not self.site_kind:
            return
        request = self.context.get('request')
        customer_sites.set_site(self.site_kind, instance, bid, user=getattr(request, 'user', None),
                                job_customer_id=cid)
        self.root._customer_caches = {}

    def _customer_key(self, obj):
        return getattr(obj, 'building_id', None) if self.customer_via_building else obj.pk

    def get_customer(self, obj):
        from app.services import customer_links

        kind = 'building' if self.customer_via_building else self.customer_kind
        key = self._customer_key(obj)
        if not kind or not key:
            return None
        # View đã tính sẵn cho cả lần trả lời (vd. cây công trình nhiều cấp lồng nhau)
        preset = self.context.get(f'customer_map_{kind}')
        if preset is not None:
            return preset.get(key)
        cache = _customer_cache(self, f'{kind}:{self.customer_via_building}')
        if 'map' not in cache or key not in cache['keys']:
            keys = {self._customer_key(o) for o in cache['objs'] if hasattr(o, 'pk')} | {key}
            keys.discard(None)
            try:
                cache['map'] = customer_links.customers_for(kind, list(keys))
            except Exception:  # bảng chưa migrate
                cache['map'] = {}
            cache['keys'] = keys
        return cache['map'].get(key)

    def validate_customer_id(self, value):
        from app.models import Customer

        if value in (None, '', 'null', 'none'):
            return None
        try:
            cid = int(value)
        except (TypeError, ValueError):
            raise serializers.ValidationError('Khách hàng không hợp lệ.')
        if not Customer.objects.filter(pk=cid).exists():
            raise serializers.ValidationError('Khách hàng không tồn tại.')
        return cid

    def _apply_customer(self, instance, missing, cid):
        from app.services import customer_links

        if missing or not self.customer_kind or self.customer_via_building:
            return
        request = self.context.get('request')
        customer_links.set_link(self.customer_kind, instance.pk, cid, method='manual',
                                user=getattr(request, 'user', None))
        self.root._customer_caches = {}  # lần đọc sau trả đúng khách hàng vừa chọn

    def create(self, validated_data):
        missing = 'customer_id' not in validated_data
        cid = validated_data.pop('customer_id', None)
        site_missing = 'site_id' not in validated_data
        bid = validated_data.pop('site_id', None)
        instance = super().create(validated_data)
        self._apply_customer(instance, missing, cid)
        self._apply_site(instance, site_missing, bid, cid)  # sau khách hàng: công trình có KH thì phiếu theo KH đó
        return instance

    def update(self, instance, validated_data):
        missing = 'customer_id' not in validated_data
        cid = validated_data.pop('customer_id', None)
        site_missing = 'site_id' not in validated_data
        bid = validated_data.pop('site_id', None)
        instance = super().update(instance, validated_data)
        self._apply_customer(instance, missing, cid)
        self._apply_site(instance, site_missing, bid, cid)
        return instance


class BuildingSerializer(CustomerFieldMixin, serializers.ModelSerializer):
    customer_kind = 'building'
    organization_name = serializers.CharField(source='organization.name', read_only=True)
    children = serializers.SerializerMethodField()
    system_types = serializers.SerializerMethodField()
    system_type_ids = serializers.ListField(
        child=serializers.IntegerField(),
        write_only=True,
        required=False
    )

    class Meta:
        model = Building
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at']

    def get_children(self, obj):
        children_map = self.context.get('children_map')
        if children_map is not None:
            children = children_map.get(obj.id, [])
            return BuildingSerializer(children, many=True, context=self.context).data
        children = obj.children.all()
        return BuildingSerializer(children, many=True, context=self.context).data

    def get_system_types(self, obj):
        """Get list of system types for this building"""
        # ViewSet đã prefetch building_system_types (is_active=True) — .filter() sẽ bỏ prefetch → N+1
        if 'building_system_types' in getattr(obj, '_prefetched_objects_cache', {}):
            building_system_types = obj.building_system_types.all()
        else:
            building_system_types = obj.building_system_types.filter(is_active=True)
        return [
            {
                'id': bst.system_type.id,
                'code': bst.system_type.code,
                'name': bst.system_type.name,
            }
            for bst in building_system_types
        ]

    def validate_parent(self, parent):
        """Chặn vòng lặp cây (cha = chính nó / nút con) — các vòng `while current.parent` sẽ treo worker."""
        instance = getattr(self, 'instance', None)
        if parent is None or instance is None:
            return parent
        seen = set()
        current = parent
        while current is not None and current.id not in seen:
            if current.id == instance.id:
                raise serializers.ValidationError('Không thể chọn chính mục này hoặc mục con của nó làm mục cha.')
            seen.add(current.id)
            current = current.parent
        return parent

    def create(self, validated_data):
        system_type_ids = validated_data.pop('system_type_ids', [])
        building = super().create(validated_data)
        
        # Gán hệ thống kỹ thuật. Không tạo MaintenanceSchedule —
        # Kế hoạch bảo trì chỉ được lập trên trang Kế hoạch bảo trì.
        if system_type_ids:
            for system_type_id in system_type_ids:
                BuildingSystemType.objects.get_or_create(
                    building=building,
                    system_type_id=system_type_id,
                    defaults={'is_active': True}
                )
        
        return building

    def update(self, instance, validated_data):
        # Check if system_type_ids was provided before popping
        system_type_ids_provided = 'system_type_ids' in validated_data
        system_type_ids = validated_data.pop('system_type_ids', None)
        
        # Validate code uniqueness if code is being updated
        code = validated_data.get('code', None)
        if code is not None and code != instance.code:
            # Check if code already exists for another building
            if Building.objects.filter(code=code).exclude(id=instance.id).exists():
                raise serializers.ValidationError({
                    'code': ['Mã công trình này đã được sử dụng bởi công trình khác']
                })
        
        # Update building fields first
        building = super().update(instance, validated_data)
        
        # Update BuildingSystemType relationships only if system_type_ids was explicitly provided
        # This happens only for building type, not category or zone
        if system_type_ids_provided and instance.building_type == 'building':
            # Deactivate all existing relationships
            BuildingSystemType.objects.filter(building=building).update(is_active=False)
            
            # Create/activate new relationships (even if empty array, this will just deactivate all)
            if system_type_ids and len(system_type_ids) > 0:
                for system_type_id in system_type_ids:
                    try:
                        BuildingSystemType.objects.update_or_create(
                            building=building,
                            system_type_id=system_type_id,
                            defaults={'is_active': True}
                        )
                    except Exception:
                        # If system_type doesn't exist, skip it
                        pass
        
        return building


class SystemTypeSerializer(serializers.ModelSerializer):
    class Meta:
        model = SystemType
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at']


class MaintenanceLogSerializer(serializers.ModelSerializer):
    schedule_building_name = serializers.CharField(source='schedule.building.name', read_only=True)
    schedule_system_type_name = serializers.CharField(source='schedule.system_type.name', read_only=True)
    user_name = serializers.CharField(source='user.full_name', read_only=True)
    equipment_name = serializers.CharField(source='equipment.name', read_only=True)

    class Meta:
        model = MaintenanceLog
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at']


class MaintenanceScheduleSerializer(serializers.ModelSerializer):
    building_name = serializers.CharField(source='building.name', read_only=True)
    system_type_name = serializers.CharField(source='system_type.name', read_only=True)
    building_status = serializers.CharField(source='building.status', read_only=True)
    zone_name = serializers.SerializerMethodField()
    category_name = serializers.SerializerMethodField()
    operating_year = serializers.SerializerMethodField()

    def get_operating_year(self, obj):
        """An toàn khi DB chưa có cột operating_year hoặc trường bị defer."""
        try:
            return getattr(obj, 'operating_year', None)
        except Exception:
            return None

    def get_zone_name(self, obj):
        """Lấy tên khu vực từ building.parent nếu parent là zone"""
        if not obj.building:
            return None
        
        # Tìm zone trong parent hierarchy
        current = obj.building.parent
        max_depth = 5  # Giới hạn độ sâu để tránh vòng lặp vô hạn
        
        while current and max_depth > 0:
            if current.building_type == 'zone':
                return current.name
            current = current.parent
            max_depth -= 1
        
        return None

    def get_category_name(self, obj):
        """Lấy tên danh mục từ building.parent hierarchy"""
        if not obj.building:
            return None
        
        # Tìm category trong parent hierarchy
        current = obj.building.parent
        max_depth = 5  # Giới hạn độ sâu để tránh vòng lặp vô hạn
        
        while current and max_depth > 0:
            if current.building_type == 'category':
                return current.name
            current = current.parent
            max_depth -= 1
        
        return None

    class Meta:
        model = MaintenanceSchedule
        fields = [
            'id', 'building', 'system_type', 'cycle_months', 'last_maintenance_date',
            'next_maintenance_date', 'operating_year', 'warning_days', 'status', 'notes',
            'created_at', 'updated_at', 'building_name', 'system_type_name', 'building_status',
            'zone_name', 'category_name',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def validate_cycle_months(self, value):
        if value is None or value < 1 or value > 60:
            raise serializers.ValidationError('Chu kỳ phải từ 1 đến 60 tháng.')
        return value

    def validate(self, attrs):
        # Ngày bắt đầu HĐ (last_maintenance_date) ≤ ngày hết hạn HĐ (next_maintenance_date) — gộp giá trị cũ khi PATCH
        instance = getattr(self, 'instance', None)
        start = attrs.get('last_maintenance_date', getattr(instance, 'last_maintenance_date', None))
        end = attrs.get('next_maintenance_date', getattr(instance, 'next_maintenance_date', None))
        if start and end and start > end:
            raise serializers.ValidationError({
                'next_maintenance_date': 'Ngày hết hạn hợp đồng phải sau ngày bắt đầu.',
            })
        return attrs


class MaintenancePlanItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = MaintenancePlanItem
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at']


class MaintenancePlanSerializer(serializers.ModelSerializer):
    items = MaintenancePlanItemSerializer(many=True, read_only=True)
    schedule_building_name = serializers.CharField(source='schedule.building.name', read_only=True)
    schedule_system_type_name = serializers.CharField(source='schedule.system_type.name', read_only=True)
    schedule_zone_name = serializers.SerializerMethodField()
    schedule_category_name = serializers.SerializerMethodField()
    building_id = serializers.IntegerField(source='schedule.building.id', read_only=True)
    system_type_id = serializers.IntegerField(source='schedule.system_type.id', read_only=True)

    def get_schedule_zone_name(self, obj):
        """Lấy tên khu vực từ schedule.building.parent"""
        if not obj.schedule or not obj.schedule.building:
            return None
        
        current = obj.schedule.building.parent
        max_depth = 5
        
        while current and max_depth > 0:
            if current.building_type == 'zone':
                return current.name
            current = current.parent
            max_depth -= 1
        
        return None

    def get_schedule_category_name(self, obj):
        """Lấy tên danh mục từ schedule.building.parent hierarchy"""
        if not obj.schedule or not obj.schedule.building:
            return None
        
        current = obj.schedule.building.parent
        max_depth = 5
        
        while current and max_depth > 0:
            if current.building_type == 'category':
                return current.name
            current = current.parent
            max_depth -= 1
        
        return None

    class Meta:
        model = MaintenancePlan
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at']


class MaintenanceHistorySerializer(serializers.ModelSerializer):
    building_name = serializers.SerializerMethodField()
    building_code = serializers.SerializerMethodField()
    building_responsible_user = serializers.SerializerMethodField()
    system_type_name = serializers.SerializerMethodField()
    zone_name = serializers.SerializerMethodField()
    category_name = serializers.SerializerMethodField()
    personnel_list = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    def get_building_name(self, obj):
        if obj.plan_item and obj.plan_item.plan and obj.plan_item.plan.schedule:
            return obj.plan_item.plan.schedule.building.name
        return None

    def get_building_code(self, obj):
        if obj.plan_item and obj.plan_item.plan and obj.plan_item.plan.schedule:
            return obj.plan_item.plan.schedule.building.code
        return None

    def get_building_responsible_user(self, obj):
        if obj.plan_item and obj.plan_item.plan and obj.plan_item.plan.schedule:
            return obj.plan_item.plan.schedule.building.responsible_user
        return None

    def get_system_type_name(self, obj):
        if obj.plan_item and obj.plan_item.plan and obj.plan_item.plan.schedule:
            return obj.plan_item.plan.schedule.system_type.name
        return None

    def get_zone_name(self, obj):
        if obj.plan_item and obj.plan_item.plan and obj.plan_item.plan.schedule:
            building = obj.plan_item.plan.schedule.building
            current = building.parent
            max_depth = 5
            while current and max_depth > 0:
                if current.building_type == 'zone':
                    return current.name
                current = current.parent
                max_depth -= 1
        return None

    def get_category_name(self, obj):
        if obj.plan_item and obj.plan_item.plan and obj.plan_item.plan.schedule:
            building = obj.plan_item.plan.schedule.building
            current = building.parent
            max_depth = 5
            while current and max_depth > 0:
                if current.building_type == 'category':
                    return current.name
                current = current.parent
                max_depth -= 1
        return None

    def get_personnel_list(self, obj):
        if obj.personnel_list:
            try:
                import json
                if isinstance(obj.personnel_list, str):
                    return json.loads(obj.personnel_list)
                return obj.personnel_list
            except:
                return []
        return []

    def get_created_by_name(self, obj):
        try:
            if obj.user and hasattr(obj.user, 'full_name'):
                return obj.user.full_name
            return None
        except:
            return None

    class Meta:
        model = MaintenanceHistory
        fields = '__all__'


class MaintenanceReportSerializer(serializers.ModelSerializer):
    """Serializer cho Biên bảng bảo trì (PDF/ảnh)."""
    category_id = serializers.SerializerMethodField(read_only=True)
    category_name = serializers.SerializerMethodField(read_only=True)
    zone_id = serializers.SerializerMethodField(read_only=True)
    zone_name = serializers.SerializerMethodField(read_only=True)
    building_id = serializers.SerializerMethodField(read_only=True)
    building_name = serializers.SerializerMethodField(read_only=True)
    system_type_id = serializers.SerializerMethodField(read_only=True)
    system_type_name = serializers.SerializerMethodField(read_only=True)
    system_type_names = serializers.SerializerMethodField(read_only=True)
    so_thu_tu_dot = serializers.IntegerField(source='plan_item.so_thu_tu_dot', read_only=True)
    operating_year = serializers.SerializerMethodField(read_only=True)
    file_url = serializers.SerializerMethodField(read_only=True)

    def get_operating_year(self, obj):
        """Năm vận hành từ schedule (an toàn khi DB chưa có cột operating_year)."""
        if not obj.plan_item or not obj.plan_item.plan or not obj.plan_item.plan.schedule:
            return None
        return getattr(obj.plan_item.plan.schedule, 'operating_year', None)

    def _get_schedule_building(self, obj):
        if not obj.plan_item or not obj.plan_item.plan or not obj.plan_item.plan.schedule:
            return None
        return obj.plan_item.plan.schedule.building

    def get_category_id(self, obj):
        building = self._get_schedule_building(obj)
        if not building:
            return None
        current = building.parent
        for _ in range(5):
            if not current:
                return None
            if current.building_type == 'category':
                return current.id
            current = current.parent
        return None

    def get_category_name(self, obj):
        building = self._get_schedule_building(obj)
        if not building:
            return None
        current = building.parent
        for _ in range(5):
            if not current:
                return None
            if current.building_type == 'category':
                return current.name
            current = current.parent
        return None

    def get_zone_id(self, obj):
        building = self._get_schedule_building(obj)
        if not building or not building.parent:
            return None
        parent = building.parent
        if parent.building_type == 'zone':
            return parent.id
        return None

    def get_zone_name(self, obj):
        building = self._get_schedule_building(obj)
        if not building or not building.parent:
            return None
        parent = building.parent
        if parent.building_type == 'zone':
            return parent.name
        return None

    def get_building_id(self, obj):
        building = self._get_schedule_building(obj)
        return building.id if building else None

    def get_building_name(self, obj):
        building = self._get_schedule_building(obj)
        return building.name if building else None

    def get_system_type_id(self, obj):
        if not obj.plan_item or not obj.plan_item.plan or not obj.plan_item.plan.schedule:
            return None
        return obj.plan_item.plan.schedule.system_type_id

    def get_system_type_name(self, obj):
        """Một hệ thống (từ plan_item hoặc phần tử đầu system_type_ids) — giữ tương thích."""
        names = self.get_system_type_names(obj)
        return names[0] if names else None

    def get_system_type_names(self, obj):
        """Danh sách tên hệ thống (để hiển thị Tag). Từ system_type_ids hoặc từ plan_item."""
        ids = getattr(obj, 'system_type_ids', None)
        if ids and isinstance(ids, list) and len(ids) > 0:
            names = list(SystemType.objects.filter(id__in=ids).values_list('name', flat=True))
            return names  # giữ thứ tự theo ids nếu cần: order by id
        if obj.plan_item and obj.plan_item.plan and obj.plan_item.plan.schedule and obj.plan_item.plan.schedule.system_type_id:
            st = obj.plan_item.plan.schedule.system_type
            return [st.name] if st else []
        return []

    def get_file_url(self, obj):
        if obj.file:
            try:
                request = self.context.get('request')
                if request:
                    # Build absolute URI - Django's build_absolute_uri() already handles encoding
                    file_url = obj.file.url
                    absolute_url = request.build_absolute_uri(file_url)
                    
                    # Ensure URL has proper scheme (http/https)
                    from urllib.parse import urlparse
                    parsed = urlparse(absolute_url)
                    
                    # If no scheme, determine from request
                    if not parsed.scheme:
                        scheme = 'https' if request.is_secure() else 'http'
                        netloc = parsed.netloc or request.get_host()
                        absolute_url = f"{scheme}://{netloc}{parsed.path}"
                        if parsed.query:
                            absolute_url += f"?{parsed.query}"
                    
                    # Return URL as-is - build_absolute_uri() already encoded it properly
                    return absolute_url
                # Fallback: try to construct URL from settings
                from django.conf import settings
                file_url = obj.file.url
                if file_url.startswith('/'):
                    # Relative URL - need to add base URL
                    # Try to get from settings or use default
                    base_url = getattr(settings, 'BASE_URL', 'http://localhost:8000')
                    if not base_url.endswith('/'):
                        base_url += '/'
                    if file_url.startswith('/'):
                        file_url = file_url[1:]
                    return f"{base_url.rstrip('/')}/{file_url}"
                return file_url
            except (ValueError, AttributeError, Exception) as e:
                # File field exists but URL generation failed
                import logging
                logger = logging.getLogger(__name__)
                logger.warning(f"Failed to generate file URL: {e}")
                return None
        return None

    class Meta:
        model = MaintenanceReport
        fields = [
            'id', 'plan_item', 'file', 'file_type', 'original_name', 'uploaded_at', 'created_by',
            'category_id', 'category_name', 'zone_id', 'zone_name', 'building_id', 'building_name',
            'system_type_id', 'system_type_name', 'system_type_ids', 'system_type_names', 'so_thu_tu_dot', 'operating_year', 'file_url',
        ]
        read_only_fields = ['id', 'uploaded_at']


class EquipmentSerializer(serializers.ModelSerializer):
    building_name = serializers.CharField(source='building.name', read_only=True)
    system_type_name = serializers.CharField(source='system_type.name', read_only=True)
    # Ảnh thiết bị (services/equipment_photos.py): số ảnh + ảnh đại diện — một truy vấn cho cả trang
    photo_count = serializers.SerializerMethodField()
    cover_photo_id = serializers.SerializerMethodField()

    def _photo_info(self, obj):
        cache = self.context.setdefault('_equipment_photo_map', {})
        if obj.pk not in cache:
            from app.services.equipment_photos import cover_map
            root = getattr(self, 'root', None)
            instance = getattr(root, 'instance', None) if root is not None else None
            if instance is not None and not isinstance(instance, Equipment) and hasattr(instance, '__iter__'):
                ids = [getattr(item, 'pk', None) for item in instance]
            else:
                ids = [obj.pk]
            if obj.pk not in ids:
                ids.append(obj.pk)
            found = cover_map(ids)
            for item_id in ids:
                cache[item_id] = found.get(item_id) or {'count': 0, 'cover_id': None}
        return cache[obj.pk]

    def get_photo_count(self, obj):
        return self._photo_info(obj)['count']

    def get_cover_photo_id(self, obj):
        return self._photo_info(obj)['cover_id']

    class Meta:
        model = Equipment
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at']

    def validate_quantity(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError('Số lượng không được âm.')
        return value


class IncidentEquipmentSerializer(serializers.ModelSerializer):
    equipment_name = serializers.CharField(source='equipment.name', read_only=True)
    equipment_model = serializers.CharField(source='equipment.model', read_only=True)

    class Meta:
        model = IncidentEquipment
        fields = '__all__'
        read_only_fields = ['id']


def _incident_handler_user_name(user):
    if not user:
        return None
    return getattr(user, 'full_name', None) or getattr(user, 'username', None) or f'User #{user.id}'


def _incident_active_handler_name(obj):
    """Người đang giữ sự cố; nếu đã xong thì lấy người hoàn thành gần nhất."""
    assignments = [a for a in obj.assignments.all() if a.user_id]
    active = [a for a in assignments if getattr(a, 'status', None) in ('assigned', 'in_progress')]
    if active:
        active.sort(key=lambda a: (a.assigned_at or timezone.now(), a.id or 0), reverse=True)
        return _incident_handler_user_name(active[0].user)
    completed = [a for a in assignments if getattr(a, 'status', None) == 'completed']
    if not completed:
        return None
    completed.sort(
        key=lambda a: (a.completed_at or a.assigned_at or timezone.now(), a.id or 0),
        reverse=True,
    )
    return _incident_handler_user_name(completed[0].user)


class IncidentListSerializer(CustomerFieldMixin, serializers.ModelSerializer):
    customer_via_building = True
    """Serializer nhẹ cho list/dashboard — tránh prefetch nặng personnel_tasks + equipment."""
    building_name = serializers.CharField(source='building.name', read_only=True)
    system_type_name = serializers.CharField(source='system_type.name', read_only=True)
    urgent_work_status = serializers.CharField(read_only=True, required=False, allow_null=True)
    current_handler_name = serializers.CharField(read_only=True, required=False, allow_null=True)
    leader_name = serializers.CharField(source='leader.full_name', read_only=True, allow_null=True)
    assignee_names = serializers.SerializerMethodField()
    deadline = serializers.SerializerMethodField()

    def get_deadline(self, obj):
        """Hạn xử lý (giờ kết thúc đã hẹn, hoặc báo + SLA theo mức độ) — cùng luật thẻ Quá hạn."""
        from app.services.incidents_repairs_kpi import incident_deadline
        value = incident_deadline(obj)
        return value.isoformat() if value else None

    def get_assignee_names(self, obj):
        names = getattr(obj, 'assignee_names_annot', None)
        if names is not None:
            return names
        # List nhẹ: tên đã gắn sẵn trên page context (nếu có)
        cache = (self.context or {}).get('assignee_name_cache') or {}
        if not cache:
            return []
        out = []
        for uid in (obj.assigned_user_ids or []):
            try:
                uid_int = int(uid)
            except (TypeError, ValueError):
                continue
            name = cache.get(uid_int)
            if name:
                out.append(name)
        return out

    class Meta:
        model = Incident
        fields = [
            'id', 'title', 'description', 'status', 'priority',
            'building', 'building_name', 'system_type', 'system_type_name',
            'reported_at', 'created_at', 'updated_at', 'started_at', 'resolved_at', 'closed_at',
            'error_description', 'is_chargeable', 'urgent_work_status',
            'current_handler_name', 'leader', 'leader_name',
            'address', 'contact_person', 'contact_phone',
            'execution_start', 'execution_end', 'assigned_user_ids', 'assignee_names', 'deadline',
        ]
        read_only_fields = fields


class IncidentSerializer(CustomerFieldMixin, serializers.ModelSerializer):
    customer_via_building = True

    def get_fields(self):
        fields = super().get_fields()
        # Người liên hệ chính + địa chỉ TẠI công trình (services/customer_sites.py) — chi tiết sự cố dùng khi phiếu
        # chưa ghi liên hệ
        fields['site_contact'] = serializers.SerializerMethodField()
        return fields

    def get_site_contact(self, obj):
        if not getattr(obj, 'building_id', None):
            return None
        try:
            from app.services.customer_sites import contacts_of

            contacts = contacts_of([obj.building_id]).get(obj.building_id) or []
        except Exception:  # bảng chưa migrate
            contacts = []
        c = contacts[0] if contacts else {}
        address = obj.building.address if obj.building_id and obj.building else ''
        if not c and not address:
            return None
        return {'name': c.get('name', ''), 'phone': c.get('phone', ''), 'address': address or ''}
    building_name = serializers.CharField(source='building.name', read_only=True)
    building_address = serializers.CharField(source='building.address', read_only=True, allow_null=True)
    system_type_name = serializers.CharField(source='system_type.name', read_only=True)
    equipment_list = IncidentEquipmentSerializer(many=True, read_only=True)
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True)
    leader_name = serializers.CharField(source='leader.full_name', read_only=True, allow_null=True)
    # Trạng thái và nhân viên từ Công việc đột xuất (PersonnelTask work_type='incident') nếu có
    urgent_work_status = serializers.SerializerMethodField()
    urgent_work_employees = serializers.SerializerMethodField()
    assignments = serializers.SerializerMethodField()
    transfers = serializers.SerializerMethodField()
    current_handler_name = serializers.SerializerMethodField()
    linked_personnel_task_id = serializers.SerializerMethodField()
    daily_staffing = serializers.SerializerMethodField()
    assignee_names = serializers.SerializerMethodField()
    customer_confirmation_pdf_url = serializers.SerializerMethodField()
    customer_confirmation_pdf_name = serializers.SerializerMethodField()
    # Hạn xử lý (giờ kết thúc đã hẹn, không thì báo + SLA) — cùng luật thẻ Quá hạn, như IncidentListSerializer
    deadline = serializers.SerializerMethodField()

    def get_deadline(self, obj):
        from app.services.incidents_repairs_kpi import incident_deadline
        value = incident_deadline(obj)
        return value.isoformat() if value else None

    def get_urgent_work_status(self, obj):
        # Trạng thái từ Công việc đột xuất (PersonnelTask work_type='incident') nếu có
        tasks = list(obj.personnel_tasks.all()) if hasattr(obj, 'personnel_tasks') else []
        task = next((t for t in tasks if getattr(t, 'work_type', None) == 'incident'), None)
        return task.status if task else None

    def get_urgent_work_employees(self, obj):
        tasks = list(obj.personnel_tasks.all()) if hasattr(obj, 'personnel_tasks') else []
        task = next((t for t in tasks if getattr(t, 'work_type', None) == 'incident'), None)
        if not task:
            return []
        return [a.user.full_name for a in task.assignments.all() if a.user]

    def get_current_handler_name(self, obj):
        if obj.leader_id and getattr(obj, 'leader', None):
            return obj.leader.full_name or obj.leader.username
        return _incident_active_handler_name(obj)

    def get_linked_personnel_task_id(self, obj):
        tasks = list(obj.personnel_tasks.all()) if hasattr(obj, 'personnel_tasks') else []
        task = next((t for t in tasks if getattr(t, 'work_type', None) == 'incident'), None)
        return task.id if task else None

    def get_daily_staffing(self, obj):
        request = self.context.get('request')
        if request is not None:
            full = str(request.query_params.get('full') or '').strip().lower()
            if full not in ('1', 'true', 'yes'):
                # Chi tiết phiếu (retrieve) vẫn trả staffing; list cần ?full=1
                if getattr(self.context.get('view'), 'action', None) == 'list':
                    return []
        tasks = list(obj.personnel_tasks.all()) if hasattr(obj, 'personnel_tasks') else []
        task = next((t for t in tasks if getattr(t, 'work_type', None) == 'incident'), None)
        if not task:
            return []
        rows = list(getattr(task, 'daily_staffing', []).all()) if hasattr(task, 'daily_staffing') else []
        out = []
        for row in rows:
            out.append({
                'id': row.id,
                'user_id': row.user_id,
                'user_name': (
                    getattr(row.user, 'full_name', None)
                    or getattr(row.user, 'username', None)
                    or f'User #{row.user_id}'
                ) if row.user_id else None,
                'work_date': row.work_date.isoformat() if row.work_date else None,
                'shift': row.shift or 'full',
                'notes': row.notes,
            })
        return out

    def get_assignee_names(self, obj):
        # Nhân viên = người thực hiện trên lưới Phân công theo ngày (có thể trùng Người phụ trách)
        ids = []
        for uid in list(obj.assigned_user_ids or []):
            try:
                ids.append(int(uid))
            except (TypeError, ValueError):
                continue
        if not ids:
            return self.get_urgent_work_employees(obj)
        name_by_id = {}
        for a in obj.assignments.all() if hasattr(obj, 'assignments') else []:
            if a.user_id and a.user:
                name_by_id[a.user_id] = a.user.full_name or a.user.username
        # Bổ sung tên từ cache list nếu có
        cache = (self.context or {}).get('assignee_name_cache') or {}
        out = []
        for uid in ids:
            out.append(name_by_id.get(uid) or cache.get(uid) or f'User #{uid}')
        return out

    def get_customer_confirmation_pdf_url(self, obj):
        """API path có JWT — FE mở qua blob, không dùng /media/ trực tiếp."""
        f = getattr(obj, 'customer_confirmation_pdf', None)
        if not f:
            return None
        return f'/api/incidents/{obj.id}/confirmation-pdf/?inline=1'

    def get_customer_confirmation_pdf_name(self, obj):
        f = getattr(obj, 'customer_confirmation_pdf', None)
        if not f:
            return None
        try:
            name = os.path.basename(f.name)
        except Exception:
            return None
        return name or 'bien-ban-xac-nhan.pdf'

    def get_assignments(self, obj):
        rows = list(obj.assignments.all())
        rows.sort(key=lambda a: (a.assigned_at or timezone.now(), a.id or 0), reverse=True)
        return [
            {
                'id': a.id,
                'user': a.user_id,
                'user_name': (
                    getattr(a.user, 'full_name', None)
                    or getattr(a.user, 'username', None)
                    or f'User #{a.user_id}'
                ) if a.user_id else None,
                'status': a.status,
                'assigned_at': a.assigned_at.isoformat() if a.assigned_at else None,
                'started_at': a.started_at.isoformat() if a.started_at else None,
                'completed_at': a.completed_at.isoformat() if a.completed_at else None,
                'work_done': a.work_done,
            }
            for a in rows
        ]

    def get_transfers(self, obj):
        rows = list(obj.transfers.all()) if hasattr(obj, 'transfers') else []
        rows.sort(key=lambda t: (t.transferred_at or timezone.now(), t.id or 0), reverse=True)
        return [
            {
                'id': t.id,
                'from_user': t.from_user_id,
                'from_user_name': (
                    getattr(t.from_user, 'full_name', None)
                    or getattr(t.from_user, 'username', None)
                ) if t.from_user_id else None,
                'to_user': t.to_user_id,
                'to_user_name': (
                    getattr(t.to_user, 'full_name', None)
                    or getattr(t.to_user, 'username', None)
                    or f'User #{t.to_user_id}'
                ) if t.to_user_id else None,
                'reason': t.reason,
                'work_progress': t.work_progress,
                'transferred_at': t.transferred_at.isoformat() if t.transferred_at else None,
            }
            for t in rows
        ]

    overtime_dates = serializers.JSONField(required=False, allow_null=True, default=list)
    overtime_date_notes = serializers.JSONField(required=False, allow_null=True, default=dict)
    excluded_dates = serializers.JSONField(required=False, allow_null=True, default=list)
    excluded_date_notes = serializers.JSONField(required=False, allow_null=True, default=dict)

    class Meta:
        model = Incident
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at']

    def validate_customer_confirmation_pdf(self, value):
        return validate_pdf_upload(value)

    def validate(self, attrs):
        return _normalize_schedule_json_fields(attrs)

    def create(self, validated_data):
        equipment_ids = self.context.get('equipment_ids', [])
        incident = super().create(validated_data)
        
        if equipment_ids:
            for equipment_id in equipment_ids:
                IncidentEquipment.objects.create(
                    incident=incident,
                    equipment_id=equipment_id
                )
        
        return incident


class PersonnelAssignmentSerializer(serializers.ModelSerializer):
    user_name = serializers.CharField(source='user.full_name', read_only=True)
    building_name = serializers.CharField(source='building.name', read_only=True)
    building_code = serializers.CharField(source='building.code', read_only=True)
    building_responsible_user = serializers.CharField(source='building.responsible_user', read_only=True)

    class Meta:
        model = UserBuildingAssignment
        fields = '__all__'
        read_only_fields = ['id', 'assigned_at']

    def validate(self, attrs):
        user = attrs.get('user')
        if user is None and self.instance is not None:
            user = self.instance.user
        status = attrs.get('status', getattr(self.instance, 'status', 'active') if self.instance else 'active')
        if user is not None and status == 'active':
            from app.services.terminate_assignment_cutover import assert_users_assignable
            user_id = user.id if hasattr(user, 'id') else user
            existing_id = getattr(self.instance, 'user_id', None) if self.instance else None
            if not self.instance or user_id != existing_id:
                assert_users_assignable([user_id], field='user')
        return attrs


# Alias for compatibility with views.py
UserBuildingAssignmentSerializer = PersonnelAssignmentSerializer


class PlannedDaysMixin:
    """«Số ngày thực hiện» (services/work_plan.py, 2026-11-19): trường ghi `planned_days` không thuộc model —
    lưu vào bảng riêng WorkPlanTarget sau khi lưu phiếu; lúc TẠO phiếu đã bắt đầu thì chốt ngay vào kế hoạch gốc.
    Lớp con khai báo `planned_days = planned_days_field()` và `plan_kind`."""

    plan_kind = None

    def validate_planned_days(self, value):
        from app.services import work_plan

        if isinstance(value, (list, tuple)):
            value = value[0] if value else None
        try:
            return work_plan.parse_days(value)
        except work_plan.PlanError as exc:
            raise serializers.ValidationError(str(exc))

    def _save_days(self, instance, days):
        from app.services import work_plan

        kind = work_plan.kind_of(instance)
        if kind:
            request = self.context.get('request')
            work_plan.save_target(kind, instance.pk, days, getattr(request, 'user', None))

    def create(self, validated_data):
        from app.services import work_plan

        missing = 'planned_days' not in validated_data
        days = validated_data.pop('planned_days', None)
        with work_plan.days_override(self.plan_kind, None if missing else days):
            instance = super().create(validated_data)
        if not missing:
            self._save_days(instance, days)
        return instance

    def update(self, instance, validated_data):
        missing = 'planned_days' not in validated_data
        days = validated_data.pop('planned_days', None)
        instance = super().update(instance, validated_data)
        if not missing:
            self._save_days(instance, days)
        return instance


def planned_days_field():
    # JSONField: nhận số, chuỗi «6,5» hoặc list 1 phần tử (form-data / dict(QueryDict))
    return serializers.JSONField(write_only=True, required=False, allow_null=True)


class PersonnelTaskSerializer(CustomerFieldMixin, PlannedDaysMixin, serializers.ModelSerializer):
    customer_via_building = True
    plan_kind = 'maintenance'
    planned_days = planned_days_field()
    building_name = serializers.CharField(source='building.name', read_only=True)
    building_code = serializers.CharField(source='building.code', read_only=True)
    building_responsible_user = serializers.CharField(source='building.responsible_user', read_only=True)
    system_type_name = serializers.SerializerMethodField()
    category_name = serializers.SerializerMethodField()
    incident_id = serializers.SerializerMethodField()
    incident_title = serializers.SerializerMethodField()
    incident_error_description = serializers.SerializerMethodField()
    # Việc làm bù đợt nợ của HĐ đã hết hạn: id HĐ đó (services/round_debts.py), None = việc thường
    makeup_schedule_id = serializers.SerializerMethodField()

    def get_makeup_schedule_id(self, obj):
        if getattr(obj, 'work_type', None) != 'maintenance':
            return None
        root = self.root
        cache = getattr(root, '_makeup_map', None)
        if cache is None:
            from app.services.round_debts import makeup_map

            cache = makeup_map()
            root._makeup_map = cache
        link = cache.get(obj.pk)
        return link[0] if link else None

    def get_incident_id(self, obj):
        return obj.incident_id if obj.incident else None

    def get_incident_title(self, obj):
        return obj.incident.title if obj.incident else None

    def get_incident_error_description(self, obj):
        return obj.incident.error_description if obj.incident else None

    def get_system_type_name(self, obj):
        return obj.system_type.name if obj.system_type else None

    def get_category_name(self, obj):
        """Lấy tên danh mục (category) từ building.parent hierarchy.

        Giống với logic trong MaintenanceScheduleSerializer.get_category_name,
        nhưng sử dụng trực tiếp từ obj.building của PersonnelTask.
        """
        try:
            building = getattr(obj, 'building', None)
        except Exception:
            building = None

        if not building:
            return None

        current = building.parent
        max_depth = 5  # Giới hạn độ sâu để tránh vòng lặp vô hạn

        while current and max_depth > 0:
            if getattr(current, 'building_type', None) == 'category':
                return getattr(current, 'name', None)
            current = getattr(current, 'parent', None)
            max_depth -= 1

        return None
    work_type_display = serializers.CharField(source='get_work_type_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    leader_name = serializers.CharField(source='leader.full_name', read_only=True)
    leader_id = serializers.IntegerField(source='leader.id', read_only=True)
    zone_name = serializers.SerializerMethodField()
    assignments = serializers.SerializerMethodField()
    daily_staffing = serializers.SerializerMethodField()
    # Lưới phân công theo ngày có ≥ 1 người — bước Lên lịch → Có người làm (maintenance_dispatch, đầu file)
    has_staff = serializers.SerializerMethodField()
    # Đảm bảo excluded_dates / excluded_date_notes luôn có trong response (cho Lịch công tác - trạng thái Đang tạm ngừng)
    excluded_dates = serializers.JSONField(required=False, allow_null=True, default=list)
    excluded_date_notes = serializers.JSONField(required=False, allow_null=True, default=dict)
    overtime_dates = serializers.JSONField(required=False, allow_null=True, default=list)
    overtime_date_notes = serializers.JSONField(required=False, allow_null=True, default=dict)

    def get_zone_name(self, obj):
        """Tìm zone name từ building parent"""
        if not obj.building:
            return None
        
        current = obj.building.parent
        max_depth = 5
        while current and max_depth > 0:
            if current.building_type == 'zone':
                return current.name
            current = current.parent
            max_depth -= 1
        return None

    def get_assignments(self, obj):
        """Trả về danh sách nhân viên được phân công"""
        assignments = obj.assignments.all() if hasattr(obj, 'assignments') else []
        return [
            {
                'id': assignment.id,
                'user_id': assignment.user.id if assignment.user else None,
                'user_name': assignment.user.full_name if assignment.user else None,
                'role': assignment.role or '',
            }
            for assignment in assignments
        ]

    def get_has_staff(self, obj):
        annotated = getattr(obj, '_has_staff', None)
        if annotated is not None:
            return bool(annotated)
        if not getattr(obj, 'pk', None):
            return False
        cache = getattr(obj, '_prefetched_objects_cache', None) or {}
        if 'daily_staffing' in cache:
            return bool(cache['daily_staffing'])
        try:
            return obj.daily_staffing.exists()
        except Exception:
            return None

    def get_daily_staffing(self, obj):
        """Lịch phân công theo ngày (embed cho Lịch công tác / form edit)."""
        from app.services.personnel_task_daily_staffing import serialize_daily_staffing_compact

        rows = None
        if hasattr(obj, '_prefetched_objects_cache') and 'daily_staffing' in obj._prefetched_objects_cache:
            rows = list(obj.daily_staffing.all())
        elif hasattr(obj, 'daily_staffing'):
            try:
                rows = list(obj.daily_staffing.all())
            except Exception:
                rows = None
        return serialize_daily_staffing_compact(obj, rows=rows)

    def to_representation(self, instance):
        """Override để đảm bảo excluded_dates luôn là array"""
        data = super().to_representation(instance)
        
        # Đảm bảo excluded_dates luôn là array
        if 'excluded_dates' in data:
            excluded_dates = data['excluded_dates']
            if excluded_dates is None:
                data['excluded_dates'] = []
            elif isinstance(excluded_dates, str):
                # Nếu là string, parse JSON hoặc chuyển thành array
                import json
                try:
                    parsed = json.loads(excluded_dates) if excluded_dates.strip() else []
                    data['excluded_dates'] = parsed if isinstance(parsed, list) else [excluded_dates]
                except (json.JSONDecodeError, AttributeError):
                    # Nếu không parse được, chuyển thành array với 1 phần tử
                    data['excluded_dates'] = [excluded_dates] if excluded_dates else []
            elif not isinstance(excluded_dates, list):
                # Nếu không phải list, chuyển thành array
                data['excluded_dates'] = [excluded_dates] if excluded_dates else []
        
        # Đảm bảo excluded_date_notes luôn là dict
        if 'excluded_date_notes' in data:
            excluded_date_notes = data['excluded_date_notes']
            if excluded_date_notes is None:
                data['excluded_date_notes'] = {}
            elif isinstance(excluded_date_notes, str):
                import json
                try:
                    parsed = json.loads(excluded_date_notes) if excluded_date_notes.strip() else {}
                    data['excluded_date_notes'] = parsed if isinstance(parsed, dict) else {}
                except (json.JSONDecodeError, AttributeError):
                    data['excluded_date_notes'] = {}
            elif not isinstance(excluded_date_notes, dict):
                data['excluded_date_notes'] = {}

        for list_field, default_empty in (('overtime_dates', []),):
            if list_field in data:
                val = data[list_field]
                if val is None:
                    data[list_field] = default_empty
                elif isinstance(val, str):
                    import json
                    try:
                        parsed = json.loads(val) if val.strip() else default_empty
                        data[list_field] = parsed if isinstance(parsed, list) else [val]
                    except (json.JSONDecodeError, AttributeError):
                        data[list_field] = [val] if val else default_empty
                elif not isinstance(val, list):
                    data[list_field] = [val] if val else default_empty

        for dict_field in ('overtime_date_notes',):
            if dict_field in data:
                val = data[dict_field]
                if val is None:
                    data[dict_field] = {}
                elif isinstance(val, str):
                    import json
                    try:
                        parsed = json.loads(val) if val.strip() else {}
                        data[dict_field] = parsed if isinstance(parsed, dict) else {}
                    except (json.JSONDecodeError, AttributeError):
                        data[dict_field] = {}
                elif not isinstance(val, dict):
                    data[dict_field] = {}
        
        return data

    def validate(self, attrs):
        attrs = _normalize_schedule_json_fields(attrs)
        from app.services.terminate_assignment_cutover import assert_users_assignable

        leader = attrs.get('leader')
        if leader is not None:
            leader_id = leader.id if hasattr(leader, 'id') else leader
            existing_leader = getattr(self.instance, 'leader_id', None) if self.instance else None
            if leader_id and leader_id != existing_leader:
                assert_users_assignable([leader_id], field='leader')

        # Công việc sự cố phải gắn phiếu Incident (tránh orphan lệch Tổng quan / Lịch).
        work_type = attrs.get('work_type')
        if work_type is None and self.instance is not None:
            work_type = self.instance.work_type
        if work_type == 'incident':
            if 'incident' in attrs:
                incident = attrs.get('incident')
            elif self.instance is not None:
                incident = self.instance.incident_id
            else:
                incident = None
            if not incident:
                raise serializers.ValidationError({
                    'incident': (
                        'Công việc sự cố phải gắn phiếu Sự cố. '
                        'Hãy phân công từ trang Sự cố, không tạo task sự cố độc lập.'
                    ),
                })
        return attrs

    class Meta:
        model = PersonnelTask
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at']


class PersonnelTaskListSerializer(PersonnelTaskSerializer):
    """List nhẹ cho Điều phối — giữ assignments (cột NV), bỏ daily_staffing.

    Staffing theo ngày load qua retrieve hoặc GET .../daily-staffing/.
    Client cần days trên list (Lịch công tác / Dashboard) gửi ?full=1.
    """

    def get_fields(self):
        fields = super().get_fields()
        fields.pop('daily_staffing', None)
        return fields


class WorkLogSerializer(serializers.ModelSerializer):
    user_name = serializers.CharField(source='user.full_name', read_only=True)
    task_building_name = serializers.CharField(source='personnel_task.building.name', read_only=True)
    task_system_type_name = serializers.CharField(source='personnel_task.system_type.name', read_only=True)

    class Meta:
        model = WorkLog
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at']


def _validate_date_range(attrs, instance, start_field, end_field, message):
    """Chỉ kiểm tra khi request có đổi một trong hai ngày (không chặn sửa trường khác của dữ liệu cũ)."""
    if start_field not in attrs and end_field not in attrs:
        return
    start = attrs.get(start_field, getattr(instance, start_field, None))
    end = attrs.get(end_field, getattr(instance, end_field, None))
    if start and end and end < start:
        raise serializers.ValidationError({end_field: message})


def _validate_schedule_constraint(attrs, instance=None):
    """Require constraint_date for hard date constraints (Sprint 2)."""
    ctype = attrs.get('constraint_type')
    if ctype is None and instance is not None:
        ctype = getattr(instance, 'constraint_type', 'ASAP')
    ctype = (ctype or 'ASAP').upper()
    if 'constraint_type' in attrs:
        attrs['constraint_type'] = ctype
    cdate = attrs.get('constraint_date')
    if 'constraint_date' not in attrs and instance is not None:
        cdate = getattr(instance, 'constraint_date', None)
    if ctype in ('MSO', 'MFO', 'SNET', 'SNLT', 'FNET', 'FNLT') and not cdate:
        raise serializers.ValidationError({
            'constraint_date': f'constraint_date bắt buộc khi constraint_type={ctype}.',
        })
    return attrs


class ProjectItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProjectItem
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at']

    def _apply_weight_override(self, validated_data):
        if 'weight' not in validated_data:
            return
        weight = validated_data.get('weight')
        try:
            weight_int = int(weight or 0)
        except (TypeError, ValueError):
            weight_int = 0
        if weight_int > 0:
            validated_data['weight_override'] = True
        else:
            validated_data['weight_override'] = False
            validated_data['weight'] = 0

    def validate(self, attrs):
        _validate_date_range(
            attrs, self.instance, 'start_date', 'planned_end_date',
            'Ngày kết thúc không được nhỏ hơn ngày bắt đầu',
        )
        return _validate_schedule_constraint(attrs, self.instance)

    def create(self, validated_data):
        self._apply_weight_override(validated_data)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        self._apply_weight_override(validated_data)
        return super().update(instance, validated_data)


class ProjectPhaseSerializer(serializers.ModelSerializer):
    items = ProjectItemSerializer(many=True, read_only=True)

    class Meta:
        model = ProjectPhase
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at']

    def _apply_weight_override(self, validated_data):
        if 'weight' not in validated_data:
            return
        weight = validated_data.get('weight')
        try:
            weight_int = int(weight or 0)
        except (TypeError, ValueError):
            weight_int = 0
        if weight_int > 0:
            validated_data['weight_override'] = True
        else:
            validated_data['weight_override'] = False
            validated_data['weight'] = 0

    def validate(self, attrs):
        _validate_date_range(
            attrs, self.instance, 'start_date', 'planned_end_date',
            'Ngày kết thúc không được nhỏ hơn ngày bắt đầu',
        )
        return _validate_schedule_constraint(attrs, self.instance)

    def create(self, validated_data):
        self._apply_weight_override(validated_data)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        self._apply_weight_override(validated_data)
        return super().update(instance, validated_data)


class ProjectListSerializer(CustomerFieldMixin, serializers.ModelSerializer):
    customer_kind = 'project'
    site_kind = 'project'
    """Serializer gọn cho danh sách — không nested phases/tasks."""
    organization_name = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()
    project_manager_name = serializers.SerializerMethodField()
    building_name = serializers.SerializerMethodField()
    start_date = serializers.SerializerMethodField()
    planned_end_date = serializers.SerializerMethodField()
    duration_days = serializers.SerializerMethodField()
    remaining_days = serializers.SerializerMethodField()
    overdue_days = serializers.SerializerMethodField()
    schedule_status = serializers.SerializerMethodField()
    file_count = serializers.IntegerField(read_only=True, default=0)
    is_pinned = serializers.BooleanField(read_only=True, default=False)

    class Meta:
        model = Project
        fields = [
            'id', 'code', 'name', 'description', 'work_scope',
            'organization', 'organization_name', 'building',
            'building_name', 'address', 'contact_person', 'contact_phone',
            'start_date', 'planned_end_date', 'actual_end_date',
            'overall_progress', 'planned_progress',
            'duration_days', 'remaining_days', 'overdue_days', 'schedule_status',
            'status', 'acceptance_date', 'closed_date',
            'project_manager', 'project_manager_name',
            'created_by', 'created_by_name',
            'converted_to_maintenance', 'maintenance_schedule_id',
            'converted_to_warranty', 'warranty_project_id',
            'file_count', 'is_pinned',
            'created_at', 'updated_at',
        ]

    def get_organization_name(self, obj):
        return obj.organization.name if getattr(obj, 'organization', None) else None

    def get_created_by_name(self, obj):
        return obj.created_by.full_name if getattr(obj, 'created_by', None) else None

    def get_project_manager_name(self, obj):
        return obj.project_manager.full_name if getattr(obj, 'project_manager', None) else None

    def get_building_name(self, obj):
        if obj.building_name:
            return obj.building_name
        return obj.building.name if getattr(obj, 'building', None) else None

    def _schedule_metrics(self, obj):
        from app.services.project_planned_progress import schedule_metrics
        return schedule_metrics(obj.overall_progress, obj.planned_progress)

    def _resolved_schedule_dates(self, obj):
        derived_start_candidates = [
            getattr(obj, '_phase_start_date', None),
            getattr(obj, '_item_start_date', None),
            getattr(obj, '_task_start_date', None),
        ]
        derived_finish_candidates = [
            getattr(obj, '_phase_finish_date', None),
            getattr(obj, '_item_finish_date', None),
            getattr(obj, '_task_finish_date', None),
        ]
        derived_start = min((d for d in derived_start_candidates if d is not None), default=None)
        derived_finish = max((d for d in derived_finish_candidates if d is not None), default=None)
        return obj.start_date or derived_start, obj.planned_end_date or derived_finish

    def get_start_date(self, obj):
        start_date, _ = self._resolved_schedule_dates(obj)
        return start_date.isoformat() if start_date else None

    def get_planned_end_date(self, obj):
        _, planned_end_date = self._resolved_schedule_dates(obj)
        return planned_end_date.isoformat() if planned_end_date else None

    def get_duration_days(self, obj):
        from app.services.project_planned_progress import calc_duration_days
        start_date, planned_end_date = self._resolved_schedule_dates(obj)
        return calc_duration_days(start_date, planned_end_date)

    def get_remaining_days(self, obj):
        from app.services.project_planned_progress import calc_remaining_days
        start_date, planned_end_date = self._resolved_schedule_dates(obj)
        return calc_remaining_days(
            start_date,
            planned_end_date,
            progress_percent=obj.overall_progress,
        )

    def get_overdue_days(self, obj):
        """Số ngày trễ so với ngày kết thúc dự kiến (0 nếu chưa trễ hoặc đã xong)."""
        from datetime import date

        from app.services.project_lifecycle import PROJECT_ACTIVE_STATUSES

        if obj.status not in PROJECT_ACTIVE_STATUSES:
            return 0
        if int(getattr(obj, 'overall_progress', 0) or 0) >= 100:
            return 0
        _, planned_end_date = self._resolved_schedule_dates(obj)
        if not planned_end_date:
            return 0
        return max((date.today() - planned_end_date).days, 0)

    def get_schedule_status(self, obj):
        if obj.status == 'planning':
            return 'upcoming'

        if int(getattr(obj, 'overall_progress', 0) or 0) >= 100:
            return 'on_track'

        tasks_total = getattr(obj, '_tasks_total', None)
        tasks_completed = getattr(obj, '_tasks_completed', None)
        if tasks_total is None or tasks_completed is None:
            try:
                tasks_qs = obj.tasks.all()
                tasks_total = tasks_qs.count()
                tasks_completed = tasks_qs.filter(status='completed').count()
            except Exception:
                tasks_total = 0
                tasks_completed = 0

        if int(tasks_total or 0) > 0 and int(tasks_completed or 0) >= int(tasks_total or 0):
            return 'on_track'

        overdue_open = getattr(obj, '_tasks_overdue_open', None)
        if overdue_open is None:
            try:
                from datetime import date

                today = date.today()
                overdue_open = obj.tasks.filter(due_date__lt=today).exclude(status='completed').count()
            except Exception:
                overdue_open = 0

        metrics = self._schedule_metrics(obj)
        if metrics.get('schedule_status') == 'behind' and int(overdue_open or 0) <= 0:
            return 'on_track'

        return metrics['schedule_status']


class ProjectSerializer(CustomerFieldMixin, serializers.ModelSerializer):
    customer_kind = 'project'
    site_kind = 'project'
    phases = ProjectPhaseSerializer(many=True, read_only=True)
    organization_name = serializers.CharField(source='organization.name', read_only=True)
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True)
    project_manager_name = serializers.CharField(source='project_manager.full_name', read_only=True)

    class Meta:
        model = Project
        fields = '__all__'
        # Tiến độ do rollup tính; người nghiệm thu/đóng và chuyển đổi do action ghi
        read_only_fields = [
            'id', 'created_at', 'updated_at', 'version',
            'overall_progress', 'planned_progress',
            'created_by', 'accepted_by', 'closed_by',
            'converted_to_maintenance', 'maintenance_schedule_id',
            'converted_to_warranty', 'warranty_project_id',
        ]

    def validate(self, attrs):
        from app.services.project_lifecycle import apply_status_change, status_change_error

        instance = self.instance
        start = attrs.get('start_date', getattr(instance, 'start_date', None))
        end = attrs.get('planned_end_date', getattr(instance, 'planned_end_date', None))
        if start and end and end < start:
            raise serializers.ValidationError({
                'planned_end_date': 'Ngày kết thúc dự kiến không được nhỏ hơn ngày bắt đầu',
            })

        new_status = attrs.get('status')
        if new_status is None and instance is None:
            new_status = attrs['status'] = 'planning'
        if new_status is not None:
            error = status_change_error(instance, new_status)
            if error:
                raise serializers.ValidationError({'status': error})
            request = self.context.get('request')
            apply_status_change(instance, attrs, user=getattr(request, 'user', None))
        return attrs

    def _sync_building_snapshot(self, data):
        """Đồng bộ tên/địa chỉ từ Building khi chọn công trình có sẵn."""
        building = data.get('building', serializers.empty)
        if building is serializers.empty:
            return data
        if building is None:
            return data
        bname = (getattr(building, 'name', None) or '').strip()
        baddr = (getattr(building, 'address', None) or '').strip()
        if bname and not (data.get('building_name') or '').strip():
            data['building_name'] = bname
        if baddr and not (data.get('address') or '').strip():
            data['address'] = baddr
        return data

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not (data.get('building_name') or '').strip() and instance.building_id:
            data['building_name'] = instance.building.name if instance.building else None
        if not (data.get('address') or '').strip() and instance.building_id:
            data['address'] = (instance.building.address if instance.building else None) or None
        return data

    def create(self, validated_data):
        data = validated_data.copy()
        # Xử lý assigned_to nếu là string
        if 'assigned_to' in data and isinstance(data['assigned_to'], str):
            try:
                data['assigned_to'] = int(data['assigned_to'])
            except (ValueError, TypeError):
                data['assigned_to'] = None
        data = self._sync_building_snapshot(data)
        return super().create(data)

    def update(self, instance, validated_data):
        data = validated_data.copy()
        # Xử lý assigned_to nếu là string
        if 'assigned_to' in data and isinstance(data['assigned_to'], str):
            try:
                data['assigned_to'] = int(data['assigned_to'])
            except (ValueError, TypeError):
                data['assigned_to'] = None
        data = self._sync_building_snapshot(data)
        return super().update(instance, data)


class ProjectScheduleDependencySerializer(serializers.ModelSerializer):
    class Meta:
        model = ProjectScheduleDependency
        fields = [
            'id', 'project', 'predecessor_type', 'predecessor_id',
            'successor_type', 'successor_id', 'dependency_type', 'lag_days', 'created_at',
        ]
        read_only_fields = ['id', 'created_at']

    def validate(self, attrs):
        from app.services.schedule.dependency_graph import validate_no_cycle_for_project
        from app.services.schedule.entity_ref import EntityRef

        project = attrs.get('project') or getattr(self.instance, 'project', None)
        pred_type = attrs.get('predecessor_type', getattr(self.instance, 'predecessor_type', None))
        pred_id = attrs.get('predecessor_id', getattr(self.instance, 'predecessor_id', None))
        succ_type = attrs.get('successor_type', getattr(self.instance, 'successor_type', None))
        succ_id = attrs.get('successor_id', getattr(self.instance, 'successor_id', None))
        dep_type = (attrs.get('dependency_type') or getattr(self.instance, 'dependency_type', None) or 'FS')
        dep_type = str(dep_type).upper()
        attrs['dependency_type'] = dep_type

        if dep_type not in ('FS', 'SS', 'FF', 'SF'):
            raise serializers.ValidationError({
                'dependency_type': 'Chỉ hỗ trợ FS, SS, FF, SF.',
            })

        if pred_type == succ_type and pred_id == succ_id:
            raise serializers.ValidationError('Predecessor và successor không được trùng nhau.')

        if not project:
            raise serializers.ValidationError({'project': 'Required'})

        cycle = validate_no_cycle_for_project(
            project.id,
            EntityRef(pred_type, pred_id),
            EntityRef(succ_type, succ_id),
            exclude_id=getattr(self.instance, 'id', None),
        )
        if cycle:
            raise serializers.ValidationError({
                'error': 'circular_dependency',
                'message': 'Thêm liên kết này tạo vòng lặp phụ thuộc.',
                'cycle': cycle,
            })
        return attrs


class ProjectScheduleLogSerializer(serializers.ModelSerializer):
    triggered_by_name = serializers.CharField(source='triggered_by.full_name', read_only=True)

    class Meta:
        model = ProjectScheduleLog
        fields = '__all__'
        read_only_fields = ['id', 'created_at']


class ProjectBaselineCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200)
    description = serializers.CharField(required=False, allow_blank=True, default='')
    set_active = serializers.BooleanField(required=False, default=True)


class ProjectBaselineSerializer(serializers.ModelSerializer):
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True)
    item_count = serializers.SerializerMethodField()
    is_active = serializers.SerializerMethodField()

    class Meta:
        model = ProjectBaseline
        fields = [
            'id', 'project', 'name', 'description', 'created_at',
            'created_by', 'created_by_name', 'item_count', 'is_active',
        ]
        read_only_fields = fields

    def get_item_count(self, obj):
        return obj.items.count()

    def get_is_active(self, obj):
        active_id = self.context.get('active_baseline_id')
        return obj.id == active_id


class ProjectAssignmentSerializer(serializers.ModelSerializer):
    user_name = serializers.CharField(source='user.full_name', read_only=True)
    project_name = serializers.CharField(source='project.name', read_only=True)

    class Meta:
        model = ProjectAssignment
        fields = '__all__'
        read_only_fields = ['id', 'assigned_at']

    def validate(self, attrs):
        instance = getattr(self, 'instance', None)
        p_from = attrs.get('participation_from', getattr(instance, 'participation_from', None))
        p_to = attrs.get('participation_to', getattr(instance, 'participation_to', None))
        if p_from and p_to and p_to < p_from:
            raise serializers.ValidationError({
                'participation_to': 'Ngày đến phải sau hoặc bằng ngày tham gia từ',
            })

        user = attrs.get('user')
        if user is None and instance is not None:
            user = instance.user
        status = attrs.get('status', getattr(instance, 'status', 'active') if instance else 'active')
        if user is not None and status == 'active':
            from app.services.terminate_assignment_cutover import assert_users_assignable
            user_id = user.id if hasattr(user, 'id') else user
            assert_users_assignable([user_id], field='user')
        return attrs


class ProjectTaskSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source='project.name', read_only=True)
    phase_name = serializers.CharField(source='phase.name', read_only=True)
    item_name = serializers.CharField(source='item.name', read_only=True)
    parent_task_name = serializers.CharField(source='parent_task.name', read_only=True)
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True)
    subtasks_count = serializers.SerializerMethodField()

    class Meta:
        model = ProjectTask
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at', 'planned_progress', 'duration_days']

    def get_subtasks_count(self, obj):
        if hasattr(obj, '_subtasks_count'):
            return obj._subtasks_count
        try:
            return obj.subtasks.count()
        except Exception:
            return 0

    def _normalize_status_progress(self, instance, validated_data):
        status = validated_data.get('status', getattr(instance, 'status', None))
        progress = validated_data.get('progress_percent', getattr(instance, 'progress_percent', 0))
        try:
            progress_value = int(progress or 0)
        except (TypeError, ValueError):
            progress_value = 0

        # `completed` must always be 100% for stable rollup/schedule status.
        if status == 'completed' and progress_value < 100:
            validated_data['progress_percent'] = 100
            return

        # Keep status aligned when caller updates progress directly.
        if 'progress_percent' in validated_data and 'status' not in validated_data and progress_value >= 100:
            validated_data['status'] = 'completed'

    def validate(self, attrs):
        _validate_date_range(
            attrs, self.instance, 'start_date', 'due_date',
            'Hạn hoàn thành không được nhỏ hơn ngày bắt đầu',
        )
        self._validate_structure(attrs)
        return _validate_schedule_constraint(attrs, self.instance)

    def _validate_structure(self, attrs):
        """
        Giai đoạn / hạng mục / công việc cha phải cùng dự án và khớp nhau.
        Chọn hạng mục mà chưa chọn giai đoạn → tự lấy giai đoạn của hạng mục.
        Chỉ kiểm tra khi request đổi một trong các trường này.
        """
        keys = {'project', 'phase', 'item', 'parent_task'}
        if not keys & set(attrs):
            return
        inst = self.instance

        def current(field):
            return attrs[field] if field in attrs else getattr(inst, field, None) if inst else None

        project = current('project')
        phase = current('phase')
        item = current('item')
        parent = current('parent_task')

        if item is not None:
            if phase is None:
                attrs['phase'] = phase = item.phase
            elif item.phase_id != phase.id:
                raise serializers.ValidationError({'item': 'Hạng mục không thuộc giai đoạn đã chọn'})
        if phase is not None and project is not None and phase.project_id != project.id:
            raise serializers.ValidationError({'phase': 'Giai đoạn không thuộc dự án này'})
        if parent is not None:
            if inst is not None and parent.id == inst.id:
                raise serializers.ValidationError({'parent_task': 'Công việc không thể là cha của chính nó'})
            if project is not None and parent.project_id != project.id:
                raise serializers.ValidationError({'parent_task': 'Công việc cha phải cùng dự án'})
            if parent.parent_task_id:
                raise serializers.ValidationError({'parent_task': 'Chỉ hỗ trợ 2 cấp: công việc cha phải là công việc chính'})
            if inst is not None and inst.subtasks.exists():
                raise serializers.ValidationError({'parent_task': 'Công việc đang có công việc con, không thể làm công việc con'})

    def create(self, validated_data):
        self._normalize_status_progress(None, validated_data)
        if 'weight' in validated_data:
            try:
                weight_int = int(validated_data.get('weight') or 0)
            except (TypeError, ValueError):
                weight_int = 0
            if weight_int > 0:
                validated_data['weight_override'] = True
            else:
                validated_data['weight_override'] = False
                validated_data['weight'] = 0
        return super().create(validated_data)

    def update(self, instance, validated_data):
        self._normalize_status_progress(instance, validated_data)
        if 'weight' in validated_data:
            try:
                weight_int = int(validated_data.get('weight') or 0)
            except (TypeError, ValueError):
                weight_int = 0
            if weight_int > 0:
                validated_data['weight_override'] = True
            else:
                validated_data['weight_override'] = False
                validated_data['weight'] = 0
        elif 'planned_effort' in validated_data and 'weight_override' not in validated_data:
            validated_data['weight_override'] = False
        return super().update(instance, validated_data)


class ProjectTaskDocumentSerializer(serializers.ModelSerializer):
    uploaded_by_name = serializers.CharField(source='uploaded_by.full_name', read_only=True)
    task_name = serializers.CharField(source='task.name', read_only=True)
    file_url = serializers.SerializerMethodField()

    class Meta:
        model = ProjectTaskDocument
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'uploaded_by']

    def validate_file(self, value):
        return validate_attachment_upload(value)

    def get_file_url(self, obj):
        """Return external link URL only. Uploaded files use the download API."""
        from .project_document_utils import build_document_public_url
        request = self.context.get('request')
        if obj.doc_type == 'file' or obj.file:
            return None
        return build_document_public_url(request, obj)

    def create(self, validated_data):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            validated_data['uploaded_by'] = request.user
        if validated_data.get('file'):
            validated_data['url'] = ''
        return super().create(validated_data)


# File đính kèm Dự án / Hạng mục nhỏ nhận mọi định dạng (dwg, zip, rar, pptx…) nên KHÔNG dùng danh sách cho phép
# của Tài nguyên. Chỉ chặn loại trình duyệt chạy được script khi mở cùng tên miền app (XSS lưu trữ, 2026-11-28).
BLOCKED_ATTACHMENT_EXTENSIONS = {
    '.html', '.htm', '.xhtml', '.xht', '.shtml', '.mht', '.mhtml', '.svg', '.svgz', '.xml', '.xsl', '.xslt',
    '.js', '.mjs', '.php', '.phtml', '.asp', '.aspx', '.jsp',
}
_ACTIVE_CONTENT_MARKERS = (b'<html', b'<!doctype html', b'<svg', b'<script', b'<?xml')


def validate_attachment_upload(value):
    """Chặn file đính kèm mở được như trang web / ảnh SVG (đuôi, hoặc nội dung đầu file là HTML / SVG / XML)."""
    if not value:
        return value
    ext = os.path.splitext(os.path.basename(getattr(value, 'name', '') or ''))[1].lower()
    if ext in BLOCKED_ATTACHMENT_EXTENSIONS:
        raise serializers.ValidationError(
            f'Không nhận file {ext} (có thể chứa mã chạy trên trình duyệt). Hãy nén .zip hoặc xuất PDF rồi tải lên.'
        )
    try:
        head = value.read(512)
        value.seek(0)
    except Exception:
        return value
    if ext in ('', '.txt') and head.lstrip()[:16].lower().startswith(_ACTIVE_CONTENT_MARKERS):
        raise serializers.ValidationError('Nội dung file là trang web / SVG — không nhận. Hãy nén .zip hoặc xuất PDF.')
    return value


def validate_pdf_upload(value):
    """PDF khách xác nhận (Sự cố): đuôi .pdf và nội dung bắt đầu bằng %PDF."""
    if not value:
        return value
    ext = os.path.splitext(os.path.basename(getattr(value, 'name', '') or ''))[1].lower()
    try:
        head = value.read(1024)
        value.seek(0)
    except Exception:
        head = b''
    if ext != '.pdf' or b'%PDF' not in head:
        raise serializers.ValidationError('Chỉ nhận file PDF.')
    return value


class ProjectFileSerializer(serializers.ModelSerializer):
    uploaded_by_name = serializers.CharField(source='uploaded_by.full_name', read_only=True)

    class Meta:
        model = ProjectFile
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'uploaded_by']

    def validate_file(self, value):
        return validate_attachment_upload(value)

    def create(self, validated_data):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            validated_data['uploaded_by'] = request.user
        return super().create(validated_data)


class ProjectTaskAssignmentSerializer(serializers.ModelSerializer):
    user_name = serializers.CharField(source='user.full_name', read_only=True)
    task_name = serializers.CharField(source='task.name', read_only=True)

    class Meta:
        model = ProjectTaskAssignment
        fields = '__all__'
        read_only_fields = ['id', 'assigned_at']

    def validate(self, attrs):
        user = attrs.get('user')
        if user is None and self.instance is not None:
            return attrs
        if user is not None:
            from app.services.terminate_assignment_cutover import assert_users_assignable
            user_id = user.id if hasattr(user, 'id') else user
            assert_users_assignable([user_id], field='user')
        return attrs


class DailyStaffingAssignmentSerializer(serializers.Serializer):
    user_id = serializers.IntegerField(min_value=1)
    shift = serializers.ChoiceField(
        choices=['full', 'am', 'pm'],
        required=False,
        default='full',
    )


class DailyStaffingDaySerializer(serializers.Serializer):
    work_date = serializers.DateField()
    user_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        allow_empty=True,
        required=False,
        default=list,
    )
    assignments = DailyStaffingAssignmentSerializer(
        many=True,
        required=False,
        allow_empty=True,
    )


class DailyStaffingBulkSerializer(serializers.Serializer):
    from_date = serializers.DateField(required=False, allow_null=True)
    to_date = serializers.DateField(required=False, allow_null=True)
    replace_range = serializers.BooleanField(required=False, default=True)
    days = DailyStaffingDaySerializer(many=True)
    personnel_ids = serializers.ListField(
        child=serializers.IntegerField(),
        required=False,
        allow_null=True,
    )

    def validate(self, attrs):
        from_date = attrs.get('from_date')
        to_date = attrs.get('to_date')
        if from_date and to_date and to_date < from_date:
            raise serializers.ValidationError({'to_date': 'Ngày đến phải sau hoặc bằng ngày từ.'})
        return attrs


class ProjectAcceptanceSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source='project.name', read_only=True)
    accepted_by_name = serializers.CharField(source='accepted_by.full_name', read_only=True)

    class Meta:
        model = ProjectAcceptance
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at']


class IncidentAssignmentSerializer(serializers.ModelSerializer):
    user_name = serializers.CharField(source='user.full_name', read_only=True)
    incident_title = serializers.CharField(source='incident.title', read_only=True)

    class Meta:
        model = IncidentAssignment
        fields = '__all__'
        read_only_fields = ['id', 'assigned_at']


class MaintenanceCycleSerializer(serializers.ModelSerializer):
    class Meta:
        model = MaintenanceCycle
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at']


def _names_from_users_map(users_map, ids):
    """Lấy tên user từ users_map (bulk load) — tránh N+1 query."""
    if not ids:
        return []
    names = []
    for uid in ids:
        try:
            user = users_map.get(int(uid))
        except (TypeError, ValueError):
            user = None
        if user:
            names.append(user.full_name)
    return names


def _repair_revenue_date(obj):
    """Ngày ghi nhận doanh thu: ngày trả, hoặc ngày dự kiến / cập nhật nếu phiếu đã xong."""
    annotated = getattr(obj, 'revenue_date', None)
    if annotated is not None:
        return annotated
    return obj.actual_return_date or obj.expected_return_date or getattr(obj, 'updated_at', None)


class RepairListSerializer(RepairCostNoteMixin, RepairReturnWaitMixin, RepairCodeFieldMixin, CustomerFieldMixin, serializers.ModelSerializer):
    customer_kind = 'repair'
    site_kind = 'repair'
    """Serializer nhẹ cho list — không trả ảnh / báo cáo kỹ thuật."""
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True)
    assigned_to_names = serializers.SerializerMethodField()
    leader_name = serializers.CharField(source='leader.full_name', read_only=True, allow_null=True)
    daily_staffing = serializers.SerializerMethodField()
    revenue_date = serializers.SerializerMethodField()

    class Meta:
        model = Repair
        fields = [
            'id', 'equipment', 'building_name', 'address', 'phone',
            'system_type_name', 'equipment_name', 'repair_location',
            'model', 'serial_number', 'warranty_status', 'warranty_start_date',
            'warranty_period_months', 'is_chargeable', 'estimated_cost', 'actual_cost',
            'receive_date', 'expected_return_date', 'actual_return_date', 'revenue_date',
            'excluded_dates', 'excluded_date_notes',
            'overtime_dates', 'overtime_date_notes',
            'linked_incident', 'linked_maintenance', 'description', 'status',
            'assigned_to_ids', 'assigned_to_names',
            'leader', 'leader_name',
            'daily_staffing',
            'created_at', 'updated_at', 'created_by',
            'created_by_name',
        ]
        read_only_fields = fields

    def get_revenue_date(self, obj):
        value = _repair_revenue_date(obj)
        if value is None:
            return None
        return serializers.DateTimeField().to_representation(value)

    def get_assigned_to_names(self, obj):
        users_map = self.context.get('users_map') or {}
        return _names_from_users_map(users_map, obj.assigned_to_ids or [])

    def get_daily_staffing(self, obj):
        from app.services.repair_daily_staffing import serialize_daily_staffing_compact
        rows = None
        if hasattr(obj, '_prefetched_objects_cache') and 'daily_staffing' in obj._prefetched_objects_cache:
            rows = list(obj.daily_staffing.all())
        return serialize_daily_staffing_compact(obj, rows=rows)


REPAIR_IMAGE_FIELD_NAMES = (
    'before_image', 'before_image_2', 'before_image_3',
    'after_image', 'after_image_2', 'after_image_3',
)


def _repair_image_file_exists(instance, field_name):
    """Ảnh chỉ hợp lệ khi file thực sự tồn tại trên disk (tránh path cũ trong DB sau deploy)."""
    import os
    image = getattr(instance, field_name, None)
    if not image or not getattr(image, 'name', None):
        return False
    try:
        return os.path.isfile(image.path)
    except Exception:
        return False


class RepairSerializer(RepairCostNoteMixin, RepairReturnWaitMixin, RepairCodeFieldMixin, CustomerFieldMixin, PlannedDaysMixin, serializers.ModelSerializer):
    customer_kind = 'repair'
    site_kind = 'repair'
    plan_kind = 'repair'
    planned_days = planned_days_field()
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True)
    assigned_to_names = serializers.SerializerMethodField()
    leader_name = serializers.CharField(source='leader.full_name', read_only=True, allow_null=True)
    daily_staffing = serializers.SerializerMethodField()

    class Meta:
        model = Repair
        fields = '__all__'
        # created_by do máy chủ gán lúc tạo (perform_create) — PATCH không đổi được người tạo (2026-11-28)
        read_only_fields = ['id', 'created_at', 'updated_at', 'created_by']

    def get_assigned_to_names(self, obj):
        users_map = self.context.get('users_map')
        if users_map is not None:
            return _names_from_users_map(users_map, obj.assigned_to_ids or [])
        ids = obj.assigned_to_ids or []
        if not ids:
            return []
        from django.contrib.auth import get_user_model
        User = get_user_model()
        users = User.objects.filter(id__in=ids)
        return [u.full_name for u in users]

    def get_daily_staffing(self, obj):
        from app.services.repair_daily_staffing import serialize_daily_staffing_compact
        rows = None
        if hasattr(obj, '_prefetched_objects_cache') and 'daily_staffing' in obj._prefetched_objects_cache:
            rows = list(obj.daily_staffing.all())
        return serialize_daily_staffing_compact(obj, rows=rows)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        for field in REPAIR_IMAGE_FIELD_NAMES:
            if data.get(field) and not _repair_image_file_exists(instance, field):
                data[field] = None
        return data

    def validate(self, attrs):
        attrs = _normalize_schedule_json_fields(attrs)
        if attrs.get('equipment'):
            # F3: chọn thiết bị trong danh mục → điền Thiết bị / Model / Serial còn trống
            from app.services.critical_equipment import fill_from_catalog
            attrs = fill_from_catalog(attrs, self.instance)
        assigned_ids = attrs.get('assigned_to_ids')
        if assigned_ids is not None:
            from app.services.terminate_assignment_cutover import assert_users_assignable
            existing = []
            if self.instance is not None:
                existing = self.instance.assigned_to_ids or []
            assert_users_assignable(
                assigned_ids,
                field='assigned_to_ids',
                existing_ids=existing,
                only_new=True,
            )
        from app.services import repair_cost_note
        cost_error = repair_cost_note.check(self.instance, attrs)
        if cost_error:
            raise serializers.ValidationError({'cost_diff_reason': [cost_error]})
        return attrs

    def to_internal_value(self, data):
        # Xử lý assigned_to_ids từ FormData (có thể là JSON string, list, hoặc single value)
        if hasattr(data, 'get') and 'assigned_to_ids' in data:
            val = data.get('assigned_to_ids')
            
            # Tạo bản sao có thể chỉnh sửa
            if not hasattr(data, '_mutable') or not data._mutable:
                data = data.copy()
                if hasattr(data, '_mutable'):
                    data._mutable = True
            
            # Xử lý các trường hợp khác nhau
            if val == '' or val is None:
                data['assigned_to_ids'] = []
            elif isinstance(val, list):
                # Đã là list - có thể chứa JSON string hoặc các giá trị trực tiếp
                import json
                result = []
                for item in val:
                    if item is None or (isinstance(item, str) and item.strip() == ''):
                        continue
                    elif isinstance(item, str):
                        # Có thể là JSON string hoặc single integer string
                        try:
                            # Thử parse như JSON trước
                            parsed = json.loads(item)
                            if isinstance(parsed, list):
                                result.extend([int(x) for x in parsed if x is not None and str(x).strip() != ''])
                            elif isinstance(parsed, (int, str)):
                                result.append(int(parsed))
                        except (json.JSONDecodeError, ValueError, TypeError):
                            # Không phải JSON, thử parse như integer
                            try:
                                result.append(int(item))
                            except (ValueError, TypeError):
                                pass
                    else:
                        # Không phải string, thử chuyển thành int
                        try:
                            result.append(int(item))
                        except (ValueError, TypeError):
                            pass
                data['assigned_to_ids'] = result
            elif isinstance(val, str):
                # Là string, có thể là JSON string
                import json
                try:
                    if val.strip() == '':
                        parsed = []
                    else:
                        parsed = json.loads(val)
                    
                    if isinstance(parsed, list):
                        data['assigned_to_ids'] = [int(x) for x in parsed if x is not None and str(x).strip() != '']
                    elif isinstance(parsed, (int, str)):
                        # Nếu là single value, chuyển thành list
                        try:
                            data['assigned_to_ids'] = [int(parsed)]
                        except (ValueError, TypeError):
                            data['assigned_to_ids'] = []
                    else:
                        data['assigned_to_ids'] = []
                except (json.JSONDecodeError, ValueError, TypeError):
                    # Nếu không parse được JSON, thử parse như single integer
                    try:
                        data['assigned_to_ids'] = [int(val)]
                    except (ValueError, TypeError):
                        data['assigned_to_ids'] = []
            else:
                # Các kiểu khác (int, float, etc.), thử chuyển thành list
                try:
                    data['assigned_to_ids'] = [int(val)]
                except (ValueError, TypeError):
                    data['assigned_to_ids'] = []

        # FormData: leader rỗng → null; alias leader_id
        if hasattr(data, 'get'):
            if 'leader' in data or 'leader_id' in data:
                if not hasattr(data, '_mutable') or not data._mutable:
                    data = data.copy()
                    if hasattr(data, '_mutable'):
                        data._mutable = True
                raw_leader = data.get('leader', data.get('leader_id'))
                if raw_leader is None or raw_leader == '' or (
                    isinstance(raw_leader, list) and (not raw_leader or raw_leader[0] in (None, ''))
                ):
                    data['leader'] = None
                elif isinstance(raw_leader, list):
                    data['leader'] = raw_leader[0]
                else:
                    data['leader'] = raw_leader
        
        return super().to_internal_value(data)


class ConstructionWorkFileSerializer(serializers.ModelSerializer):
    uploaded_by_name = serializers.CharField(source='uploaded_by.full_name', read_only=True)

    class Meta:
        model = ConstructionWorkFile
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'uploaded_by']

    def validate_file(self, value):
        return validate_attachment_upload(value)

    def create(self, validated_data):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            validated_data['uploaded_by'] = request.user
        return super().create(validated_data)


class ConstructionProgressMixin:
    """`progress` của Hạng mục nhỏ (services/construction_progress.py): % người phụ trách nhập trên Bảng công việc
    + kế hoạch tới hôm nay. Danh sách đọc một truy vấn cho cả trang (theo `root.instance`)."""

    def get_progress(self, obj):
        from app.services import construction_progress

        cache = getattr(self.root, '_construction_progress', None)
        if cache is None or obj.pk not in cache['ids']:
            objs = self.root.instance
            if objs is None or isinstance(objs, ConstructionWork):
                objs = [obj]
            ids = {o.pk for o in objs if getattr(o, 'pk', None)} | {obj.pk}
            try:
                data = construction_progress.progress_map(ids)
            except Exception:  # bảng chưa migrate
                data = {}
            cache = {'ids': ids, 'map': data}
            self.root._construction_progress = cache
        return construction_progress.summary(obj, cache['map'].get(obj.pk))


class ConstructionWorkListSerializer(ConstructionProgressMixin, CustomerFieldMixin, serializers.ModelSerializer):
    customer_kind = 'construction'
    site_kind = 'construction'
    """Serializer list — gồm description để Dashboard / Lịch công tác hiển thị."""
    leader_name = serializers.SerializerMethodField()
    employee_name = serializers.SerializerMethodField()
    leader_id = serializers.SerializerMethodField()
    employee_id = serializers.SerializerMethodField()
    assignments = serializers.SerializerMethodField()
    daily_staffing = serializers.SerializerMethodField()
    file_count = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()
    progress = serializers.SerializerMethodField()

    class Meta:
        model = ConstructionWork
        fields = [
            'id', 'name', 'building_name', 'system',
            'address', 'contact_person', 'contact_phone',
            'leader', 'employee',
            'employee_ids', 'start_date', 'end_date', 'status', 'description',
            'excluded_dates', 'excluded_date_notes',
            'overtime_dates', 'overtime_date_notes',
            'converted_to_warranty', 'warranty_project_id',
            'file_count',
            'created_at', 'updated_at', 'created_by', 'created_by_name',
            'leader_name', 'employee_name', 'leader_id', 'employee_id', 'assignments',
            'daily_staffing', 'progress',
        ]
        read_only_fields = fields

    def get_file_count(self, obj):
        return int(getattr(obj, 'file_count', 0) or 0)

    def get_created_by_name(self, obj):
        return _construction_creator_name(obj)

    def get_leader_name(self, obj):
        return obj.leader.full_name if obj.leader else None

    def get_employee_name(self, obj):
        return obj.employee.full_name if obj.employee else None

    def get_leader_id(self, obj):
        return obj.leader.id if obj.leader else None

    def get_employee_id(self, obj):
        return obj.employee.id if obj.employee else None

    def get_daily_staffing(self, obj):
        from app.services.construction_work_daily_staffing import serialize_daily_staffing_compact

        rows = None
        if hasattr(obj, '_prefetched_objects_cache') and 'daily_staffing' in obj._prefetched_objects_cache:
            rows = list(obj.daily_staffing.all())
        return serialize_daily_staffing_compact(obj, rows=rows)

    def get_assignments(self, obj):
        users_map = self.context.get('users_map') or {}
        employee_ids = obj.employee_ids
        assignments = []
        if isinstance(employee_ids, list) and employee_ids:
            for eid in employee_ids:
                if not eid:
                    continue
                try:
                    if isinstance(eid, dict):
                        eid = eid.get('id')
                    user = users_map.get(int(eid))
                except (TypeError, ValueError):
                    user = None
                if user:
                    assignments.append({
                        'user_id': user.id,
                        'user_name': user.full_name or user.username or f'User {user.id}',
                    })
        # Bổ sung từ bảng trung gian (có thể có NV ngoài employee_ids)
        try:
            for assignment in obj.assignments.all():
                if not assignment.user_id:
                    continue
                if any(a['user_id'] == assignment.user_id for a in assignments):
                    continue
                user = assignment.user
                assignments.append({
                    'user_id': user.id,
                    'user_name': user.full_name or user.username or f'User {user.id}',
                })
        except Exception:
            pass
        if assignments:
            return assignments
        if obj.employee:
            user = obj.employee
            return [{
                'user_id': user.id,
                'user_name': user.full_name or user.username or f'User {user.id}',
            }]
        return []


# Serializer cho ConstructionWorkAssignment (nếu dùng bảng trung gian)
class ConstructionWorkAssignmentSerializer(serializers.ModelSerializer):
    user_id = serializers.IntegerField(source='user.id', read_only=True)
    user_name = serializers.CharField(source='user.full_name', read_only=True)

    class Meta:
        model = ConstructionWorkAssignment
        fields = ['id', 'user_id', 'user_name', 'assigned_at', 'status']
        read_only_fields = ['id', 'assigned_at']


# Bước chuyển trạng thái Hạng mục nhỏ — FE mirror: CONSTRUCTION_STATUS_TRANSITIONS (constructionWorkDisplayUtils.js)
CONSTRUCTION_INITIAL_STATUSES = ('pending', 'in_progress')
CONSTRUCTION_STATUS_TRANSITIONS = {
    'pending': ('in_progress', 'completed', 'cancelled'),
    'in_progress': ('pending', 'completed', 'cancelled'),
    'completed': ('in_progress',),  # mở lại (chặn thêm nếu đã chuyển bảo hành)
    'cancelled': ('pending',),
}


def _construction_creator_name(obj):
    """Tên người tạo hạng mục nhỏ (None với hạng mục tạo trước khi có trường này)."""
    user = getattr(obj, 'created_by', None)
    if not user:
        return None
    return (user.full_name or '').strip() or user.username


class ConstructionWorkSerializer(ConstructionProgressMixin, CustomerFieldMixin, PlannedDaysMixin, serializers.ModelSerializer):
    customer_kind = 'construction'
    site_kind = 'construction'
    plan_kind = 'construction'
    planned_days = planned_days_field()
    created_by_name = serializers.SerializerMethodField()
    progress = serializers.SerializerMethodField()
    leader_name = serializers.SerializerMethodField()
    employee_name = serializers.SerializerMethodField()
    leader_id = serializers.SerializerMethodField()
    employee_id = serializers.SerializerMethodField()
    # Danh sách nhân viên từ employee_ids (JSONField)
    assignments = serializers.SerializerMethodField()
    daily_staffing = serializers.SerializerMethodField()
    employee_ids = serializers.ListField(
        child=serializers.IntegerField(),
        required=False,
        allow_null=True,
        help_text='Danh sách ID nhân viên (dùng khi tạo/cập nhật)'
    )

    def get_created_by_name(self, obj):
        return _construction_creator_name(obj)

    def get_leader_name(self, obj):
        """Lấy tên người phụ trách, xử lý trường hợp None"""
        return obj.leader.full_name if obj.leader else None

    def get_employee_name(self, obj):
        """Lấy tên nhân viên, xử lý trường hợp None"""
        return obj.employee.full_name if obj.employee else None

    def get_leader_id(self, obj):
        """Lấy ID người phụ trách, xử lý trường hợp None"""
        return obj.leader.id if obj.leader else None

    def get_employee_id(self, obj):
        """Lấy ID nhân viên, xử lý trường hợp None"""
        return obj.employee.id if obj.employee else None

    def get_daily_staffing(self, obj):
        from app.services.construction_work_daily_staffing import serialize_daily_staffing_compact

        rows = None
        if hasattr(obj, '_prefetched_objects_cache') and 'daily_staffing' in obj._prefetched_objects_cache:
            rows = list(obj.daily_staffing.all())
        return serialize_daily_staffing_compact(obj, rows=rows)

    def get_assignments(self, obj):
        """Lấy danh sách nhân viên từ employee_ids (JSONField) hoặc assignments (bảng trung gian)"""
        assignments = []
        
        try:
            # Ưu tiên 1: Lấy từ employee_ids (JSONField) - cách mới
            employee_ids = obj.employee_ids
            if employee_ids:
                # Đảm bảo employee_ids là list và không rỗng
                if isinstance(employee_ids, list) and len(employee_ids) > 0:
                    users_map = self.context.get('users_map')
                    if users_map is not None:
                        for eid in employee_ids:
                            if not eid:
                                continue
                            try:
                                user = users_map.get(int(eid))
                            except (TypeError, ValueError):
                                user = None
                            if user:
                                assignments.append({
                                    'user_id': user.id,
                                    'user_name': user.full_name or user.username or f'User {user.id}',
                                })
                        if assignments:
                            return assignments
                    # Lọc các giá trị hợp lệ (phải là số nguyên)
                    valid_ids = []
                    for eid in employee_ids:
                        if eid:
                            try:
                                valid_ids.append(int(eid))
                            except (ValueError, TypeError):
                                continue
                    
                    if valid_ids:
                        try:
                            from django.contrib.auth import get_user_model
                            User = get_user_model()
                            users = User.objects.filter(id__in=valid_ids)
                            for user in users:
                                assignments.append({
                                    'user_id': user.id,
                                    'user_name': user.full_name or user.username or f'User {user.id}'
                                })
                            if assignments:
                                return assignments
                        except Exception as e:
                            # Log error nhưng tiếp tục với các phương án khác
                            import logging
                            logger = logging.getLogger(__name__)
                            logger.warning(f"Error getting users from employee_ids: {e}")
            
            # Ưu tiên 2: Lấy từ assignments (bảng trung gian) - nếu có
            try:
                if hasattr(obj, 'assignments'):
                    assignment_objs = obj.assignments.all()
                    if assignment_objs.exists():
                        for assignment in assignment_objs:
                            if assignment.user:
                                assignments.append({
                                    'user_id': assignment.user.id,
                                    'user_name': assignment.user.full_name or assignment.user.username or f'User {assignment.user.id}'
                                })
                        if assignments:
                            return assignments
            except Exception as e:
                import logging
                logger = logging.getLogger(__name__)
                logger.warning(f"Error getting assignments: {e}")
            
            # Fallback: dùng employee (backward compatibility)
            if obj.employee:
                try:
                    user = obj.employee
                    assignments.append({
                        'user_id': user.id,
                        'user_name': user.full_name or user.username or f'User {user.id}'
                    })
                except Exception:
                    pass
        except Exception as e:
            # Nếu có lỗi nghiêm trọng, trả về list rỗng thay vì crash
            import logging
            logger = logging.getLogger(__name__)
            logger.error(f"Error in get_assignments: {e}", exc_info=True)
        
        return assignments

    def validate_name(self, value):
        """Mã Công Trình không được trùng (không phân biệt hoa thường, bỏ khoảng trắng đầu/cuối)."""
        name = (value or '').strip()
        if not name:
            raise serializers.ValidationError('Vui lòng nhập mã công trình')
        qs = ConstructionWork.objects.filter(name__iexact=name)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError('Mã công trình đã tồn tại')
        return name

    def validate(self, attrs):
        attrs = _normalize_schedule_json_fields(attrs)
        from django.utils import timezone

        from app.services.terminate_assignment_cutover import assert_users_assignable

        instance = self.instance
        start = attrs.get('start_date', getattr(instance, 'start_date', None))
        end = attrs.get('end_date', getattr(instance, 'end_date', None))
        if start and end and end < start:
            raise serializers.ValidationError({
                'end_date': 'Thời gian kết thúc không được trước thời gian bắt đầu',
            })

        # Đổi trạng thái: chỉ theo bước hợp lệ, ghi mốc còn thiếu để báo cáo / quá hạn tính đúng
        new_status = attrs.get('status')
        old_status = getattr(instance, 'status', None)
        if new_status and new_status != old_status:
            allowed = CONSTRUCTION_STATUS_TRANSITIONS.get(old_status) if instance else CONSTRUCTION_INITIAL_STATUSES
            if new_status not in (allowed or ()):
                labels = dict(ConstructionWork.STATUS_CHOICES)
                raise serializers.ValidationError({
                    'status': (
                        f'Không thể chuyển từ "{labels.get(old_status, old_status)}" sang '
                        f'"{labels.get(new_status, new_status)}".'
                        if instance else 'Hạng mục mới chỉ được ở trạng thái Chờ thực hiện hoặc Đang làm.'
                    ),
                })
            now = timezone.now()
            if new_status in ('in_progress', 'completed') and not start:
                attrs['start_date'] = now
                start = now
            # Hoàn thành: «Hoàn thành lúc» do signal work_completion đặt (giờ sớm hơn giữa bây giờ và giờ kết thúc
            # kế hoạch; giờ nhập kèm thì giữ) — không ghi đè bằng giờ bấm.
            if (
                old_status == 'completed'
                and getattr(instance, 'converted_to_warranty', False)
                and new_status != 'completed'
            ):
                raise serializers.ValidationError({
                    'status': 'Hạng mục đã chuyển bảo hành — không thể mở lại.',
                })

        employee_ids = attrs.get('employee_ids')
        if employee_ids is not None:
            existing = []
            if self.instance is not None:
                existing = self.instance.employee_ids or []
            assert_users_assignable(
                employee_ids,
                field='employee_ids',
                existing_ids=existing,
                only_new=True,
            )

        for field_name in ('leader', 'employee'):
            val = attrs.get(field_name)
            if val is None:
                continue
            uid = val.id if hasattr(val, 'id') else val
            existing_id = getattr(self.instance, f'{field_name}_id', None) if self.instance else None
            if uid and uid != existing_id:
                assert_users_assignable([uid], field=field_name)
        return attrs

    class Meta:
        model = ConstructionWork
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at', 'created_by']


class WarrantyProjectSerializer(CustomerFieldMixin, serializers.ModelSerializer):
    customer_kind = 'warranty'
    """
    Serializer cho Công trình bảo hành.
    Trạng thái bảo hành sẽ được tính trên frontend dựa vào start_date / end_date.
    """
    leader_name = serializers.CharField(source='leader.full_name', read_only=True, allow_null=True)
    executor_names = serializers.SerializerMethodField()

    class Meta:
        model = WarrantyProject
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at']

    def get_executor_names(self, obj):
        ids = obj.executor_ids or []
        users_map = self.context.get('users_map')
        if users_map is not None:
            return _names_from_users_map(users_map, ids)
        if not ids:
            return []
        users = {u.id: u for u in User.objects.filter(id__in=ids)}
        return _names_from_users_map(users, ids)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        source_id = instance.source_construction_work_id
        if not source_id or (data.get('leader') and data.get('executor_ids')):
            return data

        people = (self.context.get('construction_people') or {}).get(source_id)
        if people is None and not self.context.get('construction_people_ready'):
            from app.services.warranty_from_construction import construction_people_by_work_id
            people = construction_people_by_work_id([source_id]).get(source_id)
        if not people:
            return data

        if not data.get('leader') and people.get('leader_id'):
            data['leader'] = people['leader_id']
            data['leader_name'] = people.get('leader_name')
        if not data.get('executor_ids') and people.get('executor_ids'):
            data['executor_ids'] = people['executor_ids']
            data['executor_names'] = people.get('executor_names') or []
        return data

    def validate_executor_ids(self, value):
        raw_ids = _coerce_json_list(value)
        normalized = []
        seen = set()
        for raw in raw_ids:
            try:
                uid = int(raw)
            except (TypeError, ValueError):
                raise serializers.ValidationError('ID người thực hiện không hợp lệ.')
            if uid <= 0 or uid in seen:
                continue
            seen.add(uid)
            normalized.append(uid)
        return normalized

    def validate(self, attrs):
        from app.services.terminate_assignment_cutover import assert_users_assignable

        if 'executor_ids' in attrs:
            existing = []
            if self.instance is not None:
                existing = self.instance.executor_ids or []
            assert_users_assignable(
                attrs.get('executor_ids') or [],
                field='executor_ids',
                existing_ids=existing,
                only_new=True,
            )
        if 'leader' in attrs and attrs.get('leader') is not None:
            existing_leader = []
            if self.instance is not None and self.instance.leader_id:
                existing_leader = [self.instance.leader_id]
            assert_users_assignable(
                [attrs['leader'].pk],
                field='leader',
                existing_ids=existing_leader,
                only_new=True,
            )
        return attrs


class BackupScheduleSerializer(serializers.ModelSerializer):
    created_by_name = serializers.SerializerMethodField()
    frequency_display = serializers.CharField(source='get_frequency_display', read_only=True)
    storage_path = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    days_of_week = serializers.ListField(
        child=serializers.IntegerField(min_value=0, max_value=6),
        required=False,
        allow_empty=True,
    )
    
    def get_created_by_name(self, obj):
        return obj.created_by.full_name if obj.created_by else None
    
    class Meta:
        model = BackupSchedule
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at', 'last_run', 'next_run', 'created_by']

    def validate_storage_path(self, value):
        # Chỉ admin; không trong thư mục ứng dụng / media công khai (services/backup_paths.py)
        from app.services.backup_paths import StoragePathError, clean_storage_path

        request = self.context.get('request')
        try:
            return clean_storage_path(value, getattr(request, 'user', None)) or None
        except StoragePathError as exc:
            raise serializers.ValidationError(str(exc))
    
    def to_representation(self, instance):
        """Override để xử lý trường hợp field storage_path chưa tồn tại trong database"""
        try:
            data = super().to_representation(instance)
            # Đảm bảo storage_path luôn có trong data
            if 'storage_path' not in data:
                # Thử lấy từ instance bằng getattr để tránh lỗi nếu field chưa tồn tại
                data['storage_path'] = getattr(instance, 'storage_path', None)
            return data
        except Exception as e:
            # Nếu có lỗi khi serialize (có thể do field chưa tồn tại), thử serialize không có storage_path
            import logging
            logger = logging.getLogger(__name__)
            logger.warning(f"Error serializing BackupSchedule {instance.id}: {str(e)}", exc_info=True)
            # Fallback: serialize các field cơ bản
            try:
                data = {
                    'id': instance.id,
                    'name': instance.name,
                    'frequency': instance.frequency,
                    'frequency_display': instance.get_frequency_display(),
                    'time': instance.time.strftime('%H:%M:%S') if instance.time else None,
                    'day_of_week': instance.day_of_week,
                    'days_of_week': getattr(instance, 'days_of_week', []) or [],
                    'day_of_month': instance.day_of_month,
                    'is_active': instance.is_active,
                    'max_backups': instance.max_backups,
                    'storage_path': getattr(instance, 'storage_path', None),  # Sử dụng getattr để tránh lỗi
                    'description': getattr(instance, 'description', None),
                    'last_run': instance.last_run.isoformat() if instance.last_run else None,
                    'next_run': instance.next_run.isoformat() if instance.next_run else None,
                    'created_by': instance.created_by_id,
                    'created_by_name': instance.created_by.full_name if instance.created_by else None,
                    'created_at': instance.created_at.isoformat() if instance.created_at else None,
                    'updated_at': instance.updated_at.isoformat() if instance.updated_at else None,
                }
                return data
            except Exception as e2:
                logger.error(f"Critical error in BackupScheduleSerializer fallback: {str(e2)}", exc_info=True)
                # Trả về data tối thiểu để tránh crash hoàn toàn
                return {
                    'id': getattr(instance, 'id', None),
                    'name': getattr(instance, 'name', ''),
                    'error': 'Serialization error'
                }


class AutoBackupSettingsSerializer(serializers.ModelSerializer):
    max_backups = serializers.IntegerField(read_only=True, default=5)
    weekday_labels = serializers.SerializerMethodField()

    class Meta:
        model = BackupSchedule
        fields = [
            'id',
            'is_active',
            'days_of_week',
            'time',
            'max_backups',
            'last_run',
            'next_run',
            'weekday_labels',
        ]
        read_only_fields = ['id', 'max_backups', 'last_run', 'next_run', 'weekday_labels']

    def get_weekday_labels(self, obj):
        from .backup_schedule_utils import WEEKDAY_LABELS
        return WEEKDAY_LABELS

    def validate_days_of_week(self, value):
        if value is None:
            return []
        normalized = sorted({int(d) for d in value if 0 <= int(d) <= 6})
        return normalized

    def validate(self, attrs):
        is_active = attrs.get('is_active', getattr(self.instance, 'is_active', False))
        days = attrs.get('days_of_week', getattr(self.instance, 'days_of_week', None) or [])
        if is_active and not days:
            raise serializers.ValidationError({
                'days_of_week': 'Vui lòng chọn ít nhất một ngày trong tuần.',
            })
        return attrs

    def update(self, instance, validated_data):
        validated_data['max_backups'] = 5
        validated_data['frequency'] = 'weekly'
        validated_data['name'] = 'Backup tự động'
        return super().update(instance, validated_data)


class BackupSerializer(serializers.ModelSerializer):
    # Chỉ đọc: bản ghi backup do máy chủ ghi. file_path ghi được = đọc / xóa file bất kỳ (2026-11-28).
    class Meta:
        model = Backup
        fields = '__all__'
        read_only_fields = [field.name for field in Backup._meta.concrete_fields]


class LoginHistorySerializer(serializers.ModelSerializer):
    user_name = serializers.CharField(source='user.full_name', read_only=True)
    session_duration_display = serializers.SerializerMethodField()

    def get_session_duration_display(self, obj):
        if not obj.session_duration:
            return None
        total_seconds = int(obj.session_duration.total_seconds())
        if total_seconds <= 0:
            return None
        hours = total_seconds // 3600
        minutes = (total_seconds % 3600) // 60
        seconds = total_seconds % 60
        parts = []
        if hours > 0:
            parts.append(f"{hours} giờ")
        if minutes > 0:
            parts.append(f"{minutes} phút")
        parts.append(f"{seconds} giây")
        return " ".join(parts)

    class Meta:
        model = LoginHistory
        fields = '__all__'
        read_only_fields = ['id', 'created_at']


class BellEventSerializer(serializers.ModelSerializer):
    actor_id = serializers.IntegerField(read_only=True, allow_null=True)

    class Meta:
        model = BellEvent
        fields = [
            'id', 'event_type', 'actor_id', 'actor_name', 'entity_type', 'entity_id',
            'entity_label', 'metadata', 'created_at',
        ]
        read_only_fields = fields


class SystemLogSerializer(serializers.ModelSerializer):
    user_name = serializers.CharField(source='user.full_name', read_only=True)
    action_display = serializers.CharField(source='get_action_display', read_only=True)
    task_type_display = serializers.CharField(source='get_task_type_display', read_only=True)

    class Meta:
        model = SystemLog
        fields = '__all__'
        read_only_fields = ['id', 'created_at']


class WorkScheduleSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = WorkScheduleSettings
        fields = [
            'business_hour_start',
            'business_hour_end',
            'after_hours_grace_minutes',
            'saturday_off',
            'sunday_off',
            'default_lunch_break_minutes',
            'auto_break_min_ot_minutes',
            'updated_at',
        ]
        read_only_fields = ['updated_at']

    def validate(self, attrs):
        start = attrs.get('business_hour_start')
        end = attrs.get('business_hour_end')
        grace = attrs.get('after_hours_grace_minutes')
        lunch = attrs.get('default_lunch_break_minutes')
        min_ot = attrs.get('auto_break_min_ot_minutes')
        if self.instance:
            start = start if start is not None else self.instance.business_hour_start
            end = end if end is not None else self.instance.business_hour_end
            grace = grace if grace is not None else self.instance.after_hours_grace_minutes
            lunch = lunch if lunch is not None else self.instance.default_lunch_break_minutes
            min_ot = min_ot if min_ot is not None else self.instance.auto_break_min_ot_minutes
        if start and end and start >= end:
            raise serializers.ValidationError(
                {'business_hour_end': 'Giờ kết thúc phải sau giờ bắt đầu hành chính.'}
            )
        if grace not in (30, 45, 60):
            raise serializers.ValidationError(
                {'after_hours_grace_minutes': 'Ngưỡng ngoài giờ chỉ hỗ trợ 30, 45 hoặc 60 phút.'}
            )
        if lunch is not None and (lunch < 0 or lunch > 240):
            raise serializers.ValidationError(
                {'default_lunch_break_minutes': 'Thời gian nghỉ mặc định phải từ 0–240 phút.'}
            )
        if min_ot is not None and (min_ot < 0 or min_ot > 24 * 60):
            raise serializers.ValidationError(
                {'auto_break_min_ot_minutes': 'Ngưỡng OT auto-trừ nghỉ không hợp lệ.'}
            )
        return attrs


# =====================================================
# HR SERIALIZERS – Quản lý Nhân sự
# =====================================================

class TimesheetSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source='employee.full_name', read_only=True)
    employee_code = serializers.CharField(source='employee.employee_code', read_only=True)
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True, default=None)
    status_display = serializers.CharField(source='get_status_display', read_only=True)

    class Meta:
        model = Timesheet
        fields = [
            'id', 'employee', 'employee_name', 'employee_code',
            'year', 'month', 'day',
            'status', 'status_display', 'source', 'note',
            'created_by', 'created_by_name',
            'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'source', 'created_at', 'updated_at']

    def validate(self, attrs):
        import calendar

        year = attrs.get('year', getattr(self.instance, 'year', None))
        month = attrs.get('month', getattr(self.instance, 'month', None))
        day = attrs.get('day', getattr(self.instance, 'day', None))
        employee = attrs.get('employee', getattr(self.instance, 'employee', None))
        if year and month and day:
            max_day = calendar.monthrange(year, month)[1]
            if not (1 <= day <= max_day):
                raise serializers.ValidationError({'day': f'Ngày {day} không hợp lệ cho tháng {month}/{year}.'})
            if PublicHoliday.objects.filter(date=date(year, month, day)).exists():
                raise serializers.ValidationError({
                    'day': f'Ngày {day:02d}/{month:02d}/{year} là ngày nghỉ lễ — không thể chấm công.',
                })
            # Không cho chấm công từ ngày nghỉ việc trở đi
            if employee is not None:
                emp = employee if hasattr(employee, 'is_terminated') else User.objects.filter(pk=employee).first()
                if emp and emp.is_terminated and emp.termination_date:
                    cell = date(year, month, day)
                    if cell >= emp.termination_date:
                        raise serializers.ValidationError({
                            'day': (
                                f'Nhân viên đã nghỉ việc từ {emp.termination_date.strftime("%d/%m/%Y")} '
                                '— không thể chấm công từ ngày nghỉ trở đi.'
                            ),
                        })
        status = attrs.get('status')
        if status in Timesheet.COMP_WEIGHT and year and month and employee is not None:
            from app.services.ot_convert import hours_text
            from app.services.overtime_board import comp_available, comp_holidays, comp_needs, comp_source_day

            emp_id = getattr(employee, 'id', employee)
            day = attrs.get('day', getattr(self.instance, 'day', None))
            need = comp_needs(year, month).get(day, {}).get(status)
            if not need:
                raise serializers.ValidationError({
                    'status': 'Ngày này không có giờ hành chính cho ca đã chọn — không ghi nghỉ bù được.',
                })
            # Nghỉ bù ngày X chỉ lấy OT ngày liền trước (2026-11-11) — không dồn quỹ cả tháng
            have = comp_available(year, month).get(emp_id, {}).get(day, 0)
            if need > have:
                cell_day = date(year, month, day)
                source = comp_source_day(cell_day, comp_holidays(cell_day, cell_day))
                source_text = f'{source:%d/%m}' if source else 'ngày liền trước'
                raise serializers.ValidationError({
                    'status': (f'Không đủ giờ OT để nghỉ bù ngày {cell_day:%d/%m}: ô này cần {hours_text(need)}h OT ngày '
                               f'thường (giờ của ca ÷ hệ số), OT đã duyệt ngày {source_text} có {hours_text(have)}h. '
                               'Nghỉ bù chỉ lấy OT của ngày hôm trước (OT Thứ Bảy / trước ngày lễ không đổi được) — ghi nghỉ phép (X / S / C) thay vì nghỉ bù.'),
                })
        return attrs


class TimesheetMatrixSerializer(serializers.ModelSerializer):
    """
    Serializer gọn cho GET matrix tháng.
    FE đã có tên/mã NV từ /users/ — chỉ cần id + employee + day + status (+ source).
    """

    class Meta:
        model = Timesheet
        fields = ['id', 'employee', 'day', 'status', 'source']
        read_only_fields = fields


class PublicHolidaySerializer(serializers.ModelSerializer):
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True, default=None)
    year = serializers.SerializerMethodField()
    month = serializers.SerializerMethodField()
    day = serializers.SerializerMethodField()
    weekday = serializers.SerializerMethodField()

    class Meta:
        model = PublicHoliday
        fields = [
            'id', 'date', 'year', 'month', 'day', 'weekday',
            'name', 'note',
            'created_by', 'created_by_name',
            'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'created_by', 'created_at', 'updated_at']

    def get_year(self, obj):
        return obj.date.year

    def get_month(self, obj):
        return obj.date.month

    def get_day(self, obj):
        return obj.date.day

    def get_weekday(self, obj):
        # ISO: Monday=0 … Sunday=6 → convert to JS dayjs style Sunday=0
        return (obj.date.weekday() + 1) % 7

    def validate_date(self, value):
        if value.weekday() == 6:
            raise serializers.ValidationError('Chủ Nhật đã là ngày nghỉ — không cần tạo thêm ngày lễ.')
        qs = PublicHoliday.objects.filter(date=value)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError('Ngày này đã được khai báo là ngày nghỉ lễ.')
        return value


class LeaveRequestSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source='employee.full_name', read_only=True)
    approved_by_name = serializers.CharField(source='approved_by.full_name', read_only=True, default=None)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    leave_type_display = serializers.CharField(source='get_leave_type_display', read_only=True)
    duration_days = serializers.SerializerMethodField()

    class Meta:
        model = LeaveRequest
        fields = [
            'id', 'employee', 'employee_name',
            'start_date', 'end_date', 'duration_days',
            'leave_type', 'leave_type_display',
            'reason', 'status', 'status_display', 'source',
            'approved_by', 'approved_by_name', 'approved_at',
            'rejected_reason',
            'created_at', 'updated_at',
        ]
        read_only_fields = [
            'id', 'source', 'status', 'approved_by', 'approved_at', 'rejected_reason',
            'created_at', 'updated_at',
        ]

    def get_duration_days(self, obj):
        from app.services.leave_utils import count_working_leave_days
        if obj.leave_type in ('MORNING', 'AFTERNOON'):
            return 0.5
        if obj.start_date and obj.end_date:
            return count_working_leave_days(obj.start_date, obj.end_date)
        return 1

    def validate(self, attrs):
        start = attrs.get('start_date', getattr(self.instance, 'start_date', None))
        end = attrs.get('end_date', getattr(self.instance, 'end_date', None))
        if start and end and end < start:
            raise serializers.ValidationError({'end_date': 'Ngày kết thúc phải >= ngày bắt đầu.'})
        leave_type = attrs.get('leave_type', getattr(self.instance, 'leave_type', None))
        if leave_type in ('MORNING', 'AFTERNOON', 'FULL_DAY') and start and end and start != end:
            raise serializers.ValidationError({'end_date': 'Loại phép này chỉ áp dụng cho 1 ngày.'})
        employee = attrs.get('employee', getattr(self.instance, 'employee', None))
        if employee is not None and start and end:
            if employee.is_terminated and employee.termination_date and end >= employee.termination_date:
                raise serializers.ValidationError({
                    'end_date': (
                        f'Nhân viên đã nghỉ việc từ {employee.termination_date.strftime("%d/%m/%Y")} '
                        '— không tạo đơn nghỉ từ ngày đó trở đi.'
                    ),
                })
            from app.services.leave_utils import count_working_leave_days
            if count_working_leave_days(start, end) == 0:
                raise serializers.ValidationError({'start_date': 'Khoảng nghỉ chỉ có Chủ nhật — không cần tạo đơn.'})
            # Không chồng lên đơn khác của cùng nhân viên (chờ duyệt / đã duyệt)
            # Đơn tự sinh từ bảng công (TIMESHEET_SYNC) không chặn: lập đơn chính thức cho ngày đã đánh X là hợp lệ
            overlap = LeaveRequest.objects.filter(
                employee=employee,
                status__in=[LeaveRequest.Status.PENDING, LeaveRequest.Status.APPROVED],
                source=LeaveRequest.Source.MANUAL,
                start_date__lte=end,
                end_date__gte=start,
            )
            if self.instance is not None:
                overlap = overlap.exclude(pk=self.instance.pk)
            # Nghỉ sáng + nghỉ chiều cùng ngày = một ô bảng công → tạo đơn cả ngày thay vì 2 đơn
            clash = overlap.order_by('start_date').first()
            if clash is not None:
                raise serializers.ValidationError({
                    'start_date': (
                        f'Trùng đơn nghỉ {clash.start_date.strftime("%d/%m/%Y")}'
                        f'–{clash.end_date.strftime("%d/%m/%Y")} ({clash.get_status_display().lower()}).'
                    ),
                })
        return attrs


class EmployeeKPISerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source='employee.full_name', read_only=True)
    total_tasks = serializers.SerializerMethodField()

    class Meta:
        model = EmployeeKPI
        fields = [
            'id', 'employee', 'employee_name',
            'year', 'month',
            'maintenance_count', 'construction_count', 'repair_count', 'project_task_count', 'total_tasks',
            'total_ot_hours', 'sunday_work_count',
            'workday_count', 'leave_days',
            'performance_score', 'score_breakdown',
            'last_calculated_at',
        ]
        read_only_fields = ['id', 'last_calculated_at']

    def get_total_tasks(self, obj):
        return obj.maintenance_count + obj.construction_count + obj.repair_count + obj.project_task_count


class LeaveBalanceSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source='employee.full_name', read_only=True)
    remaining_days = serializers.SerializerMethodField()
    leave_category_display = serializers.CharField(source='get_leave_category_display', read_only=True)

    class Meta:
        model = LeaveBalance
        fields = [
            'id', 'employee', 'employee_name',
            'year', 'leave_category', 'leave_category_display',
            'total_days', 'used_days', 'adjusted_days', 'remaining_days',
            'note', 'updated_at',
        ]
        read_only_fields = ['id', 'used_days', 'updated_at']

    def get_remaining_days(self, obj):
        return float(obj.total_days + obj.adjusted_days - obj.used_days)


class OvertimeRecordSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source='employee.full_name', read_only=True)
    source_type_display = serializers.CharField(source='get_source_type_display', read_only=True)
    work_type_display = serializers.SerializerMethodField()

    WORK_TYPE_LABELS = {
        'maintenance': 'Bảo trì',
        'incident': 'Sự cố',
        'construction': 'Thi công',
        'repair': 'Sửa chữa',
        'project': 'Dự án',
    }

    class Meta:
        model = OvertimeRecord
        fields = [
            'id', 'employee', 'employee_name',
            'source_type', 'source_type_display', 'source_id', 'source_code',
            'building_name', 'work_type', 'work_type_display',
            'work_date', 'ot_start_time', 'ot_end_time',
            'gross_hours', 'break_minutes', 'ot_hours',
            'is_sunday', 'is_after_hours', 'note', 'manual_override',
            'created_at', 'updated_at',
        ]
        read_only_fields = [
            'id', 'employee', 'employee_name',
            'source_type', 'source_type_display', 'source_id', 'source_code',
            'building_name', 'work_type', 'work_type_display',
            'work_date', 'gross_hours', 'ot_hours',
            'is_sunday', 'is_after_hours',
            'created_at', 'updated_at',
        ]

    def get_work_type_display(self, obj):
        code = (obj.work_type or '').strip().lower()
        if code in self.WORK_TYPE_LABELS:
            return self.WORK_TYPE_LABELS[code]
        # Fallback theo source_type cũ
        return obj.get_source_type_display() if obj.source_type else ''

    def validate(self, attrs):
        instance = self.instance
        if instance is None:
            return attrs

        t_from = attrs.get('ot_start_time', instance.ot_start_time)
        t_to = attrs.get('ot_end_time', instance.ot_end_time)
        break_minutes = attrs.get('break_minutes', instance.break_minutes)

        unlocking_only = (
            'manual_override' in attrs
            and attrs.get('manual_override') is False
            and not any(k in attrs for k in ('ot_start_time', 'ot_end_time', 'break_minutes', 'note'))
        )
        if unlocking_only:
            return attrs

        if not t_from or not t_to:
            raise serializers.ValidationError({
                'ot_start_time': 'Cần chọn đủ khoản thời gian ngoài giờ (bắt đầu và kết thúc).',
            })

        try:
            break_m = max(0, int(break_minutes or 0))
        except (TypeError, ValueError):
            raise serializers.ValidationError({'break_minutes': 'Số phút nghỉ không hợp lệ.'})

        from decimal import Decimal
        from app.services.hr_services import OTSyncService

        gross = OTSyncService._hours_between(t_from, t_to)
        if gross <= 0:
            raise serializers.ValidationError({
                'ot_end_time': 'Khoản thời gian ngoài giờ không hợp lệ.',
            })
        gross_m = OTSyncService._gross_minutes(t_from, t_to)
        if break_m > gross_m:
            raise serializers.ValidationError({
                'break_minutes': 'Thời gian nghỉ không được lớn hơn khoản ngoài giờ.',
            })

        # Cùng bộ tính với phiếu OT (Cài đặt OT của ngày đó): ngày thường chỉ phần ngoài giờ hành chính (từ 17:00),
        # bỏ nghỉ trưa; ngày nghỉ / lễ tính hết; qua đêm cắt theo ngày. Phút nghỉ nhập tay trừ thêm.
        from app.services import overtime_board
        counted = overtime_board.counted_minutes(instance.work_date, t_from, t_to)
        ot = Decimal(str(round(max(counted - break_m, 0) / 60, 2)))
        attrs['_computed_gross_hours'] = gross
        attrs['_computed_ot_hours'] = ot
        attrs['break_minutes'] = break_m
        return attrs

    def update(self, instance, validated_data):
        computed_gross = validated_data.pop('_computed_gross_hours', None)
        computed_ot = validated_data.pop('_computed_ot_hours', None)
        edited_fields = any(
            f in validated_data for f in ('ot_start_time', 'ot_end_time', 'break_minutes', 'note')
        )

        for field in ('ot_start_time', 'ot_end_time', 'break_minutes', 'note'):
            if field in validated_data:
                setattr(instance, field, validated_data[field])

        if computed_gross is not None:
            instance.gross_hours = computed_gross
            instance.ot_hours = computed_ot

        if edited_fields:
            # Chỉnh giờ/nghỉ/ghi chú → khóa chống sync ghi đè
            instance.manual_override = True
        elif 'manual_override' in validated_data:
            instance.manual_override = bool(validated_data['manual_override'])

        instance.save()
        return instance


# =====================================================
# WAREHOUSE / MATERIALS — Quản lý công cụ - dụng cụ
# =====================================================
class EquipmentAssetCategorySerializer(serializers.ModelSerializer):
    asset_count = serializers.IntegerField(read_only=True, required=False)
    in_stock_count = serializers.IntegerField(read_only=True, required=False)
    exported_count = serializers.IntegerField(read_only=True, required=False)

    class Meta:
        model = EquipmentAssetCategory
        fields = [
            'id', 'name', 'code', 'description', 'sort_order', 'status', 'stays_on_site',
            'asset_count', 'in_stock_count', 'exported_count', 'created_at', 'updated_at',
        ]
        read_only_fields = [
            'id', 'created_at', 'updated_at',
            'asset_count', 'in_stock_count', 'exported_count',
        ]


class EquipmentAssetListSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source='category.name', read_only=True, default=None)
    system_type_name = serializers.CharField(source='system_type.name', read_only=True, default=None)
    current_project_name = serializers.CharField(source='current_project.name', read_only=True, default=None)
    current_building_name = serializers.CharField(source='current_building.name', read_only=True, default=None)
    current_holder_name = serializers.CharField(source='current_holder.full_name', read_only=True, default=None)
    lifecycle_status_display = serializers.CharField(source='get_lifecycle_status_display', read_only=True)
    checkout_at = serializers.DateTimeField(
        source='current_movement.checkout_at', read_only=True, default=None, allow_null=True,
    )
    location_locked = serializers.SerializerMethodField()

    class Meta:
        model = EquipmentAsset
        fields = [
            'id', 'category', 'category_name', 'asset_code', 'name', 'model', 'serial_number',
            'notes',
            'system_type', 'system_type_name',
            'lifecycle_status', 'lifecycle_status_display',
            'condition_on_hand', 'status',
            'current_project', 'current_project_name',
            'current_building', 'current_building_name',
            'current_holder', 'current_holder_name',
            'current_movement', 'checkout_at', 'location_locked', 'created_at', 'updated_at',
        ]
        read_only_fields = fields

    def get_location_locked(self, obj):
        movement = getattr(obj, 'current_movement', None)
        if not movement or movement.status != 'open':
            return False
        return bool(movement.location_locked)


class EquipmentAssetSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source='category.name', read_only=True, default=None)
    system_type_name = serializers.CharField(source='system_type.name', read_only=True, default=None)
    current_project_name = serializers.CharField(source='current_project.name', read_only=True, default=None)
    current_building_name = serializers.CharField(source='current_building.name', read_only=True, default=None)
    current_holder_name = serializers.CharField(source='current_holder.full_name', read_only=True, default=None)
    lifecycle_status_display = serializers.CharField(source='get_lifecycle_status_display', read_only=True)
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True, default=None)

    class Meta:
        model = EquipmentAsset
        fields = '__all__'
        # Trạng thái kho / thanh lý chỉ đổi qua xuất–trả–xử lý, không sửa tay qua form
        read_only_fields = [
            'id', 'lifecycle_status', 'status', 'current_project', 'current_building',
            'current_holder', 'current_movement', 'created_by', 'created_at', 'updated_at',
        ]
        extra_kwargs = {
            # FE cho phép để trống → backend tự sinh TB-YYYY-xxxx
            'asset_code': {'required': False, 'allow_blank': True},
        }

    def validate_asset_code(self, value):
        code = (value or '').strip()
        if not code:
            return ''
        qs = EquipmentAsset.objects.filter(asset_code=code)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError('Mã kho đã tồn tại.')
        return code


class EquipmentMovementListSerializer(serializers.ModelSerializer):
    asset_code = serializers.CharField(source='asset.asset_code', read_only=True)
    asset_name = serializers.CharField(source='asset.name', read_only=True)
    asset_notes = serializers.CharField(source='asset.notes', read_only=True, default='')
    category_id = serializers.IntegerField(source='asset.category_id', read_only=True, default=None)
    category_name = serializers.CharField(source='asset.category.name', read_only=True, default=None)
    borrower_name = serializers.CharField(source='borrower.full_name', read_only=True, default=None)
    project_name = serializers.CharField(source='project.name', read_only=True, default=None)
    building_name = serializers.SerializerMethodField()
    is_overdue = serializers.SerializerMethodField()
    attention = serializers.SerializerMethodField()
    borrower_team = serializers.SerializerMethodField()

    class Meta:
        model = EquipmentMovement
        fields = [
            'id', 'code', 'slip_code', 'return_slip_code', 'movement_type', 'status', 'attention',
            'asset', 'asset_code', 'asset_name', 'asset_notes', 'category_id', 'category_name',
            'destination_type', 'project', 'project_name', 'building', 'building_name',
            'borrower', 'borrower_name', 'borrower_team',
            'checkout_at', 'expected_return_at', 'actual_return_at',
            'condition_out', 'condition_in', 'damage_flag', 'replace_flag',
            'handover_notes_out', 'handover_notes_in',
            'purpose_label', 'region_snapshot', 'maintenance_dot',
            'location_locked', 'linked_repair', 'is_overdue', 'created_at',
        ]
        read_only_fields = fields

    def get_borrower_team(self, obj):
        """tech | external — cùng luật Lịch công tác (phòng ban «Đội ngoài»); tài khoản theo hồ sơ đã liên kết."""
        from app.services.work_schedule_board import team_of
        person = obj.borrower
        if person is None:
            return None
        profile = getattr(person, 'staff_profile', None)
        return team_of(profile or person)

    def get_building_name(self, obj):
        from app.services.warehouse_service import resolve_movement_building_name
        return resolve_movement_building_name(obj)

    def get_is_overdue(self, obj):
        return obj.is_overdue

    def get_attention(self, obj):
        """Phiếu đang mở cần thủ kho chú ý: overdue / work_done / holder_inactive."""
        from app.services.warehouse_attention import attention_codes, incident_statuses
        if obj.status != EquipmentMovement.STATUS_OPEN:
            return []
        incidents = incident_statuses([obj])
        return attention_codes(obj, incident_status=incidents.get(obj.work_context_id))


class EquipmentMovementSerializer(serializers.ModelSerializer):
    asset_code = serializers.CharField(source='asset.asset_code', read_only=True)
    asset_name = serializers.CharField(source='asset.name', read_only=True)
    category_id = serializers.IntegerField(source='asset.category_id', read_only=True, default=None)
    category_name = serializers.CharField(source='asset.category.name', read_only=True, default=None)
    borrower_name = serializers.CharField(source='borrower.full_name', read_only=True, default=None)
    issued_by_name = serializers.CharField(source='issued_by.full_name', read_only=True, default=None)
    received_by_name = serializers.CharField(source='received_by.full_name', read_only=True, default=None)
    project_name = serializers.CharField(source='project.name', read_only=True, default=None)
    building_name = serializers.SerializerMethodField()
    is_overdue = serializers.SerializerMethodField()

    class Meta:
        model = EquipmentMovement
        fields = '__all__'
        read_only_fields = [
            'id', 'code', 'slip_code', 'return_slip_code', 'status', 'linked_repair',
            'issued_by', 'received_by', 'created_at', 'updated_at',
        ]

    def get_building_name(self, obj):
        from app.services.warehouse_service import resolve_movement_building_name
        return resolve_movement_building_name(obj)

    def get_is_overdue(self, obj):
        return obj.is_overdue


ALLOWED_RESOURCE_EXTENSIONS = {
    '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.jpg', '.jpeg', '.png',
}
MAX_RESOURCE_FILE_BYTES = 25 * 1024 * 1024


def _resource_file_signature_ok(uploaded, ext):
    """Đối chiếu vài byte đầu với đuôi file để chặn file đổi tên."""
    head = uploaded.read(8)
    try:
        uploaded.seek(0)
    except Exception:
        return False
    if ext == '.pdf':
        return head.startswith(b'%PDF')
    if ext == '.png':
        return head.startswith(b'\x89PNG')
    if ext in ('.jpg', '.jpeg'):
        return head.startswith(b'\xff\xd8\xff')
    if ext in ('.docx', '.xlsx'):
        return head.startswith(b'PK')
    if ext in ('.doc', '.xls'):
        return head.startswith(b'\xd0\xcf\x11\xe0')
    return False


class ResourceBrandSerializer(serializers.ModelSerializer):
    letter = serializers.SerializerMethodField()
    system_type_name = serializers.CharField(source='system_type.name', read_only=True)
    name = serializers.CharField(max_length=120)

    class Meta:
        model = ResourceBrand
        fields = ['id', 'system_type', 'system_type_name', 'name', 'letter']

    def get_letter(self, obj):
        name = (obj.name or '').strip()
        return name[:1].upper() if name else '#'

    def validate(self, attrs):
        from .text_fold import fold_text

        name = ' '.join(str(attrs.get('name') or '').split())
        if not name:
            raise serializers.ValidationError({'name': 'Vui lòng nhập tên hãng.'})
        system = attrs.get('system_type')
        if system is None:
            raise serializers.ValidationError({'system_type': 'Vui lòng chọn hệ thống.'})
        key = fold_text(name)
        names = ResourceBrand.objects.filter(system_type=system).values_list('name', flat=True)
        if any(fold_text(existing) == key for existing in names):
            raise serializers.ValidationError({'name': 'Hãng này đã có trong hệ thống.'})
        attrs['name'] = name
        return attrs

    def create(self, validated_data):
        try:
            return super().create(validated_data)
        except IntegrityError:
            raise serializers.ValidationError({'name': 'Hãng này đã có trong hệ thống.'})


class ResourceFileSerializer(serializers.ModelSerializer):
    uploaded_by_name = serializers.CharField(source='uploaded_by.full_name', read_only=True)
    building_name = serializers.SerializerMethodField()
    system_type_name = serializers.CharField(source='system_type.name', read_only=True)
    brand_name = serializers.SerializerMethodField()
    name = serializers.CharField(required=False, allow_blank=True, max_length=255)
    site_name = serializers.CharField(required=False, allow_blank=True, max_length=255)
    doc_index = serializers.SerializerMethodField()

    class Meta:
        model = ResourceFile
        fields = [
            'id', 'category', 'building', 'building_name', 'site_name', 'system_type', 'system_type_name',
            'brand', 'brand_name',
            'name', 'file', 'file_size', 'notes', 'uploaded_by', 'uploaded_by_name',
            'created_at', 'updated_at', 'doc_index',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at', 'uploaded_by', 'file_size']

    def get_doc_index(self, obj):
        from .services.resource_index import serialize_index, tables_ready

        ready = self.context.get('_doc_index_ready')
        if ready is None:
            ready = tables_ready()
            self.context['_doc_index_ready'] = ready
        return serialize_index(obj) if ready else None

    def get_building_name(self, obj):
        if obj.building_id:
            return obj.building.name
        return obj.site_name or None

    def get_brand_name(self, obj):
        if not obj.brand_id:
            return None
        return obj.brand.name

    # Sau khi tải lên: không đổi loại tài liệu và file; được sửa tên, ghi chú và phân loại
    # (hệ thống / hãng / công trình) để không phải xóa rồi tải lại khi chọn nhầm.
    PLACEMENT_FIELDS = ('building', 'site_name', 'system_type', 'brand')

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        if self.instance is not None:
            for field_name in ('category', 'file'):
                self.fields[field_name].read_only = True

    def validate_file(self, value):
        if not value:
            return value
        filename = os.path.basename(getattr(value, 'name', '') or '')
        ext = os.path.splitext(filename)[1].lower()
        if ext not in ALLOWED_RESOURCE_EXTENSIONS:
            raise serializers.ValidationError(
                'Chỉ nhận file PDF, Word, Excel, JPG, PNG.'
            )
        size = getattr(value, 'size', None) or 0
        if size <= 0:
            raise serializers.ValidationError('File trống.')
        if size > MAX_RESOURCE_FILE_BYTES:
            raise serializers.ValidationError('Mỗi file tối đa 25 MB.')
        if not _resource_file_signature_ok(value, ext):
            raise serializers.ValidationError('Nội dung file không khớp định dạng.')
        return value

    def validate(self, attrs):
        instance = self.instance
        if instance is None and not attrs.get('file'):
            raise serializers.ValidationError({'file': 'Vui lòng chọn file.'})
        if instance is not None and not any(key in attrs for key in self.PLACEMENT_FIELDS):
            return attrs
        category = attrs.get('category', getattr(instance, 'category', None))
        system_type = attrs.get('system_type', getattr(instance, 'system_type', None))
        if category in ResourceFile.BRAND_CATEGORIES:
            brand = attrs.get('brand', getattr(instance, 'brand', None))
            if brand is None:
                raise serializers.ValidationError({'brand': 'Vui lòng chọn hãng.'})
            if system_type is not None and brand.system_type_id != system_type.id:
                raise serializers.ValidationError({
                    'brand': 'Hãng không thuộc hệ thống đã chọn.',
                })
            attrs['brand'] = brand
            attrs['building'] = None
            attrs['site_name'] = ''
            return attrs
        if instance is not None and 'building' not in attrs and 'site_name' not in attrs:
            # Chỉ đổi hệ thống: giữ công trình cũ.
            attrs['building'] = instance.building
            attrs['site_name'] = instance.site_name
        site_name = ' '.join(str(attrs.pop('site_name', '') or '').split())
        building = attrs.get('building')
        if building is None and site_name:
            catalog = Building.objects.filter(building_type='building', name__iexact=site_name)
            linked = None
            if system_type is not None:
                linked = catalog.filter(
                    building_system_types__system_type=system_type,
                    building_system_types__is_active=True,
                ).first()
            building = linked or catalog.first()
            if building is not None:
                attrs['building'] = building
                site_name = ''
        if building is None:
            if not site_name:
                raise serializers.ValidationError({'building': 'Vui lòng chọn công trình.'})
            attrs['building'] = None
            attrs['site_name'] = site_name[:255]
            attrs['brand'] = None
            return attrs
        if getattr(building, 'building_type', None) != 'building':
            raise serializers.ValidationError({'building': 'Chỉ gắn tài liệu cho công trình.'})
        attrs['site_name'] = ''
        if system_type is not None:
            linked = BuildingSystemType.objects.filter(
                building=building,
                system_type=system_type,
                is_active=True,
            ).exists()
            if not linked:
                raise serializers.ValidationError({
                    'system_type': 'Hệ thống chưa được gán cho công trình này.',
                })
        attrs['brand'] = None
        return attrs

    def create(self, validated_data):
        upload = validated_data.get('file')
        if upload is not None:
            validated_data['file_size'] = getattr(upload, 'size', 0) or 0
        name = (validated_data.get('name') or '').strip()
        if not name and upload is not None:
            name = os.path.basename(getattr(upload, 'name', '') or '') or 'Tài liệu'
        validated_data['name'] = name[:255]
        request = self.context.get('request')
        if request and getattr(request.user, 'is_authenticated', False):
            validated_data['uploaded_by'] = request.user
        return super().create(validated_data)

    def update(self, instance, validated_data):
        name = validated_data.get('name')
        if name is not None:
            name = name.strip()[:255]
            if name:
                validated_data['name'] = name
            else:
                validated_data.pop('name')
        return super().update(instance, validated_data)
