# Ollama Timeout Fix

## Vấn đề

Model phi3:mini cần ~40 giây để load và xử lý lần đầu tiên, nhưng timeout ban đầu chỉ là 30 giây.

## Giải pháp đã áp dụng

✅ **Tăng timeout từ 30s lên 60s** trong `backend/app/ai_assistant/agent.py`

## Lưu ý

- **Lần đầu tiên** gọi AI chat sẽ mất ~40 giây (model cần load vào memory)
- **Các lần sau** sẽ nhanh hơn nhiều (~5-10 giây) vì model đã được load
- Nếu timeout vẫn xảy ra, có thể cần tăng thêm hoặc preload model

## Preload Model (Tùy chọn)

Để model luôn sẵn sàng trong memory, có thể preload:

```bash
# Preload model khi khởi động Ollama
docker exec maintenance_ops_ollama ollama run phi3:mini "test"
```

Hoặc thêm vào docker-compose.yml:

```yaml
ollama:
  command: >
    sh -c "
      ollama serve &
      sleep 5 &&
      ollama run phi3:mini 'test' &&
      wait
    "
```

## Kiểm tra

Sau khi restart backend, thử lại AI Chat. Nếu vẫn timeout, kiểm tra:

1. RAM có đủ không (cần ~2GB cho phi3:mini)
2. CPU có đủ mạnh không
3. Có thể cần tăng timeout lên 90s hoặc 120s
