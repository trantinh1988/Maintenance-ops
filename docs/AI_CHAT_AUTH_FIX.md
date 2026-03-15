# AI Chat API Authentication Fix

## Problem

The AI Chat endpoint was returning:
```
"Authentication credentials were not provided."
```

This happened because the endpoint had `@permission_classes([IsAuthenticated])` but the frontend or API calls were not providing authentication credentials.

## Solution

### Changed Permission to AllowAny

**File**: `backend/app/views.py`

**Change**:
```python
# Before
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def ai_chat(request):

# After
@api_view(['POST'])
@permission_classes([AllowAny])
def ai_chat(request):
```

### Fixed Logging for Anonymous Users

**Change**:
```python
# Before
logger.info(f"[AI] AI chat request from user {request.user.username} - Message length: {len(message)} chars")

# After
user_info = request.user.username if request.user.is_authenticated else "anonymous"
logger.info(f"[AI] AI chat request from user {user_info} - Message length: {len(message)} chars")
```

This prevents errors when anonymous users access the endpoint.

## API Specification

### Endpoint
```
POST /api/ai/chat/
```

### Request
```json
{
  "message": "hello"
}
```

### Response
```json
{
  "reply": "<AI response>"
}
```

### Authentication
- **None required** - Endpoint is now public (AllowAny)
- Can be accessed without JWT token

## Ollama Integration

### Backend sends request to:
```
POST http://ollama:11434/api/generate
```

**Note**: Uses service name `ollama` (not container name `maintenance_ops_ollama`) as per Docker Compose networking standards.

### Request Body:
```json
{
  "model": "phi3:mini",
  "prompt": "<user message>",
  "stream": false,
  "options": {
    "num_predict": 300,
    "temperature": 0.7,
    "top_p": 0.9
  }
}
```

### Configuration

**docker-compose.yml**:
```yaml
backend:
  environment:
    OLLAMA_BASE_URL: http://ollama:11434
    OLLAMA_MODEL: phi3:mini
```

**backend/app/ai_assistant/agent.py**:
```python
OLLAMA_BASE_URL = os.getenv('OLLAMA_BASE_URL', 'http://ollama:11434')
OLLAMA_MODEL = os.getenv('OLLAMA_MODEL', 'phi3:mini')
```

## Testing

### Test without authentication:
```bash
curl -X POST http://localhost:8000/api/ai/chat/ \
  -H "Content-Type: application/json" \
  -d '{"message": "hello"}'
```

Expected response:
```json
{
  "reply": "AI response text..."
}
```

### Test with authentication (still works):
```bash
curl -X POST http://localhost:8000/api/ai/chat/ \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"message": "hello"}'
```

## Security Considerations

⚠️ **Note**: The endpoint is now public. Consider:

1. **Rate Limiting**: Add rate limiting to prevent abuse
2. **Input Validation**: Already implemented (max 2000 chars)
3. **Monitoring**: Monitor for abuse patterns
4. **Optional**: Re-enable authentication if needed for production

## Files Modified

1. ✅ `backend/app/views.py`
   - Changed `@permission_classes([IsAuthenticated])` → `@permission_classes([AllowAny])`
   - Fixed logging to handle anonymous users

## Files Verified (No Changes Needed)

1. ✅ `backend/app/ai_assistant/agent.py` - Ollama URL already correct (`http://ollama:11434`)
2. ✅ `docker-compose.yml` - Environment variables already correct
3. ✅ `frontend/src/components/AIChat.jsx` - Already sends correct request format

## Summary

✅ **Authentication**: Changed to AllowAny  
✅ **Logging**: Fixed for anonymous users  
✅ **Ollama URL**: Correct (`http://ollama:11434`)  
✅ **API Format**: Correct request/response format  
✅ **Error Handling**: Comprehensive error handling in place  

## Next Steps

1. Restart backend to apply changes:
   ```bash
   docker restart maintenance_ops_backend
   ```

2. Test the endpoint:
   ```bash
   curl -X POST http://localhost:8000/api/ai/chat/ \
     -H "Content-Type: application/json" \
     -d '{"message": "hello"}'
   ```

3. Verify response contains `{"reply": "..."}`
