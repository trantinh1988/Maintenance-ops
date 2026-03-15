"""
AI Agent for Maintenance-ops System
Lightweight orchestration without heavy frameworks
"""
import os
import json
import logging
import time
import requests
from typing import Dict, Any, List, Optional, Tuple
from .tools import TOOLS
from .prompts import SYSTEM_PROMPT, USER_QUERY_PROMPT_TEMPLATE

logger = logging.getLogger(__name__)

# Ollama configuration
# Use 'ollama' hostname in Docker, 'localhost' for local development
OLLAMA_BASE_URL = os.getenv('OLLAMA_BASE_URL', 'http://ollama:11434')
OLLAMA_MODEL = os.getenv('OLLAMA_MODEL', 'phi3:mini')  # Default to phi3:mini (matches docker-compose.yml)
MAX_RESPONSE_TOKENS = 300
MAX_CONTEXT_LENGTH = 2000

# Timeout and retry configuration
# Increased timeout to 120s to accommodate model loading on first request (~40-60s)
OLLAMA_TIMEOUT = int(os.getenv('OLLAMA_TIMEOUT', '120'))  # 120 seconds default (was 60s)
OLLAMA_RETRY_COUNT = int(os.getenv('OLLAMA_RETRY_COUNT', '2'))  # 2 retries
OLLAMA_RETRY_DELAY = float(os.getenv('OLLAMA_RETRY_DELAY', '1.0'))  # 1 second delay between retries


class AIAgent:
    """Lightweight AI Agent using Ollama"""
    
    def __init__(self):
        self.base_url = OLLAMA_BASE_URL
        self.model = OLLAMA_MODEL
        self.max_tokens = MAX_RESPONSE_TOKENS
        self.timeout = OLLAMA_TIMEOUT
        self.retry_count = OLLAMA_RETRY_COUNT
        self.retry_delay = OLLAMA_RETRY_DELAY
    
    def _messages_to_prompt(self, messages: List[Dict[str, str]]) -> str:
        """Convert messages array to a single prompt string"""
        prompt_parts = []
        for msg in messages:
            role = msg.get('role', 'user')
            content = msg.get('content', '')
            if role == 'system':
                prompt_parts.append(f"System: {content}")
            elif role == 'user':
                prompt_parts.append(f"User: {content}")
            elif role == 'assistant':
                prompt_parts.append(f"Assistant: {content}")
        return "\n\n".join(prompt_parts)
    
    def _call_ollama(self, messages: List[Dict[str, str]]) -> Tuple[Optional[str], Optional[str]]:
        """Call Ollama API using /api/generate endpoint (non-streaming)
        Includes retry logic for transient errors.
        Returns: (response_content, error_type)
        error_type can be: None, 'timeout', 'connection', 'other'
        """
        # Convert messages to prompt string
        prompt = self._messages_to_prompt(messages)
        
        # Warn if prompt is very long (may cause timeout or slow response)
        if len(prompt) > 10000:
            logger.warning(f"[AI] Very long prompt: {len(prompt)} chars - may cause slow response or timeout")
        
        # Log request prompt (truncated for security)
        prompt_preview = prompt[:200] + "..." if len(prompt) > 200 else prompt
        logger.info(f"[AI] Calling Ollama - Model: {self.model}, Prompt length: {len(prompt)} chars, Preview: {prompt_preview}")
        
        url = f"{self.base_url}/api/generate"
        payload = {
            "model": self.model,
            "prompt": prompt,
            "stream": False,  # Disable streaming - return complete response
            "options": {
                "num_predict": self.max_tokens,
                "temperature": 0.7,
                "top_p": 0.9,
            }
        }
        
        # Retry logic for transient errors
        last_error = None
        last_error_type = None
        
        for attempt in range(self.retry_count + 1):  # +1 for initial attempt
            try:
                if attempt > 0:
                    logger.info(f"[AI] Retry attempt {attempt}/{self.retry_count} after {self.retry_delay}s delay")
                    time.sleep(self.retry_delay)
                
                logger.debug(f"[AI] Sending request to {url} with model {self.model} (attempt {attempt + 1})")
                response = requests.post(
                    url,
                    json=payload,
                    timeout=self.timeout
                )
                
                logger.debug(f"[AI] Ollama response status: {response.status_code}")
                
                if response.status_code == 200:
                    result = response.json()
                    # Log response (truncated)
                    response_text = result.get('response', '')
                    response_preview = response_text[:200] + "..." if len(response_text) > 200 else response_text
                    logger.info(f"[AI] Ollama response received - Length: {len(response_text)} chars, Preview: {response_preview}")
                    
                    if response_text:
                        return (response_text, None)
                    else:
                        logger.warning("[AI] Empty response from Ollama")
                        return (None, 'empty_response')
                elif response.status_code == 404:
                    # Model not found - don't retry
                    logger.error(f"[AI] Model {self.model} not found. Please pull it: ollama pull {self.model}")
                    return (None, 'model_not_found')
                else:
                    # API error - retry if not last attempt
                    error_text = response.text[:500] if response.text else "No error message"
                    logger.warning(f"[AI] Ollama API error: {response.status_code} - {error_text} (attempt {attempt + 1})")
                    last_error = error_text
                    last_error_type = 'api_error'
                    if attempt < self.retry_count:
                        continue  # Retry
                    else:
                        return (None, 'api_error')
                    
            except requests.exceptions.ConnectionError as e:
                # Connection error - retry if not last attempt
                logger.warning(f"[AI] Cannot connect to Ollama at {self.base_url} (attempt {attempt + 1}): {str(e)}")
                last_error = str(e)
                last_error_type = 'connection'
                if attempt < self.retry_count:
                    continue  # Retry
                else:
                    logger.error(f"[AI] Connection failed after {self.retry_count + 1} attempts")
                    return (None, 'connection')
                    
            except requests.exceptions.Timeout as e:
                # Timeout - retry if not last attempt
                logger.warning(f"[AI] Ollama request timeout after {self.timeout}s (attempt {attempt + 1})")
                last_error = str(e)
                last_error_type = 'timeout'
                if attempt < self.retry_count:
                    continue  # Retry
                else:
                    logger.error(f"[AI] Timeout after {self.retry_count + 1} attempts")
                    return (None, 'timeout')
                    
            except requests.exceptions.RequestException as e:
                # Other request errors - retry if not last attempt
                logger.warning(f"[AI] Request error (attempt {attempt + 1}): {str(e)}")
                last_error = str(e)
                last_error_type = 'other'
                if attempt < self.retry_count:
                    continue  # Retry
                else:
                    logger.error(f"[AI] Request failed after {self.retry_count + 1} attempts")
                    return (None, 'other')
                    
            except Exception as e:
                # Unexpected errors - don't retry
                logger.error(f"[AI] Unexpected error in _call_ollama: {str(e)}, Type: {type(e).__name__}", exc_info=True)
                return (None, 'other')
        
        # Should not reach here, but return last error if we do
        logger.error(f"[AI] All retry attempts exhausted. Last error: {last_error_type}")
        return (None, last_error_type or 'other')
    
    def _identify_intent(self, query: str) -> List[str]:
        """Simple intent identification - returns list of relevant tool names"""
        query_lower = query.lower()
        tools_to_call = []
        
        # Equipment queries
        if any(word in query_lower for word in ['thiết bị', 'equipment', 'model']):
            if 'công trình' in query_lower or 'building' in query_lower:
                tools_to_call.append('get_equipment_by_building')
            tools_to_call.append('get_equipment_summary')
        
        # Maintenance queries
        if any(word in query_lower for word in ['bảo trì', 'maintenance', 'đợt', 'batch']):
            if 'quá hạn' in query_lower or 'overdue' in query_lower:
                tools_to_call.append('get_overdue_maintenance')
            if 'lịch sử' in query_lower or 'history' in query_lower:
                tools_to_call.append('get_maintenance_history')
            if 'model' in query_lower and 'đợt' in query_lower:
                tools_to_call.append('get_maintenance_by_model_and_batch')
        
        # Incident queries
        if any(word in query_lower for word in ['sự cố', 'incident', 'sự cố']):
            tools_to_call.append('get_incident_statistics')
            if 'nhiều' in query_lower or 'top' in query_lower or 'most' in query_lower:
                tools_to_call.append('get_buildings_with_most_incidents')
        
        # Building queries
        if 'công trình' in query_lower or 'building' in query_lower:
            if 'nhiều thiết bị' in query_lower or 'most equipment' in query_lower:
                tools_to_call.append('get_buildings_with_most_equipment')
            if 'nhiều sự cố' in query_lower or 'most incidents' in query_lower:
                tools_to_call.append('get_buildings_with_most_incidents')
        
        # Reports queries
        if any(word in query_lower for word in ['báo cáo', 'report', 'biên bản']):
            tools_to_call.append('get_maintenance_reports_summary')
        
        # Personnel queries
        if any(word in query_lower for word in ['phân công', 'assignment', 'nhân viên', 'personnel']):
            tools_to_call.append('get_personnel_assignments_summary')
        
        # If no specific intent, try general tools
        if not tools_to_call:
            tools_to_call = ['get_equipment_summary', 'get_incident_statistics']
        
        return tools_to_call
    
    def _extract_building_name(self, query: str) -> Optional[str]:
        """Extract building name from query if present"""
        # Simple extraction - can be improved
        query_lower = query.lower()
        # Look for patterns like "công trình X" or "building X"
        # This is a simple implementation
        return None
    
    def _execute_tools(self, tool_names: List[str], query: str) -> Dict[str, Any]:
        """Execute tools and collect results"""
        results = {}
        
        for tool_name in tool_names:
            if tool_name not in TOOLS:
                continue
            
            tool_func = TOOLS[tool_name]
            try:
                # Extract parameters from query if needed
                if tool_name == 'get_equipment_by_building':
                    building_name = self._extract_building_name(query)
                    if building_name:
                        result = tool_func(building_name)
                    else:
                        result = tool_func("")
                elif tool_name == 'get_maintenance_history':
                    result = tool_func()
                elif tool_name == 'get_buildings_with_most_equipment':
                    result = tool_func(limit=10)
                elif tool_name == 'get_buildings_with_most_incidents':
                    result = tool_func(limit=10)
                else:
                    result = tool_func()
                
                results[tool_name] = result
            except Exception as e:
                logger.error(f"Error executing tool {tool_name}: {str(e)}")
                results[tool_name] = {"success": False, "error": str(e)}
        
        return results
    
    def _format_tool_results(self, tool_results: Dict[str, Any]) -> str:
        """Format tool results for LLM context
        Limits data to prevent overly long prompts that can cause timeouts
        """
        formatted = []
        total_length = 0
        max_total_length = MAX_CONTEXT_LENGTH  # Limit total formatted results
        
        for tool_name, result in tool_results.items():
            if result.get('success'):
                data = result.get('data', {})
                if isinstance(data, list):
                    if len(data) > 0:
                        # Limit list items to prevent huge prompts
                        limited_data = data[:5]  # Reduced from 10 to 5 items
                        formatted_str = f"{tool_name}: {json.dumps(limited_data, ensure_ascii=False, indent=2)}"
                        if len(data) > 5:
                            formatted_str += f"\n(Hiển thị 5/{len(data)} mục đầu tiên)"
                    else:
                        formatted_str = f"{tool_name}: Không có dữ liệu"
                elif isinstance(data, dict):
                    # Limit dict size by truncating if too large
                    formatted_str = f"{tool_name}: {json.dumps(data, ensure_ascii=False, indent=2)}"
                    if len(formatted_str) > 2000:
                        # Truncate very large dicts
                        formatted_str = formatted_str[:2000] + "... (dữ liệu đã được rút gọn)"
                else:
                    formatted_str = f"{tool_name}: {str(data)}"
                    if len(formatted_str) > 500:
                        formatted_str = formatted_str[:500] + "... (dữ liệu đã được rút gọn)"
            else:
                formatted_str = f"{tool_name}: Lỗi - {result.get('error', 'Unknown error')}"
            
            # Check if adding this would exceed max length
            if total_length + len(formatted_str) > max_total_length:
                remaining = max_total_length - total_length
                if remaining > 100:  # Only add if there's meaningful space
                    formatted_str = formatted_str[:remaining] + "... (dữ liệu đã được rút gọn do giới hạn độ dài)"
                    formatted.append(formatted_str)
                break  # Stop adding more results
            
            formatted.append(formatted_str)
            total_length += len(formatted_str)
        
        result = "\n\n".join(formatted)
        
        # Final safety check - truncate if still too long
        if len(result) > max_total_length:
            logger.warning(f"[AI] Tool results truncated from {len(result)} to {max_total_length} chars")
            result = result[:max_total_length] + "... (dữ liệu đã được rút gọn do giới hạn độ dài)"
        
        return result
    
    def chat(self, user_query: str) -> Dict[str, Any]:
        """Main chat method"""
        logger.info(f"[AI] Chat request received - Query: {user_query[:100]}...")
        try:
            # Step 1: Identify intent
            tool_names = self._identify_intent(user_query)
            logger.debug(f"[AI] Identified tools: {tool_names}")
            
            # Step 2: Execute tools
            tool_results = self._execute_tools(tool_names, user_query)
            logger.debug(f"[AI] Tools executed: {len(tool_results)} results")
            
            # Step 3: Format results
            formatted_results = self._format_tool_results(tool_results)
            
            # Step 4: Build prompt
            user_prompt = USER_QUERY_PROMPT_TEMPLATE.format(
                user_query=user_query,
                tool_results=formatted_results
            )
            
            messages = [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": user_prompt}
            ]
            
            # Step 5: Call Ollama
            response, error_type = self._call_ollama(messages)
            
            if response:
                logger.info(f"[AI] Chat response generated successfully - Length: {len(response)} chars")
                return {
                    "success": True,
                    "answer": response,  # Keep for backward compatibility
                    "reply": response,    # New format
                    "tools_used": tool_names
                }
            else:
                # Đưa ra message phù hợp dựa trên loại lỗi
                if error_type == 'timeout':
                    error_msg = "Xin lỗi, yêu cầu mất quá nhiều thời gian. Đây có thể là lần đầu tiên sử dụng (model đang được load vào memory). Vui lòng đợi và thử lại sau 30 giây."
                elif error_type == 'connection':
                    error_msg = "AI assistant is temporarily unavailable."
                elif error_type == 'model_not_found':
                    error_msg = f"Xin lỗi, model {self.model} chưa được tải. Vui lòng chạy: docker exec maintenance_ops_ollama ollama pull {self.model}"
                else:
                    error_msg = "AI assistant is temporarily unavailable."
                
                logger.warning(f"[AI] Chat failed - Error type: {error_type}, Message: {error_msg}")
                return {
                    "success": False,
                    "answer": error_msg,  # Keep for backward compatibility
                    "reply": error_msg,   # New format
                    "error": error_type or "Ollama connection failed"
                }
                
        except Exception as e:
            logger.error(f"[AI] Error in AI agent chat: {str(e)}, Type: {type(e).__name__}", exc_info=True)
            return {
                "success": False,
                "answer": "AI assistant is temporarily unavailable.",  # Keep for backward compatibility
                "reply": "AI assistant is temporarily unavailable.",    # New format
                "error": str(e)
            }


# Singleton instance
_agent_instance = None

def get_agent() -> AIAgent:
    """Get or create AI agent instance"""
    global _agent_instance
    if _agent_instance is None:
        _agent_instance = AIAgent()
    return _agent_instance
