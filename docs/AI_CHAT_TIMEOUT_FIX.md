# AI Chat Box Timeout Fix

## Problem

The first request to Ollama takes longer because the model must load into memory (~40-60 seconds for phi3:mini). The previous timeout of 60 seconds was too short, causing requests to timeout before the model finished loading.

## Solution

### Increased Timeout to 120 Seconds

**File**: `backend/app/ai_assistant/agent.py`

**Change**:
```python
# Before
OLLAMA_TIMEOUT = int(os.getenv('OLLAMA_TIMEOUT', '60'))  # 60 seconds default

# After
OLLAMA_TIMEOUT = int(os.getenv('OLLAMA_TIMEOUT', '120'))  # 120 seconds default (was 60s)
```

**Reason**: 
- First request: ~40-60s (model loading into memory)
- Subsequent requests: ~5-10s (model already loaded)
- 120 seconds provides sufficient buffer for first request + processing time

## Implementation Details

### Ollama Request

**Location**: `backend/app/ai_assistant/agent.py` - `_call_ollama()` method

**Request**:
```python
response = requests.post(
    url,  # http://ollama:11434/api/generate
    json={
        "model": "phi3:mini",
        "prompt": prompt,
        "stream": False,
        "options": {
            "num_predict": 300,
            "temperature": 0.7,
            "top_p": 0.9,
        }
    },
    timeout=120  # Increased from 60 seconds
)
```

**Note**: The URL uses service name `ollama` (not container name `maintenance_ops_ollama`) as per Docker Compose networking standards. This is configured via `OLLAMA_BASE_URL` environment variable.

### Error Handling

The code already has comprehensive timeout error handling:

```python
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
```

**Features**:
- ✅ Catches `requests.exceptions.Timeout` exception
- ✅ Logs timeout with attempt number
- ✅ Retries up to `OLLAMA_RETRY_COUNT` times (default: 2)
- ✅ Returns error type for proper error message handling

### Retry Logic

With 2 retries and 120s timeout:
- **Attempt 1**: Up to 120s
- **Retry 1**: Wait 1s, then up to 120s
- **Retry 2**: Wait 1s, then up to 120s
- **Total possible time**: ~363 seconds (3 attempts × 120s + 2 delays)

This ensures the first request has enough time to load the model.

## Configuration

### Environment Variable

You can override the timeout via environment variable:

**docker-compose.yml**:
```yaml
backend:
  environment:
    OLLAMA_TIMEOUT: 120  # Optional - 120 is now the default
```

**Or via .env file**:
```env
OLLAMA_TIMEOUT=120
```

### Current Defaults

- `OLLAMA_TIMEOUT`: 120 seconds (increased from 60s)
- `OLLAMA_RETRY_COUNT`: 2 retries
- `OLLAMA_RETRY_DELAY`: 1 second between retries

## Performance Expectations

### First Request (Model Not Loaded)
- **Time**: ~40-60 seconds
- **Breakdown**:
  - Model loading: ~30-50s
  - API processing: ~5-10s
  - Network overhead: ~1-2s

### Subsequent Requests (Model Loaded)
- **Time**: ~5-10 seconds
- **Breakdown**:
  - API processing: ~3-8s
  - Network overhead: ~1-2s

### With Retries
- If first attempt times out, retries will be attempted
- Each retry has full 120s timeout
- Total possible wait: ~363s (unlikely, but possible)

## Testing

### Test First Request (Model Loading)

1. Stop Ollama container to unload model:
   ```bash
   docker stop maintenance_ops_ollama
   docker start maintenance_ops_ollama
   ```

2. Wait for Ollama to start (~10 seconds)

3. Send AI chat request:
   ```bash
   curl -X POST http://localhost:8000/api/ai/chat/ \
     -H "Content-Type: application/json" \
     -d '{"message": "hello"}'
   ```

4. Expected: Response within 60-120 seconds (model loading + processing)

### Test Subsequent Requests

1. Send another request immediately:
   ```bash
   curl -X POST http://localhost:8000/api/ai/chat/ \
     -H "Content-Type: application/json" \
     -d '{"message": "hello again"}'
   ```

2. Expected: Response within 5-10 seconds (model already loaded)

### Monitor Logs

```bash
docker logs maintenance_ops_backend -f | grep "\[AI\]"
```

Look for:
- `[AI] Calling Ollama - Model: phi3:mini...`
- `[AI] Ollama response received - Length: ...`
- `[AI] Ollama request timeout...` (should not appear with 120s timeout)

## Troubleshooting

### Still Getting Timeouts

If you still experience timeouts after increasing to 120s:

1. **Check Ollama is running**:
   ```bash
   docker ps | findstr ollama
   ```

2. **Check Ollama logs**:
   ```bash
   docker logs maintenance_ops_ollama --tail 50
   ```

3. **Test Ollama directly**:
   ```bash
   docker exec maintenance_ops_ollama ollama run phi3:mini "test"
   ```

4. **Increase timeout further** (if needed):
   ```yaml
   # docker-compose.yml
   backend:
     environment:
       OLLAMA_TIMEOUT: 180  # 3 minutes
   ```

5. **Preload model** (recommended for production):
   ```bash
   docker exec maintenance_ops_ollama ollama run phi3:mini "test"
   ```
   This loads the model into memory, making first user request faster.

### Model Loading Takes Too Long

If model loading consistently takes > 120s:

1. **Check system resources**:
   - RAM: phi3:mini needs ~2GB
   - CPU: Model loading is CPU-intensive
   - Disk: Check disk I/O

2. **Consider preloading**:
   - Add to startup script
   - Or use healthcheck to preload

3. **Increase timeout**:
   - Set `OLLAMA_TIMEOUT=180` or higher

## Files Modified

1. ✅ `backend/app/ai_assistant/agent.py`
   - Changed default timeout from 60s to 120s
   - Added comment explaining the increase

## Files Verified (No Changes Needed)

1. ✅ `backend/app/ai_assistant/agent.py` - Error handling already comprehensive
2. ✅ `backend/app/views.py` - API endpoint correctly returns AI response
3. ✅ `docker-compose.yml` - Environment variables can override timeout

## Summary

✅ **Timeout**: Increased from 60s to 120s  
✅ **Error Handling**: Comprehensive timeout exception handling  
✅ **Retry Logic**: 2 retries with 1s delay  
✅ **Logging**: Detailed timeout logging  
✅ **Configuration**: Can override via environment variable  

## Next Steps

1. Restart backend to apply changes:
   ```bash
   docker restart maintenance_ops_backend
   ```

2. Test first request (should complete within 120s)

3. Monitor logs for timeout issues

4. Consider preloading model for production:
   ```bash
   docker exec maintenance_ops_ollama ollama run phi3:mini "test"
   ```
