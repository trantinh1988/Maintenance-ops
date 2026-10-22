"""
Custom Authentication Views
"""
from rest_framework_simplejwt.views import TokenObtainPairView
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from rest_framework.response import Response
from rest_framework import status
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.exceptions import APIException, AuthenticationFailed
import logging
from django.db.utils import InterfaceError, OperationalError
from django.utils import timezone
from .serializers import UserSerializer

logger = logging.getLogger(__name__)


class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    default_error_messages = {
        'no_active_account': 'Tài khoản đăng nhập không hợp lệ',
    }


class CustomTokenObtainPairView(TokenObtainPairView):
    """
    Custom login view that returns token + user info
    """
    serializer_class = CustomTokenObtainPairSerializer
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'login'

    def post(self, request, *args, **kwargs):
        try:
            # Gọi super().post() để authenticate và tạo token
            logger.info("Starting login process")
            response = super().post(request, *args, **kwargs)
            logger.info(f"Super().post() returned status: {response.status_code}")
            
            # Nếu authentication failed, trả về response từ super() (sẽ có status 401)
            if response.status_code != 200:
                return response
            
            if response.status_code == 200:
                logger.info("Authentication successful, processing user info")
                # Get user from token
                from rest_framework_simplejwt.tokens import AccessToken
                access_token = response.data.get('access')
                
                if access_token:
                    try:
                        token = AccessToken(access_token)
                        user_id = token.get('user_id')
                        logger.info(f"Got user_id from token: {user_id}")
                        
                        from .models import User
                        user = User.objects.get(id=user_id)
                        logger.info(f"Retrieved user: {user.username}")
                        
                        # Update last_login
                        try:
                            user.last_login = timezone.now()
                            user.save(update_fields=['last_login'])
                            logger.info("Updated last_login")
                        except Exception as e:
                            logger.warning(f"Error updating last_login: {e}")
                        
                        # Serialize user info
                        try:
                            logger.info("Serializing user info")
                            user_serializer = UserSerializer(user)
                            response.data['user'] = user_serializer.data
                            logger.info("User info serialized successfully")
                        except Exception as e:
                            logger.error(f"Error serializing user info: {e}")
                            import traceback
                            logger.error(traceback.format_exc())
                            # If can't serialize user, just return token without user info
                            pass
                        
                        # Ghi login history (admin/manager) — không chặn response; prune chỉ khi vượt ngưỡng.
                        try:
                            from .models import LoginHistory, LOGIN_HISTORY_MAX_ROWS
                            if user.role in ['admin', 'manager', 'project_manager']:
                                try:
                                    ip_address = self.get_client_ip(request)
                                    user_agent = request.META.get('HTTP_USER_AGENT', '')
                                    LoginHistory.objects.create(
                                        user=user,
                                        ip_address=ip_address,
                                        user_agent=user_agent
                                    )
                                    if LoginHistory.objects.count() > LOGIN_HISTORY_MAX_ROWS:
                                        LoginHistory.prune_to_max_rows()
                                    logger.info("Login history recorded")
                                except Exception as history_error:
                                    logger.warning(f"Error recording login history (non-critical): {history_error}")
                                    pass
                        except ImportError as e:
                            logger.warning(f"LoginHistory model not available: {e}")
                            pass
                        except Exception as e:
                            logger.warning(f"Error recording login history: {e}")
                            pass

                        try:
                            from app.services.admin_activity import record_user_login
                            record_user_login(user)
                        except Exception as login_activity_error:
                            logger.warning(
                                f"Error recording admin activity login (non-critical): {login_activity_error}"
                            )

                        # Ghi vào ActivityLog
                        try:
                            from app.models import ActivityLog
                            ip_addr = self.get_client_ip(request)
                            ActivityLog.log(
                                action='login',
                                module='auth',
                                object_name=user.full_name or user.username,
                                object_id=user.pk,
                                description=f'Đăng nhập hệ thống từ IP {ip_addr or "không rõ"}',
                                user=user,
                                ip_address=ip_addr,
                            )
                        except Exception as act_err:
                            logger.warning(f'ActivityLog login error (non-critical): {act_err}')
                        
                    except Exception as e:
                        logger.error(f"Error getting user info: {e}")
                        import traceback
                        logger.error(traceback.format_exc())
                        # If can't get user, just return token
                        pass
            
            logger.info(f"Returning response with status: {response.status_code}")
            return response
        except AuthenticationFailed:
            logger.warning('Authentication failed')
            return Response(
                {'detail': 'Tài khoản đăng nhập không hợp lệ', 'code': 'invalid_credentials'},
                status=status.HTTP_401_UNAUTHORIZED
            )
        except (OperationalError, InterfaceError):
            logger.exception('Login database connection error')
            return Response(
                {
                    'detail': 'Hệ thống tạm thời không kết nối được cơ sở dữ liệu. Vui lòng thử lại sau.',
                    'code': 'database_unavailable',
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except APIException:
            raise
        except Exception:
            logger.exception('Login error')
            return Response(
                {
                    'detail': 'Đăng nhập thất bại. Vui lòng thử lại sau.',
                    'code': 'login_failed',
                },
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
    
    def get_client_ip(self, request):
        """Get client IP address from request"""
        x_forwarded_for = request.META.get('HTTP_X_FORWARDED_FOR')
        if x_forwarded_for:
            ip = x_forwarded_for.split(',')[0]
        else:
            ip = request.META.get('REMOTE_ADDR')
        return ip