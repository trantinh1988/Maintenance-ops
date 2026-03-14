# AI Chat Widget - Troubleshooting

## Vấn đề: Không thấy AI Chat button xuất hiện

### Giải pháp 1: Rebuild Frontend

Nếu bạn đang chạy trong Docker, cần rebuild frontend container:

```bash
# Rebuild frontend
docker-compose build frontend

# Restart frontend
docker-compose restart frontend

# Hoặc rebuild và restart tất cả
docker-compose up -d --build frontend
```

### Giải pháp 2: Kiểm tra Browser Console

1. Mở Developer Tools (F12)
2. Vào tab Console
3. Kiểm tra có lỗi JavaScript nào không
4. Tìm kiếm "AIChat" hoặc "ai-chat" trong console

### Giải pháp 3: Kiểm tra Network Tab

1. Mở Developer Tools (F12)
2. Vào tab Network
3. Reload trang
4. Kiểm tra file `AIChat.jsx` hoặc `AIChat.css` có được load không

### Giải pháp 4: Kiểm tra Component được Render

Thêm console.log vào component để debug:

```jsx
// Trong AIChat.jsx, thêm vào đầu component:
useEffect(() => {
  console.log('AIChat component mounted')
}, [])
```

### Giải pháp 5: Kiểm tra Import Path

Đảm bảo import path đúng trong `AppLayout.jsx`:

```jsx
import AIChat from '../AIChat'
```

Và component được render:

```jsx
<AIChat />
```

### Giải pháp 6: Kiểm tra CSS

Đảm bảo file CSS được import:

```jsx
import './AIChat.css'
```

Và file `AIChat.css` tồn tại trong `frontend/src/components/`

### Giải pháp 7: Kiểm tra z-index

Component sử dụng `zIndex: 9999`. Nếu có element khác có z-index cao hơn, có thể bị che khuất.

Kiểm tra trong DevTools:
1. Right-click vào vị trí button (góc dưới bên phải)
2. Inspect element
3. Kiểm tra xem có element nào che khuất không

### Giải pháp 8: Clear Browser Cache

1. Hard refresh: Ctrl+Shift+R (Windows) hoặc Cmd+Shift+R (Mac)
2. Hoặc clear cache trong browser settings

### Giải pháp 9: Kiểm tra trong Development Mode

Nếu đang chạy local (không Docker):

```bash
cd frontend
npm install  # Đảm bảo dependencies được cài đặt
npm run dev  # Chạy development server
```

### Giải pháp 10: Kiểm tra File Structure

Đảm bảo các file sau tồn tại:

```
frontend/src/
├── components/
│   ├── AIChat.jsx      ✅ Phải có
│   ├── AIChat.css      ✅ Phải có
│   └── Layout/
│       └── AppLayout.jsx  ✅ Phải import AIChat
```

## Vị trí Button

AI Chat button sẽ xuất hiện ở:
- **Vị trí**: Góc dưới bên phải màn hình
- **Kích thước**: 56x56 pixels
- **Màu**: Gradient tím (#667eea đến #764ba2)
- **Icon**: MessageOutlined (icon tin nhắn)

## Test Component Render

Thêm vào `AppLayout.jsx` để test:

```jsx
// Thêm vào đầu component AppLayout
useEffect(() => {
  console.log('AppLayout rendered, AIChat should be visible')
}, [])
```

## Kiểm tra Logs

### Frontend Logs (Docker)

```bash
docker-compose logs frontend | grep -i "error\|warn\|ai"
```

### Backend Logs (Docker)

```bash
docker-compose logs backend | grep -i "ai\|chat"
```

## Force Rebuild

Nếu vẫn không thấy, thử force rebuild:

```bash
# Stop containers
docker-compose down

# Remove frontend image
docker rmi maintenance-ops_frontend

# Rebuild và start
docker-compose up -d --build
```

## Kiểm tra Production Build

Nếu đang chạy production build:

```bash
cd frontend
npm run build
```

Kiểm tra file `dist/index.html` có chứa AIChat không.

## Contact

Nếu vẫn không giải quyết được, vui lòng:
1. Chụp screenshot browser console
2. Chụp screenshot Network tab
3. Gửi logs từ `docker-compose logs frontend`
