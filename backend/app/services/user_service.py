"""
User Service
Business logic for user management
"""
from typing import Optional, List
from django.contrib.auth import get_user_model
from django.db.models import QuerySet

from ..constants import UserRole, Status, ErrorMessages, Defaults

User = get_user_model()


class UserService:
    """Service for user-related business logic"""
    
    @staticmethod
    def get_queryset_for_user(user) -> QuerySet:
        """
        Get user queryset filtered by user role
        - Admin/Manager: see all users
        - Technician: see only themselves
        
        Args:
            user: Current authenticated user
            
        Returns:
            Filtered QuerySet of users
        """
        queryset = User.objects.all()
        
        if user.role == UserRole.TECHNICIAN:
            return queryset.filter(id=user.id)
        
        # Admin and Manager can see all users
        return queryset
    
    @staticmethod
    def validate_role(role: str) -> bool:
        """
        Validate if role is valid
        
        Args:
            role: Role code to validate
            
        Returns:
            True if valid, False otherwise
        """
        from ..models import Role
        if UserRole.is_valid(role):
            return True
        return Role.objects.filter(code=role, status='active').exists()
    
    @staticmethod
    def validate_status(status: str) -> bool:
        """
        Validate if status is valid
        
        Args:
            status: Status value to validate
            
        Returns:
            True if valid, False otherwise
        """
        return status in [choice[0] for choice in Status.CHOICES]
    
    @staticmethod
    def get_default_role() -> str:
        """Get default user role"""
        return Defaults.USER_ROLE
    
    @staticmethod
    def get_default_status() -> str:
        """Get default user status"""
        return Defaults.USER_STATUS
