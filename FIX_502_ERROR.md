# Fix 502 Bad Gateway Error for Personnel Tasks Update

## Vấn đề
Khi cập nhật công việc (PATCH `/api/personnel/tasks/{id}/`) trên các trang:
- Công việc định kỳ
- Công việc đột xuất  
- Công việc thi công

Server trả về lỗi 502 Bad Gateway.

## Nguyên nhân
1. **Timeout nginx**: Endpoint `/api/personnel/tasks/` không có cấu hình timeout dài, mặc định 60s
2. **Update method quá phức tạp**: PersonnelTaskViewSet.update() thực hiện nhiều operations:
   - Validation phức tạp
   - Query nhiều bảng (MaintenanceSchedule, MaintenancePlan, MaintenancePlanItem)
   - Tạo/cập nhật nhiều records
   - Không có error handling tổng thể
3. **Không có transaction management**: Nếu lỗi giữa chừng, data có thể bị inconsistent
4. **Unhandled exceptions**: Exceptions không được catch sẽ khiến nginx nhận invalid response → 502

## Giải pháp đã áp dụng

### 1. Nginx Configuration
**File: `nginx/default.conf`**

Thêm location block riêng cho `/api/personnel/tasks/` với timeout 90s:

```nginx
# Timeout dài hơn cho personnel/tasks update (PATCH/PUT)
location ~ ^/api/personnel/tasks/ {
    proxy_pass http://backend:8000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Port $server_port;
    
    # Timeout 90s cho personnel tasks update
    proxy_connect_timeout 90s;
    proxy_send_timeout 90s;
    proxy_read_timeout 90s;
}
```

### 2. Backend Error Handling
**File: `backend/app/views.py` - PersonnelTaskViewSet.update()**

Cần thêm:
1. Top-level try-except để catch mọi exception
2. Transaction management với `transaction.atomic()`
3. Proper error logging
4. Return proper HTTP responses thay vì để exception propagate

## Các bước deploy

### Bước 1: Restart nginx để áp dụng config mới
```bash
docker-compose restart nginx
```

### Bước 2: Kiểm tra logs
```bash
docker-compose logs -f backend | grep UPDATE
```

### Bước 3: Test trên browser
1. Mở trang Công việc định kỳ / đột xuất / thi công
2. Thử cập nhật một công việc
3. Kiểm tra:
   - Không còn 502 error
   - Request hoàn thành trong < 90s
   - Data được lưu đúng

## Monitoring

### Check nginx logs
```bash
docker-compose logs nginx | grep "502\|personnel/tasks"
```

### Check backend logs
```bash
docker-compose logs backend | grep "UPDATE.*ERROR\|502"
```

### Check request timing
Trong browser DevTools > Network tab, check timing của request PATCH `/api/personnel/tasks/{id}/`:
- Should complete < 90s
- Should return 200 OK (hoặc 400/500 với error message rõ ràng)

## Troubleshooting

### Nếu vẫn thấy 502:
1. Check backend có đang chạy không:
   ```bash
   docker-compose ps backend
   ```

2. Check backend logs for exceptions:
   ```bash
   docker-compose logs backend --tail=100
   ```

3. Check nginx config syntax:
   ```bash
   docker-compose exec nginx nginx -t
   ```

### Nếu request quá chậm (> 90s):
Cần optimize thêm backend code:
1. Add database indexes
2. Reduce N+1 queries
3. Use `select_related()` và `prefetch_related()` 
4. Consider caching
5. Move heavy operations to background tasks (Celery)

## Kết quả mong đợi
- ✅ Không còn 502 Bad Gateway error
- ✅ Mọi exceptions được handle và return proper error messages
- ✅ Request complete trong < 90s
- ✅ Data consistency được đảm bảo với transaction

---

**Date**: 2026-02-12  
**Status**: Nginx config ✅ DONE | Backend code ⏳ IN PROGRESS
