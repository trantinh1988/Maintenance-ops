# AI Chat Ollama Integration Fix

## Vấn đề đã sửa

1. ✅ **Đổi từ `/api/chat` sang `/api/generate`** - Sử dụng endpoint phù hợp với non-streaming
2. ✅ **Disable streaming** - Set `"stream": false` trong payload
3. ✅ **Response format** - Trả về `{"answer": "text"}` cho frontend
4. ✅ **Logging đầy đủ** - Log request prompt, Ollama response, và errors
5. ✅ **Error handling** - Xử lý timeout và connection errors đúng cách

## Thay đổi trong code

### Backend (`backend/app/ai_assistant/agent.py`)

#### 1. Đổi endpoint
```python
# Trước: url = f"{self.base_url}/api/chat"
# Sau:   url = f"{self.base_url}/api/generate"
```

#### 2. Đổi format request
```python
# Trước: messages array
payload = {
    "model": self.model,
    "messages": messages,
    "stream": False
}

# Sau: prompt string
payload = {
    "model": self.model,
    "prompt": prompt,  # Converted from messages
    "stream": False,
    "options": {...}
}
```

#### 3. Đổi cách lấy response
```python
# Trước: result.get('message', {}).get('content', '')
# Sau:   result.get('response', '')
```

#### 4. Thêm logging
- Log request prompt (truncated)
- Log Ollama response (truncated)
- Log errors với chi tiết

### Backend (`backend/app/views.py`)

#### Response format
```python
# Success response
return Response({
    'answer': answer  # Only answer field
})

# Error response
return Response({
    'answer': error_message,  # User-friendly message
    'error': error_type       # Error type for debugging
}, status=500)
```

### Frontend (`frontend/src/components/AIChat.jsx`)

#### Cải thiện error handling
- Xử lý cả `answer` và `error` từ response
- Hiển thị `answer` nếu có (ngay cả khi có error)
- Chỉ hiển thị error notification nếu không có answer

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
  "answer": "AI response text"
}
```

### Response (Error)
```json
{
  "answer": "User-friendly error message",
  "error": "error_type"
}
```

Status Code: 500

## Ollama API Call

### Endpoint
```
POST http://ollama:11434/api/generate
```

### Payload
```json
{
  "model": "phi3:mini",
  "prompt": "System: ...\n\nUser: ...",
  "stream": false,
  "options": {
    "num_predict": 300,
    "temperature": 0.7,
    "top_p": 0.9
  }
}
```

### Response
```json
{
  "model": "phi3:mini",
  "created_at": "2026-03-14T...",
  "response": "AI generated text",
  "done": true,
  "context": [...],
  "total_duration": ...,
  "load_duration": ...,
  "prompt_eval_count": ...,
  "prompt_eval_duration": ...,
  "eval_count": ...,
  "eval_duration": ...
}
```

## Logging

### Request Logging
```
[AI] Calling Ollama - Model: phi3:mini, Prompt length: 1234 chars, Preview: System: ...
[AI] Sending request to http://ollama:11434/api/generate with model phi3:mini
```

### Response Logging
```
[AI] Ollama response status: 200
[AI] Ollama response received - Length: 567 chars, Preview: Dựa trên dữ liệu...
```

### Error Logging
```
[AI] Cannot connect to Ollama at http://ollama:11434. Is Ollama running? Error: ...
[AI] Ollama request timeout after 120s. Model: phi3:mini, URL: ...
[AI] Model phi3:mini not found. Please pull it: ollama pull phi3:mini
```

## Testing

### Test từ command line
```bash
# Test Ollama API trực tiếp
curl -X POST http://localhost:11434/api/generate \
  -H "Content-Type: application/json" \
  -d '{
    "model": "phi3:mini",
    "prompt": "Hello, test",
    "stream": false
  }'

# Test Django endpoint
curl -X POST http://localhost:8000/api/ai/chat/ \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"message": "Thống kê công trình"}'
```

### Test từ browser
1. Mở http://localhost:3000
2. Đăng nhập
3. Click AI Chat button
4. Gửi message: "Thống kê công trình"
5. Kiểm tra response trong Network tab (F12)

## Troubleshooting

### Nếu vẫn lỗi "Cannot connect"

1. **Kiểm tra Ollama đang chạy:**
   ```bash
   docker ps | findstr ollama
   ```

2. **Kiểm tra logs:**
   ```bash
   docker logs maintenance_ops_backend --tail 100 | findstr /i "\[AI\]"
   ```

3. **Test kết nối:**
   ```bash
   docker exec maintenance_ops_backend python -c "import requests; r = requests.post('http://ollama:11434/api/generate', json={'model': 'phi3:mini', 'prompt': 'test', 'stream': False}, timeout=10); print(r.json())"
   ```

### Nếu response trống

1. **Kiểm tra model:**
   ```bash
   docker exec maintenance_ops_ollama ollama list
   ```

2. **Kiểm tra logs để xem response từ Ollama:**
   ```bash
   docker logs maintenance_ops_backend | findstr /i "Ollama response"
   ```

## Performance

- **First request**: ~40s (model loading)
- **Subsequent requests**: ~5-10s
- **Timeout**: 120s (đủ cho model load)

## Security

- ✅ Chỉ authenticated users mới có thể sử dụng
- ✅ Logs không chứa sensitive data (truncated)
- ✅ Không có raw SQL (chỉ Django ORM)
- ✅ Read-only access (không modify data)
