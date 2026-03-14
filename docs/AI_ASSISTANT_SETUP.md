# AI Assistant Setup Guide

## Tổng quan

Hệ thống Maintenance-ops đã được tích hợp với **Trợ lý AI nội bộ** sử dụng Ollama và mô hình local (CPU).

## Yêu cầu

- Docker và Docker Compose
- RAM tối thiểu: 4GB (khuyến nghị 8GB)
- Disk space: ~4GB cho model AI

## Cài đặt

### Bước 1: Khởi động hệ thống với Ollama

```bash
docker-compose up -d
```

### Bước 2: Tải mô hình AI

Sau khi Ollama container đã khởi động, bạn cần tải mô hình AI:

```bash
# Option 1: Mistral 7B (khuyến nghị, ~4GB RAM)
docker exec maintenance_ops_ollama ollama pull mistral:7b-instruct

# Option 2: Phi-3 Mini (nhẹ hơn, ~2GB RAM)
docker exec maintenance_ops_ollama ollama pull phi3:mini
```

**Lưu ý**: Lần đầu tải mô hình sẽ mất vài phút tùy vào tốc độ internet.

### Bước 3: Cấu hình mô hình (tùy chọn)

Nếu muốn sử dụng mô hình khác, chỉnh sửa biến môi trường trong `docker-compose.yml`:

```yaml
backend:
  environment:
    OLLAMA_MODEL: phi3:mini  # hoặc mistral:7b-instruct
    OLLAMA_BASE_URL: http://ollama:11434
```

Hoặc thêm vào file `.env` trong thư mục `backend/`:

```env
OLLAMA_MODEL=phi3:mini
OLLAMA_BASE_URL=http://ollama:11434
```

### Bước 4: Kiểm tra

1. Truy cập frontend: http://localhost:3000
2. Đăng nhập vào hệ thống
3. Click vào nút chat ở góc dưới bên phải
4. Thử hỏi: "Thống kê công trình theo model thiết bị"

## Sử dụng

### Truy cập AI Chat

- Click vào nút chat (icon tin nhắn) ở góc dưới bên phải màn hình
- Widget chat sẽ hiển thị

### Ví dụ câu hỏi

1. **Thống kê thiết bị:**
   - "Thống kê Công trình theo model thiết bị và đợt bảo trì gần nhất"
   - "Những công trình nào có nhiều thiết bị nhất"

2. **Bảo trì:**
   - "Công trình nào đã quá hạn bảo trì?"
   - "Lịch sử bảo trì của công trình X"

3. **Sự cố:**
   - "Top 10 Công trình có nhiều sự cố nhất"
   - "Thống kê sự cố theo mức độ ưu tiên"

4. **Báo cáo:**
   - "Tổng hợp báo cáo bảo trì"
   - "Phân công công việc hiện tại"

## Kiến trúc

### Backend

```
backend/app/ai_assistant/
├── __init__.py
├── agent.py          # AI Agent orchestration
├── tools.py          # Safe query tools (Django ORM)
├── prompts.py        # System prompts
└── schemas.py        # Data schemas
```

### Frontend

```
frontend/src/components/
├── AIChat.jsx        # Chat widget component
└── AIChat.css        # Styles
```

### API Endpoint

- **POST** `/api/ai/chat/`
- **Request**: `{"message": "user question"}`
- **Response**: `{"answer": "AI response", "tools_used": [...]}`
- **Authentication**: Required (JWT)

## Bảo mật

- ✅ Chỉ người dùng đã đăng nhập mới có thể sử dụng AI chat
- ✅ AI chỉ truy cập database qua Django ORM (không có raw SQL)
- ✅ Không có quyền ghi (chỉ đọc dữ liệu)
- ✅ Không truy cập internet
- ✅ Tất cả dữ liệu được xử lý local

## Tối ưu hiệu năng

### RAM Usage

- **Backend AI logic**: ~100MB
- **Ollama + Mistral 7B**: ~4GB RAM
- **Ollama + Phi-3 Mini**: ~2GB RAM
- **Tổng**: < 4.5GB với Mistral, < 2.5GB với Phi-3

### Tối ưu hóa

1. **Sử dụng Phi-3 Mini** nếu RAM hạn chế
2. **Giới hạn context length** (đã set: 2000 tokens)
3. **Giới hạn response tokens** (đã set: 300 tokens)
4. **Cache tool results** nếu cần (chưa implement)

## Troubleshooting

### Ollama không khởi động

```bash
# Kiểm tra logs
docker-compose logs ollama

# Khởi động lại
docker-compose restart ollama
```

### Model chưa được tải

```bash
# Kiểm tra models đã tải
docker exec maintenance_ops_ollama ollama list

# Tải lại model
docker exec maintenance_ops_ollama ollama pull mistral:7b-instruct
```

### AI không trả lời

1. Kiểm tra Ollama đang chạy:
   ```bash
   docker ps | grep ollama
   ```

2. Kiểm tra backend logs:
   ```bash
   docker-compose logs backend | grep -i "ai\|ollama"
   ```

3. Test Ollama API trực tiếp:
   ```bash
   curl http://localhost:11434/api/tags
   ```

### Lỗi kết nối từ backend

Nếu backend không kết nối được Ollama:

1. Kiểm tra network:
   ```bash
   docker network inspect maintenance-ops_maintenance_net
   ```

2. Test từ backend container:
   ```bash
   docker exec maintenance_ops_backend curl http://ollama:11434/api/tags
   ```

## Cấu hình nâng cao

### Thay đổi model

1. Tải model mới:
   ```bash
   docker exec maintenance_ops_ollama ollama pull <model-name>
   ```

2. Cập nhật biến môi trường trong `docker-compose.yml`:
   ```yaml
   backend:
     environment:
       OLLAMA_MODEL: <model-name>
   ```

3. Restart backend:
   ```bash
   docker-compose restart backend
   ```

### Chạy local (không Docker)

1. Cài đặt Ollama: https://ollama.ai
2. Tải model: `ollama pull mistral:7b-instruct`
3. Cập nhật `.env`:
   ```env
   OLLAMA_BASE_URL=http://localhost:11434
   OLLAMA_MODEL=mistral:7b-instruct
   ```

## Mở rộng

### Thêm tool mới

1. Tạo function trong `backend/app/ai_assistant/tools.py`
2. Thêm vào `TOOLS` registry
3. Cập nhật `_identify_intent()` trong `agent.py` nếu cần

### Tùy chỉnh prompt

Chỉnh sửa `SYSTEM_PROMPT` trong `backend/app/ai_assistant/prompts.py`

## Hỗ trợ

Nếu gặp vấn đề, vui lòng:
1. Kiểm tra logs: `docker-compose logs`
2. Xem troubleshooting section ở trên
3. Tạo issue trên repository
