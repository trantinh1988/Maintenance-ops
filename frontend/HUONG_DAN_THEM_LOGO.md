# Hướng dẫn thêm Logo vào Form Report

## Cách 1: Sử dụng Base64 (Khuyến nghị - Dễ nhất)

1. Convert logo của bạn sang Base64 tại: https://www.base64-image.de/
   - Upload file logo (PNG, JPG, SVG)
   - Copy chuỗi base64 được tạo ra

2. Mở file `frontend/src/pages/Reports.jsx`

3. Tìm dòng:
   ```javascript
   base64: '', // Thêm base64 string của logo vào đây
   ```

4. Thay thế bằng:
   ```javascript
   base64: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA...', // Base64 của logo
   ```

5. Logo sẽ tự động hiển thị trong PDF report!

## Cách 2: Sử dụng file logo từ thư mục assets

1. Đặt file logo vào thư mục `frontend/assets/img/logo.png` (hoặc .jpg, .svg)

2. Mở file `frontend/src/pages/Reports.jsx`

3. Import logo ở đầu file:
   ```javascript
   import logoImage from '../assets/img/logo.png'
   ```

4. Tìm dòng:
   ```javascript
   // path: logoImage,
   ```

5. Bỏ comment và sửa thành:
   ```javascript
   path: logoImage,
   ```

6. Xóa hoặc comment dòng base64:
   ```javascript
   // base64: '',
   ```

## Cách 3: Sử dụng logo từ public folder

1. Tạo thư mục `public` trong `frontend/` (nếu chưa có)

2. Đặt file logo vào `frontend/public/logo.png`

3. Mở file `frontend/src/pages/Reports.jsx`

4. Tìm dòng:
   ```javascript
   // path: '/logo.png', // Đường dẫn đến logo trong public folder
   ```

5. Bỏ comment:
   ```javascript
   path: '/logo.png', // Đường dẫn đến logo trong public folder
   ```

6. Xóa hoặc comment dòng base64:
   ```javascript
   // base64: '',
   ```

## Tùy chỉnh kích thước logo

Để thay đổi kích thước logo, sửa trong `LOGO_CONFIG`:

```javascript
const LOGO_CONFIG = {
  base64: '...',
  maxWidth: 150,  // Chiều rộng tối đa (px)
  maxHeight: 80,  // Chiều cao tối đa (px)
}
```

## Lưu ý

- Logo sẽ hiển thị ở phần header của PDF report
- Logo được căn giữa và tự động resize để phù hợp với kích thước đã cấu hình
- Nếu không có logo, header vẫn hiển thị bình thường (không có logo)
