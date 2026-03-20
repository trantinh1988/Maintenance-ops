# Hướng dẫn cài đặt Python cho Windows

## Vấn đề
Khi chạy `pip install -r requirements.txt` gặp lỗi:
```
'pip' is not recognized as an internal or external command
```

## Giải pháp

### Cách 1: Cài đặt Python (Cho Portable Version)

#### Bước 1: Download Python
1. Truy cập: https://www.python.org/downloads/
2. Download Python 3.8 trở lên (khuyến nghị Python 3.11 hoặc 3.12)
3. Chọn phiên bản Windows (64-bit)

#### Bước 2: Cài đặt Python
1. Chạy file installer vừa download
2. **QUAN TRỌNG**: ✅ Tick vào **"Add Python to PATH"** ở đầu cửa sổ cài đặt
3. Click **"Install Now"**
4. Đợi quá trình cài đặt hoàn tất

#### Bước 3: Kiểm tra cài đặt
Mở Command Prompt mới và chạy:
```bash
python --version
pip --version
```

Nếu hiển thị version thì đã cài đặt thành công!

#### Bước 4: Cài đặt dependencies
```bash
cd backend
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

Hoặc sử dụng script tự động:
```bash
cd backend
install_dependencies.bat
```

---

### Cách 2: Sử dụng Docker (Khuyến nghị - Không cần cài Python)

Docker sẽ tự động cài đặt mọi thứ trong container, không cần cài Python trên máy.

#### Yêu cầu
- Docker Desktop: https://www.docker.com/products/docker-desktop/

#### Cách chạy
```bash
# Khởi động toàn bộ hệ thống (Backend + Frontend + MySQL)
start-dev.bat

# Hoặc chỉ Backend
start-backend.bat
```

Hệ thống sẽ tự động:
- Tải Python và dependencies vào container
- Chạy migrations
- Khởi động server

---

## Troubleshooting

### Lỗi: Python không được nhận diện sau khi cài đặt

**Nguyên nhân**: Python chưa được thêm vào PATH

**Giải pháp**:
1. Gỡ Python và cài lại, nhớ tick "Add Python to PATH"
2. Hoặc thêm Python vào PATH thủ công:
   - Tìm đường dẫn Python (thường là `C:\Users\<Tên>\AppData\Local\Programs\Python\Python3XX\`)
   - Thêm vào System PATH:
     - Mở "Environment Variables"
     - Thêm `C:\Users\<Tên>\AppData\Local\Programs\Python\Python3XX\` vào PATH
     - Thêm `C:\Users\<Tên>\AppData\Local\Programs\Python\Python3XX\Scripts\` vào PATH
   - Mở lại Command Prompt

### Lỗi: pip không được nhận diện

**Giải pháp**:
```bash
# Sử dụng python -m pip thay vì pip trực tiếp
python -m pip install -r requirements.txt
```

### Lỗi: Permission denied khi cài đặt

**Giải pháp**:
```bash
# Chạy Command Prompt với quyền Administrator
# Hoặc cài đặt cho user hiện tại
python -m pip install --user -r requirements.txt
```

### Lỗi: Microsoft Visual C++ 14.0 is required

**Giải pháp**:
1. Download và cài đặt: https://visualstudio.microsoft.com/visual-cpp-build-tools/
2. Chọn "Desktop development with C++"
3. Hoặc sử dụng Docker (không cần cài Visual C++)

---

## So sánh 2 phương pháp

| Tiêu chí | Portable (Python) | Docker |
|----------|-------------------|--------|
| Cài đặt Python | ✅ Cần | ❌ Không cần |
| Cài đặt MySQL | ❌ Không cần (SQLite) | ✅ Tự động |
| Phức tạp | ⚠️ Trung bình | ✅ Đơn giản |
| Phù hợp | Testing/Development | Production/Deployment |
| Performance | ✅ Nhanh hơn | ⚠️ Chậm hơn một chút |

---

## Khuyến nghị

**Cho máy mới**: Sử dụng **Docker** (`start-dev.bat`) vì:
- ✅ Không cần cài đặt Python, MySQL
- ✅ Môi trường nhất quán
- ✅ Dễ dàng deploy
- ✅ Tự động setup mọi thứ

**Cho development**: Có thể dùng Portable version nếu đã quen với Python.

---

## Scripts hỗ trợ

Sau khi cài Python, bạn có thể sử dụng các script:

```bash
# Kiểm tra Python và pip
backend\check_python.bat

# Cài đặt dependencies
backend\install_dependencies.bat

# Chạy migrations (SQLite)
backend\migrate_sqlite.bat

# Khởi động server (SQLite)
backend\runserver_sqlite.bat
```

---

**Lưu ý**: Nếu gặp khó khăn, khuyến nghị sử dụng Docker để tránh các vấn đề về cài đặt môi trường.
