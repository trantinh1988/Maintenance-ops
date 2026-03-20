# Fix lỗi 502 Bad Gateway - Công việc thi công

## Vấn đề

```
[ConstructionWork] Error response: 502 Bad Gateway
```

Khi chỉnh sửa công việc thi công:
1. Vào trang **Công việc thi công** (`/assignments/construction`)
2. Click "Chỉnh sửa" một công việc
3. Thay đổi thông tin
4. Click "OK" để lưu
5. ❌ **Lỗi 502 Bad Gateway**

---

## Nguyên nhân

### Endpoint chưa có timeout config

Frontend gọi API:
```javascript
// ConstructionWork.jsx line 320
await api.put(`/construction-works/${editingWork.id}/`, updateData)
```

Endpoint: `PUT /api/construction-works/{id}/`

**Vấn đề trong nginx:**
- ❌ Endpoint `/api/construction-works/` **CHƯA có trong nginx config**
- ❌ Sử dụng timeout mặc định **60s**
- ❌ Backend `ConstructionWorkViewSet.update()` xử lý phức tạp:
  - Parse và validate data
  - Handle multiple employee assignments
  - Update JSONField employee_ids
  - Create/update ConstructionWorkAssignment records
  - Có thể mất > 60s với nhiều employees

**Kết quả:**
- Request timeout → Nginx báo 502 Bad Gateway
- Data có thể được lưu một phần (đã update nhưng response không về)
- User experience rất tệ (không biết thành công hay thất bại)

---

## Giải pháp đã áp dụng

### ✅ Thêm timeout config cho `/api/construction-works/`

**File: `nginx/default.conf`**

```nginx
# Timeout dài hơn cho construction-works update (PATCH/PUT/POST)
location ~ ^/api/construction-works/ {
    proxy_pass http://backend:8000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Port $server_port;
    
    # Timeout 90s cho construction works create/update
    proxy_connect_timeout 90s;
    proxy_send_timeout 90s;
    proxy_read_timeout 90s;
    
    # Error handling
    proxy_next_upstream error timeout http_502 http_503 http_504;
    proxy_next_upstream_tries 2;
}
```

**Cải thiện:**
- ✅ **Timeout 90s** (từ 60s default) - Đủ cho operations phức tạp
- ✅ **Error handling** - Retry 2 lần nếu backend busy
- ✅ **Proper headers** - Forward client info đến backend
- ✅ **Support tất cả HTTP methods** - GET, POST, PUT, PATCH, DELETE

---

## Cách Deploy

### Quick Deploy

```bash
cd "d:\New folder\Maintenance-ops"

# Restart nginx để áp dụng config mới
docker-compose restart nginx

# Verify
docker-compose logs nginx --tail=20
```

**Thời gian:** ~30 giây (chỉ restart nginx)

### Full Deploy (nếu cần)

```bash
cd "d:\New folder\Maintenance-ops"

# Stop containers
docker-compose down

# Rebuild nginx
docker-compose build nginx

# Start lại
docker-compose up -d

# Verify
docker-compose ps
```

**Thời gian:** ~2-3 phút

---

## Testing

### Bước 1: Test trên browser

1. Mở https://maintenance-ops.dlez.cloud
2. Đăng nhập
3. Vào trang **Công việc thi công** (`/assignments/construction`)
4. Click "Chỉnh sửa" một công việc có nhiều nhân viên
5. Thay đổi thông tin (ví dụ: thêm/bớt nhân viên)
6. Click "OK"

**Expected:**
- ✅ Request hoàn thành (không còn 502)
- ✅ Message "Đã cập nhật công việc thi công thành công"
- ✅ Data được lưu đúng
- ✅ Browser console clean (no errors)

### Bước 2: Test với nhiều employees

1. Edit công việc có 5-10 nhân viên
2. Thêm thêm 3-5 nhân viên nữa
3. Click "OK"

**Expected:**
- ✅ Request complete < 90s
- ✅ Tất cả nhân viên được lưu
- ✅ No 502 error

### Bước 3: Check backend logs

```bash
docker-compose logs backend --tail=50 | findstr "construction-works"
```

**Expected:**
```
INFO "PUT /api/construction-works/123/ HTTP/1.1" 200
```

(Không còn timeout hoặc 502)

### Bước 4: Check nginx logs

```bash
docker-compose logs nginx --tail=50 | findstr "construction-works"
```

**Expected:**
```
"PUT /api/construction-works/123/ HTTP/1.1" 200 ... "0.XXX"
```

Response time < 90s

---

## Troubleshooting

### ❌ Vẫn thấy 502 sau restart nginx

**Debug steps:**

1. **Check nginx config syntax:**
```bash
docker-compose exec nginx nginx -t
# Expected: syntax is ok, test is successful
```

2. **Check nginx có apply config mới chưa:**
```bash
docker-compose exec nginx cat /etc/nginx/conf.d/default.conf | grep -A 10 "construction-works"
```

Phải thấy location block mới.

3. **Restart lại nginx:**
```bash
docker-compose restart nginx
docker-compose logs nginx --tail=20
```

4. **Check backend có running không:**
```bash
docker-compose ps backend
# Must be: Up (healthy)
```

5. **Test request timing:**
```bash
# Trong browser DevTools > Network tab
# Check timing của request PUT /api/construction-works/{id}/
# - Waiting time: < 90s
# - Response time: < 10s (ideal)
```

### ❌ Request vẫn mất > 90s

**Possible causes:**
1. Quá nhiều employees (> 50)
2. Database slow
3. Backend code inefficient

**Short-term fix:**
```nginx
# Tăng timeout lên 180s (3 phút)
proxy_connect_timeout 180s;
proxy_send_timeout 180s;
proxy_read_timeout 180s;
```

**Long-term fix:**
- Optimize `ConstructionWorkViewSet.update()` method
- Add database indexes
- Use bulk operations cho assignments
- Background tasks (Celery)

### ✅ Verify nginx config applied

```bash
# Check location blocks
docker-compose exec nginx nginx -T | grep -A 15 "construction-works"

# Should see:
# location ~ ^/api/construction-works/ {
#     proxy_pass http://backend:8000;
#     ...
#     proxy_read_timeout 90s;
# }
```

---

## Related Endpoints

Endpoint này cũng handle:

**GET /api/construction-works/**
- List tất cả công việc thi công
- Có filtering, search
- Timeout 90s đủ cho queries lớn

**POST /api/construction-works/**
- Tạo công việc thi công mới
- Với nhiều employees
- Timeout 90s đủ

**DELETE /api/construction-works/{id}/**
- Xóa công việc
- Cascade delete assignments
- Timeout 90s đủ

---

## Backend Code Reference

**ViewSet:** `ConstructionWorkViewSet`  
**File:** `backend/app/views.py` line 5285

**Update method operations:**
1. Get instance
2. Parse request data
3. Handle `employee_ids` (string/list conversion)
4. Update instance fields
5. Delete old assignments
6. Create new assignments
7. Update JSONField `employee_ids`
8. Update backward compatibility field `employee`
9. Return response

**Potential slow operations:**
- Multiple assignments create/delete (if many employees)
- JSONField serialization
- Database transactions

---

## Expected Results

### ✅ Sau khi fix thành công:

**1. CRUD operations work:**
- ✅ Create construction work: Success
- ✅ Read/list construction works: Success
- ✅ Update construction work: Success (không còn 502)
- ✅ Delete construction work: Success

**2. Performance:**
- ✅ Update with 5 employees: < 5s
- ✅ Update with 10 employees: < 10s
- ✅ Update with 20 employees: < 30s
- ✅ Max timeout: 90s (enough for most cases)

**3. User experience:**
- ✅ No 502 errors
- ✅ Clear success/error messages
- ✅ Data saved correctly
- ✅ UI responsive

**4. Logs clean:**
```bash
docker-compose logs nginx | grep "502.*construction-works"
# Should return empty (no 502 errors)
```

---

## Files Changed

| File | Changes | Purpose |
|------|---------|---------|
| `nginx/default.conf` | ✅ Added `/api/construction-works/` location | Fix 502 timeout |

---

## Impact Assessment

### Before Fix:
- ❌ Cannot update construction works
- ❌ 502 errors frustrate users
- ❌ Data may be partially saved
- ❌ Console full of errors

### After Fix:
- ✅ Update works smoothly
- ✅ No 502 errors
- ✅ Data saved correctly
- ✅ Clean console
- ✅ Better user experience

### Performance:
```
Default timeout: 60s
New timeout: 90s
Increase: +50% time allowance
Retry: 2 attempts on error
```

---

## Testing Checklist

After deployment:

- [ ] Nginx restarted successfully
- [ ] Config syntax valid: `nginx -t` passes
- [ ] Can create new construction work
- [ ] Can edit construction work (no 502)
- [ ] Can delete construction work
- [ ] Works with 1 employee
- [ ] Works with 10+ employees
- [ ] Request completes < 90s
- [ ] Success message displays
- [ ] Data saved correctly
- [ ] Browser console clean

---

## Related Fixes

This fix is part of a series:

1. ✅ [FIX_502_HUONG_DAN.md](FIX_502_HUONG_DAN.md) - `/api/personnel/tasks/`
2. ✅ [FIX_502_FRONTEND_ROUTING.md](FIX_502_FRONTEND_ROUTING.md) - Frontend routes
3. ✅ [FIX_502_MEDIA_404_FAVICON.md](FIX_502_MEDIA_404_FAVICON.md) - Media files & favicon
4. ✅ **[FIX_502_CONSTRUCTION_WORK.md](FIX_502_CONSTRUCTION_WORK.md)** - Construction works (THIS)

All share similar pattern: **Add proper timeouts & error handling in nginx**

---

**Date**: 2026-02-12  
**Priority**: HIGH (blocks construction work management)  
**Status**: ✅ READY TO DEPLOY  
**Estimated Deploy Time**: 30 seconds (nginx restart only)  
**Downtime**: None (graceful restart)
