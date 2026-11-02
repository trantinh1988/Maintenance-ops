"""Trợ lý tra cứu: hỏi đáp dữ liệu bằng tiếng Việt qua Gemini function calling — CHỈ ĐỌC.

- `readonly.py`  lớp chỉ đọc (router + kết nối read-only + chặn câu lệnh ghi)
- `periods.py`   "hôm nay", "tuần này", "quý trước"… → khoảng ngày (Asia/Ho_Chi_Minh, tuần từ Thứ Hai)
- `text.py`      bỏ dấu, bỏ xưng hô ("anh Hoàng Chí") để tìm tên
- `access.py`    quyền module + phạm vi dữ liệu của người hỏi
- `tools/`       danh sách hàm đọc dữ liệu cố định cho Gemini (không có hàm ghi, không có SQL tự do)
- `engine.py`    vòng lặp Gemini ↔ hàm đọc, giới hạn lượt, lịch sử hội thoại, nhật ký
- `jobs.py`      chạy câu hỏi trong luồng nền (một lượt có thể mất 10–40 giây vì giãn theo hạn mức phút)
"""
