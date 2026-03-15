# Ollama Docker Configuration Fix

## Vấn đề

Container `maintenance_ops_ollama` liên tục restart với lỗi:
```
Error: unknown command "sh" for "ollama"
```

## Nguyên nhân

Docker-compose.yml có cấu hình `command:` không hợp lệ:
```yaml
command: >
  sh -c "
    ollama serve &
    sleep 10 &&
    ollama run phi3:mini 'test' || true &&
    wait
  "
```

Image `ollama/ollama:latest` đã tự động chạy `ollama serve` khi khởi động, không cần command tùy chỉnh.

## Giải pháp đã áp dụng

✅ **Đã xóa `command:` field** - Để image sử dụng default command
✅ **Đổi `restart: always` → `restart: unless-stopped`** - Theo best practice
✅ **Giữ nguyên volumes và networks** - Đảm bảo tương thích

## Cấu hình mới

```yaml
ollama:
  image: ollama/ollama:latest
  container_name: maintenance_ops_ollama
  restart: unless-stopped
  ports:
    - "11434:11434"
  volumes:
    - ollama_data:/root/.ollama
  networks:
    - maintenance_net
```

## Áp dụng

1. **Stop container hiện tại:**
   ```bash
   docker stop maintenance_ops_ollama
   docker rm maintenance_ops_ollama
   ```

2. **Start lại với cấu hình mới:**
   ```bash
   docker-compose up -d ollama
   ```

3. **Kiểm tra:**
   ```bash
   docker ps | findstr ollama
   docker logs maintenance_ops_ollama --tail 20
   ```

## Preload Model (Tùy chọn)

Nếu muốn preload model để tăng tốc response lần đầu, chạy thủ công sau khi Ollama đã start:

```bash
# Đợi Ollama khởi động xong (~10 giây)
docker exec maintenance_ops_ollama ollama run phi3:mini "test"
```

Hoặc sử dụng script:
```bash
preload_ollama_model.bat
```

## Kiểm tra hoạt động

1. **Kiểm tra container đang chạy:**
   ```bash
   docker ps | findstr ollama
   ```

2. **Kiểm tra API:**
   ```bash
   curl http://localhost:11434/api/tags
   ```

3. **Kiểm tra từ backend:**
   ```bash
   docker exec maintenance_ops_backend python -c "import requests; print(requests.get('http://ollama:11434/api/tags').json())"
   ```

## Lưu ý

- Ollama sẽ tự động start server khi container khởi động
- Model sẽ được load vào memory khi có request đầu tiên
- Nếu muốn preload, chạy thủ công sau khi container đã start xong
