# Fix lỗi 404 Not Found - vite.svg

## Vấn đề
```
vite.svg:1  GET https://maintenance-ops.dlez.cloud/vite.svg 404 (Not Found)
```

## Nguyên nhân
File `vite.svg` được reference trong `index.html` nhưng không tồn tại trong source code:
- `frontend/index.html` line 5: `<link rel="icon" type="image/svg+xml" href="/vite.svg" />`
- File này bị thiếu trong `frontend/public/` folder

## Giải pháp đã áp dụng

### ✅ 1. Tạo file vite.svg

**File mới: `frontend/public/vite.svg`**

Đã tạo một SVG icon đơn giản cho Maintenance Ops Platform:
```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none">
  <rect width="32" height="32" rx="4" fill="#4F46E5"/>
  <path d="M16 8v12M12 16l4 4 4-4" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="10" y="22" width="12" height="2" rx="1" fill="white"/>
</svg>
```

Icon design:
- Màu nền: Indigo (#4F46E5) - màu chủ đạo của hệ thống
- Icon: Mũi tên xuống + thanh ngang (biểu tượng maintenance/tools)
- Màu icon: Trắng
- Kích thước: 32x32px

### ✅ 2. Vite auto-copy public folder

Vite tự động copy tất cả files trong `public/` vào `dist/` khi build:
- Không cần config thêm
- File `vite.svg` sẽ có sẵn tại `/vite.svg` sau khi build

## Cách deploy

### Bước 1: Rebuild frontend container

```bash
cd "d:\New folder\Maintenance-ops"

# Build lại frontend (build mới sẽ include vite.svg)
docker-compose build frontend

# Start lại frontend
docker-compose up -d frontend
```

### Bước 2: Verify

1. Check file có trong dist không:
```bash
docker exec maintenance_ops_frontend ls -la /usr/share/nginx/html/vite.svg
```

Nên thấy output:
```
-rw-r--r--    1 root     root           XXX Jan 12 15:30 /usr/share/nginx/html/vite.svg
```

2. Check trên browser:
- Mở https://maintenance-ops.dlez.cloud/vite.svg
- Nên thấy icon SVG
- Không còn 404 error

3. Check favicon trên tab browser:
- Refresh trang web
- Tab browser nên hiển thị icon mới (indigo background với icon trắng)

## Troubleshooting

### ❌ Vẫn thấy 404 sau rebuild

**Nguyên nhân:** Browser cache hoặc build chưa hoàn tất

**Cách fix:**
1. Hard refresh browser: `Ctrl + Shift + R` (Chrome) hoặc `Ctrl + F5` (Firefox)
2. Clear browser cache: `Ctrl + Shift + Delete`
3. Check container logs:
```bash
docker-compose logs frontend | findstr "vite.svg"
```

### ❌ Icon không hiển thị đúng

**Nguyên nhân:** SVG file bị lỗi hoặc không load được

**Cách fix:**
1. Check file content:
```bash
docker exec maintenance_ops_frontend cat /usr/share/nginx/html/vite.svg
```

2. Verify SVG syntax - file phải bắt đầu với `<svg xmlns=...>`

3. Test trực tiếp: Mở `https://maintenance-ops.dlez.cloud/vite.svg` trên browser

### ✅ Thay đổi icon (tùy chọn)

Nếu muốn dùng icon khác:

1. Replace file `frontend/public/vite.svg` với SVG mới
2. Rebuild frontend:
```bash
docker-compose build frontend
docker-compose up -d frontend
```

3. Clear browser cache và refresh

## Alternative: Dùng favicon.ico

Nếu muốn dùng `.ico` file thay vì SVG:

1. Tạo file `frontend/public/favicon.ico`
2. Update `frontend/index.html`:
```html
<link rel="icon" type="image/x-icon" href="/favicon.ico" />
```
3. Rebuild frontend

**Lưu ý:** 
- `.svg` linh hoạt hơn (scale tốt, nhỏ gọn)
- `.ico` tương thích với browser cũ hơn

## Files đã thay đổi

- ✅ `frontend/public/vite.svg` (NEW) - SVG icon file
- ✅ `frontend/index.html` (đã có reference sẵn, không cần sửa)

## Expected Result

Sau khi deploy:
- ✅ Không còn lỗi 404 cho `/vite.svg`
- ✅ Favicon hiển thị đúng trên browser tab
- ✅ Console không còn error về missing icon

---

**Date**: 2026-02-12  
**Status**: ✅ READY TO DEPLOY  
**Impact**: Low - chỉ ảnh hưởng visual (favicon), không ảnh hưởng chức năng
