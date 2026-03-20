# Ollama Final Fix - Timeout Issue

## Vấn đề

Logs cho thấy: `ERROR Ollama request timeout`
- Timeout 60s vẫn chưa đủ
- Model cần ~40s để load lần đầu tiên

## Giải pháp đã áp dụng

### 1. Tăng Timeout lên 120s
- **File**: `backend/app/ai_assistant/agent.py`
- **Thay đổi**: `timeout=60` → `timeout=120`

### 2. Preload Model khi khởi động Ollama
- **File**: `docker-compose.yml`
- **Thay đổi**: Thêm command để preload model khi container start
- **Lợi ích**: Model sẽ được load sẵn vào memory, giảm thời gian response

## Cách áp dụng

### Option 1: Chỉ tăng timeout (Đã làm)
```bash
# Backend đã được restart với timeout mới
docker restart maintenance_ops_backend
```

### Option 2: Preload model (Cần restart Ollama)
```bash
# Restart Ollama để preload model
docker restart maintenance_ops_ollama

# Đợi ~30 giây để model được load
# Sau đó restart backend
docker restart maintenance_ops_backend
```

## Kiểm tra

1. Kiểm tra Ollama logs để xem model đã được preload:
   ```bash
   docker logs maintenance_ops_ollama --tail 50
   ```

2. Test AI Chat:
   - Mở browser: http://localhost:3000
   - Đăng nhập
   - Click AI Chat button
   - Thử hỏi: "Thống kê công trình"

## Nếu vẫn timeout

1. Kiểm tra RAM:
   ```bash
   docker stats maintenance_ops_ollama
   ```
   - Cần ~2GB RAM cho phi3:mini

2. Kiểm tra CPU:
   - Model chạy trên CPU nên cần CPU mạnh
   - Có thể cần tăng timeout lên 180s hoặc 240s

3. Preload model thủ công:
   ```bash
   docker exec maintenance_ops_ollama ollama run phi3:mini "test"
   ```

4. Kiểm tra logs chi tiết:
   ```bash
   docker logs maintenance_ops_backend --tail 100 | findstr /i "ollama timeout error"
   ```

## Tối ưu hóa

Nếu vẫn chậm, có thể:
1. Sử dụng model nhẹ hơn (nếu có)
2. Giảm `num_predict` trong agent.py
3. Sử dụng GPU nếu có (cần cấu hình thêm)
