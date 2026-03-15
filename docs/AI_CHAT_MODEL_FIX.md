# AI Chat Model Fix - phi3:mini Integration

## Problem Identified

The AI Chat Box was not responding correctly because:
- Backend default model was `mistral:7b-instruct` but installed model is `phi3:mini`
- Model mismatch caused API calls to fail

## Solution

### 1. Fixed Default Model

**File**: `backend/app/ai_assistant/agent.py`

**Change**:
```python
# Before
OLLAMA_MODEL = os.getenv('OLLAMA_MODEL', 'mistral:7b-instruct')

# After
OLLAMA_MODEL = os.getenv('OLLAMA_MODEL', 'phi3:mini')  # Default to phi3:mini (matches docker-compose.yml)
```

**Result**: Now defaults to `phi3:mini` which matches the model installed in Docker.

### 2. Verified Ollama API Integration

**Endpoint**: `POST http://ollama:11434/api/generate`

**Payload Format** (already correct):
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

**Location**: `backend/app/ai_assistant/agent.py` - `_call_ollama()` method

### 3. Verified Django API Endpoint

**Endpoint**: `POST /api/ai/chat/`

**Request**:
```json
{
  "message": "user question"
}
```

**Response**:
```json
{
  "reply": "AI response text"
}
```

**Location**: `backend/app/views.py` - `ai_chat()` function

**Features**:
- ✅ Input validation (message required, max 2000 chars)
- ✅ Error handling (never crashes Django)
- ✅ Fallback message: "AI assistant is temporarily unavailable."
- ✅ Comprehensive logging with `[AI]` prefix
- ✅ Lazy import (doesn't block startup)

### 4. Verified Frontend Integration

**File**: `frontend/src/components/AIChat.jsx`

**API Call**:
```javascript
api.post('/ai/chat/', {
  message: messageToSend
})
```

**Response Handling**:
```javascript
const reply = response.data?.reply || response.data?.answer || response.data?.message || FALLBACK_MESSAGE
```

**Features**:
- ✅ Sends POST to `/api/ai/chat/`
- ✅ Sends JSON `{message: text}`
- ✅ Displays `reply` from response
- ✅ Handles API failures gracefully
- ✅ Timeout: 90 seconds
- ✅ Retry logic: 2 retries with 1s delay

### 5. Verified Docker Networking

**File**: `docker-compose.yml`

**Configuration**:
```yaml
backend:
  environment:
    OLLAMA_BASE_URL: http://ollama:11434
    OLLAMA_MODEL: phi3:mini
  networks:
    - maintenance_net

ollama:
  container_name: maintenance_ops_ollama
  networks:
    - maintenance_net
```

**Network**: Both services are on `maintenance_net` bridge network, so `http://ollama:11434` is accessible from backend.

### 6. Logging

All AI-related logs use `[AI]` prefix for easy filtering:

```
[AI] AI chat request from user {username} - Message length: {len} chars
[AI] Calling Ollama - Model: phi3:mini, Prompt length: {len} chars
[AI] Sending request to http://ollama:11434/api/generate with model phi3:mini
[AI] Ollama response received - Length: {len} chars
[AI] AI chat response sent successfully - Reply length: {len} chars
```

## Testing

### 1. Verify Model is Installed

```bash
docker exec maintenance_ops_ollama ollama list
```

Should show `phi3:mini` in the list.

### 2. Test Ollama API Directly

```bash
docker exec maintenance_ops_backend python -c "
import requests
import json
response = requests.post(
    'http://ollama:11434/api/generate',
    json={
        'model': 'phi3:mini',
        'prompt': 'Hello, test',
        'stream': False
    },
    timeout=30
)
print(json.dumps(response.json(), indent=2))
"
```

### 3. Test Django Endpoint

```bash
# Get auth token first (from login)
curl -X POST http://localhost:8000/api/ai/chat/ \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"message": "Thống kê công trình"}'
```

Expected response:
```json
{
  "reply": "AI response text..."
}
```

### 4. Test Frontend

1. Open browser: http://localhost:3000
2. Login
3. Click AI Chat button (bottom right)
4. Send message: "Thống kê công trình"
5. Verify response appears

## Configuration

### Environment Variables

**docker-compose.yml** (already set):
```yaml
backend:
  environment:
    OLLAMA_BASE_URL: http://ollama:11434
    OLLAMA_MODEL: phi3:mini
```

**Backend** (can override via env):
- `OLLAMA_BASE_URL`: Default `http://ollama:11434`
- `OLLAMA_MODEL`: Default `phi3:mini` (changed from `mistral:7b-instruct`)
- `OLLAMA_TIMEOUT`: Default `60` seconds
- `OLLAMA_RETRY_COUNT`: Default `2` retries
- `OLLAMA_RETRY_DELAY`: Default `1.0` second

## Files Modified

1. ✅ `backend/app/ai_assistant/agent.py`
   - Changed default model from `mistral:7b-instruct` to `phi3:mini`

## Files Verified (No Changes Needed)

1. ✅ `backend/app/views.py` - API endpoint correctly implemented
2. ✅ `backend/app/ai_assistant/agent.py` - Ollama API call correctly implemented
3. ✅ `frontend/src/components/AIChat.jsx` - Frontend correctly calls API
4. ✅ `docker-compose.yml` - Networking and environment variables correct

## Summary

✅ **Model Fixed**: Default changed to `phi3:mini`  
✅ **API Verified**: `/api/generate` endpoint correctly implemented  
✅ **Django Endpoint**: `/api/ai/chat/` correctly implemented  
✅ **Frontend**: Correctly calls API and handles responses  
✅ **Docker Networking**: Services on same network, accessible  
✅ **Error Handling**: Comprehensive error handling in place  
✅ **Logging**: All AI operations logged with `[AI]` prefix  

## Next Steps

1. Restart backend to apply changes:
   ```bash
   docker restart maintenance_ops_backend
   ```

2. Verify model is loaded:
   ```bash
   docker exec maintenance_ops_ollama ollama list
   ```

3. Test AI Chat from frontend

4. Monitor logs:
   ```bash
   docker logs maintenance_ops_backend -f | grep "\[AI\]"
   ```

## Troubleshooting

### Model Not Found

If you see `Model phi3:mini not found`:

```bash
# Pull the model
docker exec maintenance_ops_ollama ollama pull phi3:mini

# Verify
docker exec maintenance_ops_ollama ollama list
```

### Connection Error

If backend cannot connect to Ollama:

```bash
# Check Ollama is running
docker ps | findstr ollama

# Test connection from backend
docker exec maintenance_ops_backend curl http://ollama:11434/api/tags

# Check network
docker network inspect maintenance-ops_maintenance_net
```

### Timeout Issues

First request may take ~40s (model loading). Subsequent requests should be faster (~5-10s).

If timeouts persist:
1. Preload model: `docker exec maintenance_ops_ollama ollama run phi3:mini "test"`
2. Increase timeout: Set `OLLAMA_TIMEOUT=120` in docker-compose.yml
