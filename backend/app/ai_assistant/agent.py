"""
AI Agent for Maintenance-ops System
Lightweight orchestration without heavy frameworks
"""
import os
import json
import logging
import requests
from typing import Dict, Any, List, Optional, Tuple
from .tools import TOOLS
from .prompts import SYSTEM_PROMPT, USER_QUERY_PROMPT_TEMPLATE

logger = logging.getLogger(__name__)

# Ollama configuration
# Use 'ollama' hostname in Docker, 'localhost' for local development
OLLAMA_BASE_URL = os.getenv('OLLAMA_BASE_URL', 'http://ollama:11434')
OLLAMA_MODEL = os.getenv('OLLAMA_MODEL', 'mistral:7b-instruct')
MAX_RESPONSE_TOKENS = 300
MAX_CONTEXT_LENGTH = 2000


class AIAgent:
    """Lightweight AI Agent using Ollama"""
    
    def __init__(self):
        self.base_url = OLLAMA_BASE_URL
        self.model = OLLAMA_MODEL
        self.max_tokens = MAX_RESPONSE_TOKENS
    
    def _call_ollama(self, messages: List[Dict[str, str]]) -> Tuple[Optional[str], Optional[str]]:
        """Call Ollama API
        Returns: (response_content, error_type)
        error_type can be: None, 'timeout', 'connection', 'other'
        """
        try:
            url = f"{self.base_url}/api/chat"
            payload = {
                "model": self.model,
                "messages": messages,
                "options": {
                    "num_predict": self.max_tokens,
                    "temperature": 0.7,
                    "top_p": 0.9,
                },
                "stream": False
            }
            
            # Tăng timeout lên 120s để đủ thời gian cho model load và xử lý
            # Lần đầu có thể mất ~40s để load model vào memory
            response = requests.post(
                url,
                json=payload,
                timeout=120
            )
            
            if response.status_code == 200:
                result = response.json()
                content = result.get('message', {}).get('content', '')
                if content:
                    return (content, None)
                else:
                    logger.warning("Empty response from Ollama")
                    return (None, 'empty_response')
            elif response.status_code == 404:
                logger.error(f"Model {self.model} not found. Please pull it: ollama pull {self.model}")
                return (None, 'model_not_found')
            else:
                logger.error(f"Ollama API error: {response.status_code} - {response.text}")
                return (None, 'api_error')
                
        except requests.exceptions.ConnectionError as e:
            logger.error(f"Cannot connect to Ollama at {self.base_url}. Is Ollama running? Error: {str(e)}")
            return (None, 'connection')
        except requests.exceptions.Timeout as e:
            logger.error(f"Ollama request timeout after 120s. Model: {self.model}, URL: {url}. This may be normal for first request (model loading).")
            return (None, 'timeout')
        except requests.exceptions.RequestException as e:
            logger.error(f"Error calling Ollama: {str(e)}, URL: {url}, Model: {self.model}")
            return (None, 'other')
    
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
        """Format tool results for LLM context"""
        formatted = []
        
        for tool_name, result in tool_results.items():
            if result.get('success'):
                data = result.get('data', {})
                if isinstance(data, list):
                    if len(data) > 0:
                        formatted.append(f"{tool_name}: {json.dumps(data[:10], ensure_ascii=False, indent=2)}")
                    else:
                        formatted.append(f"{tool_name}: Không có dữ liệu")
                elif isinstance(data, dict):
                    formatted.append(f"{tool_name}: {json.dumps(data, ensure_ascii=False, indent=2)}")
                else:
                    formatted.append(f"{tool_name}: {str(data)}")
            else:
                formatted.append(f"{tool_name}: Lỗi - {result.get('error', 'Unknown error')}")
        
        return "\n\n".join(formatted)
    
    def chat(self, user_query: str) -> Dict[str, Any]:
        """Main chat method"""
        try:
            # Step 1: Identify intent
            tool_names = self._identify_intent(user_query)
            
            # Step 2: Execute tools
            tool_results = self._execute_tools(tool_names, user_query)
            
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
                return {
                    "success": True,
                    "answer": response,
                    "tools_used": tool_names
                }
            else:
                # Đưa ra message phù hợp dựa trên loại lỗi
                if error_type == 'timeout':
                    error_msg = "Xin lỗi, yêu cầu mất quá nhiều thời gian. Đây có thể là lần đầu tiên sử dụng (model đang được load vào memory, mất khoảng 40 giây). Vui lòng đợi và thử lại sau 30 giây."
                elif error_type == 'connection':
                    error_msg = "Xin lỗi, không thể kết nối đến dịch vụ AI. Vui lòng kiểm tra Ollama đang chạy."
                elif error_type == 'model_not_found':
                    error_msg = f"Xin lỗi, model {self.model} chưa được tải. Vui lòng chạy: docker exec maintenance_ops_ollama ollama pull {self.model}"
                else:
                    error_msg = "Xin lỗi, đã xảy ra lỗi khi xử lý câu hỏi. Vui lòng thử lại sau."
                
                return {
                    "success": False,
                    "answer": error_msg,
                    "error": error_type or "Ollama connection failed"
                }
                
        except Exception as e:
            logger.error(f"Error in AI agent chat: {str(e)}")
            return {
                "success": False,
                "answer": "Đã xảy ra lỗi khi xử lý câu hỏi. Vui lòng thử lại.",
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
