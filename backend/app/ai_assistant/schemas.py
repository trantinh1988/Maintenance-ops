"""
Data schemas for AI Assistant
"""
from typing import List, Dict, Any, Optional
from dataclasses import dataclass


@dataclass
class ToolCall:
    """Represents a tool call request"""
    name: str
    arguments: Dict[str, Any]


@dataclass
class ToolResult:
    """Represents a tool execution result"""
    success: bool
    data: Any
    error: Optional[str] = None


@dataclass
class ChatMessage:
    """Represents a chat message"""
    role: str  # 'user' or 'assistant'
    content: str
    timestamp: Optional[str] = None
