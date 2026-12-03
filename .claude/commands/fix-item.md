---
description: Sửa một hạng mục trong .claude/roadmap.md theo đúng quy trình (test trước, sửa, kiểm, cập nhật trạng thái)
argument-hint: <mã hạng mục, vd. C1>
---

Sửa hạng mục **$ARGUMENTS** trong `.claude/roadmap.md`.

Quy trình bắt buộc:

1. Đọc mục `### $ARGUMENTS · …` trong `.claude/roadmap.md` (Hiện trạng, Yêu cầu, Nơi sửa, Nghiệm thu) và các mục
   liên quan trong CLAUDE.md (chỉ đọc phần cần, dùng Grep / Read có offset — file rất dài). Nếu hạng mục ghi
   `Tự động: không` hoặc trạng thái khác `chưa làm`: dừng, in `BLOCKED $ARGUMENTS: <lý do>`.
2. Đọc mã ở «Nơi sửa» để chắc hiện trạng còn đúng. Nếu yêu cầu trái với một quyết định «người dùng chốt» trong
   CLAUDE.md hoặc mơ hồ tới mức phải đoán nghiệp vụ: không sửa, ghi lý do vào dòng Trạng thái
   (`dừng: …`), in `BLOCKED $ARGUMENTS: <lý do>`.
3. Viết test thể hiện cột Nghiệm thu TRƯỚC (backend: `backend/app/tests/`, theo mẫu test sẵn có của module) và chạy
   cho thấy nó đỏ. Frontend không có bộ test: nghiệm thu bằng `npm run build` + đọc lại logic thuần (`*Model.js`).
4. Sửa mã cho tới khi test mới và test cũ của module đều xanh:
   `cd backend && python manage.py test app.tests.<file> --keepdb`. Đổi model thì `makemigrations` (không sửa
   migration cũ) và `python manage.py makemigrations --check --dry-run` phải sạch. Đụng frontend thì
   `cd frontend && npm run build`.
5. Giữ quy ước của repo: tiếng Việt cho UI / comment / lỗi; một nguồn luật (không tính lại ở FE); không viết
   `filter(role=UserRole.TECHNICIAN)` ngoài `services/people.py`; giữ hook `snapshot_staffing` /
   `queue_staffing_delta` khi đụng lưới; không xóa / sửa test cũ để cho qua.
6. Thay đổi có hành vi mới cần nhớ lâu dài → thêm 1–3 câu vào đúng mục module trong CLAUDE.md (kèm ngày).
7. Đổi dòng `Trạng thái` của hạng mục trong `.claude/roadmap.md` thành `xong`.
8. Commit một lần trên nhánh hiện tại, message tiếng Việt: `<Module>: <mô tả ngắn> ($ARGUMENTS)`.
   Không merge, không push, không đổi nhánh.
9. Dòng cuối cùng của câu trả lời: `DONE $ARGUMENTS` hoặc `BLOCKED $ARGUMENTS: <lý do>`.
