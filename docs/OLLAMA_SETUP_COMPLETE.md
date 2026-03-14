# Ollama Setup - Hoàn thành ✅

## Model đã được tải

✅ **phi3:mini** - Model nhẹ, tối ưu cho CPU (~2GB RAM)

## Cấu hình đã cập nhật

Backend đã được cấu hình để sử dụng:
- **OLLAMA_BASE_URL**: `http://ollama:11434`
- **OLLAMA_MODEL**: `phi3:mini`

## Kiểm tra

Sau khi restart backend, AI Chat sẽ hoạt động. Để kiểm tra:

1. Mở browser và truy cập http://localhost:3000
2. Đăng nhập vào hệ thống
3. Click vào AI Chat button (góc dưới bên phải)
4. Thử hỏi: "Thống kê công trình"

## Nếu muốn sử dụng Mistral 7B

Nếu muốn sử dụng model chất lượng cao hơn (cần ~4GB RAM):

```bash
# Tải model
docker exec maintenance_ops_ollama ollama pull mistral:7b-instruct

# Cập nhật docker-compose.yml
# Thay đổi OLLAMA_MODEL từ phi3:mini thành mistral:7b-instruct

# Restart backend
docker-compose restart backend
```

## Troubleshooting

Nếu vẫn gặp lỗi "Ollama connection failed":

1. Kiểm tra Ollama đang chạy:
   ```bash
   docker-compose ps ollama
   ```

2. Kiểm tra model đã được tải:
   ```bash
   docker exec maintenance_ops_ollama ollama list
   ```

3. Kiểm tra logs backend:
   ```bash
   docker-compose logs backend | grep -i ollama
   ```

4. Test kết nối từ backend:
   ```bash
   docker exec maintenance_ops_backend python -c "import requests; print(requests.get('http://ollama:11434/api/tags').json())"
   ```

## Tài nguyên sử dụng

- **phi3:mini**: ~2GB RAM
- **mistral:7b-instruct**: ~4GB RAM
