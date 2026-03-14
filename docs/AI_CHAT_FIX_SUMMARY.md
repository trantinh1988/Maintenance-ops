# AI Chat - Tổng hợp các Fix

## ✅ Đã sửa

### 1. Timeout Issue
- **Vấn đề**: Model cần ~40s để load nhưng timeout chỉ 30s
- **Giải pháp**: Tăng timeout từ 30s → 60s
- **File**: `backend/app/ai_assistant/agent.py`

### 2. Model Configuration
- **Vấn đề**: Backend sử dụng model mặc định `mistral:7b-instruct` nhưng model đã tải là `phi3:mini`
- **Giải pháp**: Cập nhật `docker-compose.yml` với `OLLAMA_MODEL=phi3:mini`
- **File**: `docker-compose.yml`

### 3. Model Download
- **Vấn đề**: Model chưa được tải vào Ollama
- **Giải pháp**: Đã tải `phi3:mini` (2.2 GB)
- **Command**: `docker exec maintenance_ops_ollama ollama pull phi3:mini`

## 🔄 Cần làm

### Restart Backend
Sau khi sửa code, cần restart backend:

```bash
docker restart maintenance_ops_backend
```

Hoặc:

```bash
cd "c:\Users\Tran Tinh\Desktop\Maintenance-ops"
docker-compose restart backend
```

## ⚠️ Lưu ý

1. **Lần đầu tiên** gọi AI chat sẽ mất ~40 giây (model load vào memory)
2. **Các lần sau** sẽ nhanh hơn (~5-10 giây)
3. Nếu vẫn timeout, có thể cần:
   - Tăng timeout lên 90s hoặc 120s
   - Preload model khi khởi động Ollama
   - Kiểm tra RAM (cần ~2GB cho phi3:mini)

## 🧪 Test

Sau khi restart backend:

1. Mở browser: http://localhost:3000
2. Đăng nhập
3. Click AI Chat button
4. Thử hỏi: "Thống kê công trình"
5. Đợi ~40 giây lần đầu tiên

## 📊 Resource Usage

- **phi3:mini**: ~2GB RAM
- **Response time**: 
  - First call: ~40s (load model)
  - Subsequent calls: ~5-10s
