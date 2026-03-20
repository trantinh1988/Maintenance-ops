# AI Chat Box Stability Fix

## Overview

Comprehensive fix to stabilize the AI Chat Box feature, ensuring it never crashes Django, handles errors gracefully, and provides a reliable user experience.

## Changes Made

### 1. Backend Endpoint (`backend/app/views.py`)

#### Response Format
- **Changed**: Response now uses `reply` field (backward compatible with `answer`)
- **Format**: `{"reply": "AI response text"}`

#### Input Validation
- ✅ Validates request body exists
- ✅ Validates message is not empty
- ✅ Limits message length to 2000 characters
- ✅ Returns proper error responses

#### Error Handling
- ✅ **Never crashes Django** - All exceptions caught
- ✅ Lazy import of AI agent module (doesn't block startup)
- ✅ Fallback message: "AI assistant is temporarily unavailable."
- ✅ Proper HTTP status codes (400, 500, 503)
- ✅ Comprehensive logging

#### Code Structure
```python
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def ai_chat(request):
    FALLBACK_MESSAGE = "AI assistant is temporarily unavailable."
    
    try:
        # Input validation
        # Lazy import (doesn't block startup)
        # Call AI agent with error handling
        # Return response
    except Exception as e:
        # Catch-all - ensures Django never crashes
        return Response({'reply': FALLBACK_MESSAGE}, status=500)
```

### 2. AI Agent (`backend/app/ai_assistant/agent.py`)

#### Retry Logic
- ✅ Configurable retry count (default: 2 retries)
- ✅ Configurable retry delay (default: 1 second)
- ✅ Retries on connection errors and timeouts
- ✅ No retry on model_not_found (404)

#### Timeout Configuration
- ✅ Configurable timeout via `OLLAMA_TIMEOUT` env var (default: 60s)
- ✅ Environment variables:
  - `OLLAMA_TIMEOUT`: Request timeout in seconds
  - `OLLAMA_RETRY_COUNT`: Number of retries
  - `OLLAMA_RETRY_DELAY`: Delay between retries in seconds

#### Response Format
- ✅ Returns both `answer` (backward compatibility) and `reply` (new format)
- ✅ Consistent error messages

#### Error Types
- `timeout`: Request exceeded timeout
- `connection`: Cannot connect to Ollama
- `model_not_found`: Model not available
- `api_error`: Ollama API returned error
- `empty_response`: Ollama returned empty response
- `other`: Unexpected errors

### 3. Frontend Component (`frontend/src/components/AIChat.jsx`)

#### Timeout & Retry
- ✅ API timeout: 90 seconds
- ✅ Max retries: 2
- ✅ Retry delay: 1 second
- ✅ Abort controller for request cancellation

#### Error Handling
- ✅ Handles timeout errors
- ✅ Handles network errors
- ✅ Handles API errors (400, 500, etc.)
- ✅ Shows fallback message when AI unavailable
- ✅ Prevents UI freezing with proper loading states

#### Response Format
- ✅ Supports `reply` field (new format)
- ✅ Backward compatible with `answer` field
- ✅ Fallback to `message` field if neither exists

#### Code Structure
```javascript
const API_TIMEOUT = 90000 // 90 seconds
const MAX_RETRIES = 2
const RETRY_DELAY = 1000 // 1 second
const FALLBACK_MESSAGE = 'AI assistant is temporarily unavailable.'

// Retry loop with timeout protection
for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
  try {
    const response = await Promise.race([
      api.post('/ai/chat/', {...}, {signal, timeout: API_TIMEOUT}),
      timeoutPromise
    ])
    // Handle success
    break
  } catch (error) {
    // Handle error, retry if not last attempt
  }
}
```

## API Specification

### Request
```
POST /api/ai/chat/
Headers:
  Authorization: Bearer <token>
  Content-Type: application/json

Body:
{
  "message": "user question"
}
```

### Response (Success)
```json
{
  "reply": "AI response text"
}
```

### Response (Error)
```json
{
  "reply": "AI assistant is temporarily unavailable.",
  "error": "error_type"
}
```

Status Codes:
- `200`: Success
- `400`: Bad request (empty message, message too long)
- `500`: Internal server error
- `503`: Service unavailable (AI module not available)

## Configuration

### Environment Variables

#### Backend
```bash
# Ollama configuration
OLLAMA_BASE_URL=http://ollama:11434
OLLAMA_MODEL=mistral:7b-instruct

# Timeout and retry (optional)
OLLAMA_TIMEOUT=60          # Request timeout in seconds
OLLAMA_RETRY_COUNT=2       # Number of retries
OLLAMA_RETRY_DELAY=1.0     # Delay between retries in seconds
```

#### Frontend
Configuration is hardcoded in `AIChat.jsx`:
```javascript
const API_TIMEOUT = 90000   // 90 seconds
const MAX_RETRIES = 2       // 2 retries
const RETRY_DELAY = 1000    // 1 second
```

## Error Messages

### User-Facing Messages
- **Timeout**: "Xin lỗi, yêu cầu mất quá nhiều thời gian. Đây có thể là lần đầu tiên sử dụng (model đang được load vào memory). Vui lòng đợi và thử lại sau 30 giây."
- **Connection Error**: "AI assistant is temporarily unavailable."
- **Model Not Found**: "Xin lỗi, model {model} chưa được tải. Vui lòng chạy: docker exec maintenance_ops_ollama ollama pull {model}"
- **Generic Error**: "AI assistant is temporarily unavailable."

### Log Messages
All AI-related logs are prefixed with `[AI]` for easy filtering:
```
[AI] AI chat request from user {username} - Message length: {len} chars
[AI] Calling Ollama - Model: {model}, Prompt length: {len} chars
[AI] Ollama response received - Length: {len} chars
[AI] AI chat response sent successfully - Reply length: {len} chars
```

## Docker Health

### Startup Behavior
- ✅ AI module is **lazy imported** - doesn't block Django startup
- ✅ If AI module fails to import, endpoint returns 503 (Service Unavailable)
- ✅ Django container remains healthy even if Ollama is down

### Health Check
The endpoint is designed to:
1. Never crash Django
2. Return proper HTTP status codes
3. Log all errors for debugging
4. Provide user-friendly error messages

## Testing

### Manual Testing

1. **Normal Request**
   ```bash
   curl -X POST http://localhost:8000/api/ai/chat/ \
     -H "Authorization: Bearer YOUR_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"message": "Thống kê công trình"}'
   ```

2. **Empty Message**
   ```bash
   curl -X POST http://localhost:8000/api/ai/chat/ \
     -H "Authorization: Bearer YOUR_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"message": ""}'
   ```
   Expected: 400 Bad Request

3. **Ollama Down**
   - Stop Ollama container
   - Send request
   - Expected: 500 with fallback message

4. **Timeout Test**
   - Set `OLLAMA_TIMEOUT=5` (very short timeout)
   - Send request
   - Expected: Retry, then timeout error

### Frontend Testing

1. Open browser console
2. Open AI Chat
3. Send message
4. Check console for logs
5. Verify response appears in chat
6. Test error scenarios (stop Ollama, network issues)

## Troubleshooting

### Issue: "AI assistant is temporarily unavailable."

**Possible Causes:**
1. Ollama container not running
2. Ollama service not accessible
3. Model not loaded
4. Network issues

**Solutions:**
```bash
# Check Ollama status
docker ps | grep ollama

# Check Ollama logs
docker logs maintenance_ops_ollama --tail 50

# Test Ollama directly
docker exec maintenance_ops_ollama ollama list

# Pull model if missing
docker exec maintenance_ops_ollama ollama pull mistral:7b-instruct
```

### Issue: Request Timeout

**Possible Causes:**
1. Model loading (first request takes ~40s)
2. Slow hardware
3. Network latency

**Solutions:**
- Wait 30 seconds and retry
- Increase `OLLAMA_TIMEOUT` environment variable
- Preload model: `docker exec maintenance_ops_ollama ollama run mistral:7b-instruct "test"`

### Issue: Frontend Shows Error

**Check:**
1. Browser console for errors
2. Network tab for API response
3. Backend logs: `docker logs maintenance_ops_backend | grep "\[AI\]"`

## Performance

- **First Request**: ~40-60s (model loading)
- **Subsequent Requests**: ~5-10s
- **Timeout**: 60s (configurable)
- **Retry Delay**: 1s between retries

## Security

- ✅ JWT authentication required
- ✅ Input validation (message length limit)
- ✅ No raw SQL (Django ORM only)
- ✅ Read-only data access
- ✅ Error messages don't expose internal details

## Backward Compatibility

- ✅ Response includes both `reply` and `answer` fields
- ✅ Frontend supports both `reply` and `answer` fields
- ✅ Existing code continues to work

## Files Modified

1. `backend/app/views.py` - AI chat endpoint
2. `backend/app/ai_assistant/agent.py` - AI agent with retry logic
3. `frontend/src/components/AIChat.jsx` - Frontend component with timeout/retry

## Summary

✅ **Stable**: Django never crashes  
✅ **Resilient**: Retry logic for transient errors  
✅ **User-Friendly**: Clear error messages  
✅ **Observable**: Comprehensive logging  
✅ **Configurable**: Environment variables for tuning  
✅ **Healthy**: Doesn't block container startup  
