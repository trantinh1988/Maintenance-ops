# Lộ trình sửa app (đợt 12/2026)

Hàng đợi việc cho Claude Code. Nguồn: kiểm thử trên baotri.giabaosecurity.vn ngày 03/12/2026, đã đối chiếu
với mã nguồn và các quyết định ghi trong CLAUDE.md. **Xóa file này khi đợt sửa xong** (CLAUDE.md: không giữ
ghi chú sửa lỗi dạng file rời; điều cần nhớ lâu dài thì ghi vào CLAUDE.md / README).

## Cách dùng

- Mỗi hạng mục có **mã** (A1, C1…). Chạy một hạng mục: `/fix-item C1` trong Claude Code.
- Chạy cả hàng đợi: `python scripts/run_roadmap.py` (xem `--help`). Script chỉ chạy hạng mục **Tự động: có**
  và **Trạng thái: chưa làm**, theo thứ tự ở mục «Thứ tự chạy», mỗi hạng mục một nhánh `fix/<mã>-…` từ `main`.
- Hạng mục **Tự động: không** = cần chủ app quyết trước (mục cuối). Quyết xong thì sửa mô tả + đổi thành `có`.
- Claude cập nhật dòng **Trạng thái** của hạng mục khi xong (`xong`) hoặc khi phải dừng (`dừng: <lý do>`).

## Thứ tự chạy

A1, C1, A4, D1, G2, E3, H3

---

### A1 · Trang Hôm nay ghi rõ số liệu gồm đội nào
- Ưu tiên: P2 · Tự động: có · Trạng thái: chưa làm
- Hiện trạng: dòng lời chào ghi «8 việc hôm nay · 18 người có lịch», Lịch công tác (tab Kỹ thuật) ghi
  7 việc / 14 người. Số không sai: Hôm nay gộp Kỹ thuật (7 việc, 14 người) + Đội ngoài (2 việc, 4 người,
  trùng 1 việc Kho TPTS) — nhưng không có chữ nào nói vậy nên người xem tưởng lệch.
- Yêu cầu: chỗ hiện tổng việc / người trên trang Hôm nay ghi rõ phạm vi, vd. «18 người có lịch (14 kỹ thuật ·
  4 đội ngoài)»; tooltip hoặc dòng phụ giải thích việc chung hai đội chỉ đếm một lần. Ở Lịch công tác, việc có
  người Đội ngoài mà đang xem tab Kỹ thuật hiện thêm nhãn «+N đội ngoài».
- Nơi sửa: `pages/dashboard/` (lời chào, `ScheduleTodayCard`), `services/dashboard_schedule_today.py` nếu cần trả
  thêm số theo đội; Lịch công tác `pages/workSchedule/board/` + `services/work_schedule_board.py`.
- Nghiệm thu: ngày 03/12/2026 (dữ liệu như trên) đọc được 14 + 4 = 18; tổng trên Hôm nay = việc của 2 tab Lịch
  công tác trừ việc trùng. Backend có thay đổi thì thêm test trong `test_dashboard_schedule_today.py` /
  `test_work_schedule_board.py`. `npm run build` qua.

### C1 · Sửa chữa xong sớm: bỏ ô lưới sau ngày hoàn thành
- Ưu tiên: P1 · Tự động: có · Trạng thái: chưa làm
- Hiện trạng (lỗi thật): phiếu SC-COP_PD-26-002 dự kiến 26–28/11, hoàn thành 10:05 26/11, lưới vẫn giữ 27/11 và
  28/11 → «2,5 công» và lịch 2 ngày sau bị chiếm ảo. Nguyên nhân: signal `repair_fit_daily_staffing`
  (`signals.py`) chỉ gọi `fit_repair_daily_staffing_to_window` = chỉnh ca ngày đầu / cuối (`fit_rows_to_window`),
  không xóa ô ngoài khung như Hạng mục nhỏ (`prune_work_daily_staffing_out_of_window`) / Bảo trì. Hộp Xác nhận
  hoàn thành (`work_completion.preview`) có liệt kê `removed` nhưng đường hoàn thành khác (Bảng công việc,
  Telegram, đổi trạng thái thẳng) không xóa.
- Yêu cầu: khi phiếu Sửa chữa có `actual_return_date` (đã hoàn thành), xóa ô `RepairDailyStaffing` có
  `work_date` > ngày hoàn thành, rồi chỉnh ca ngày cuối như hiện nay. Chỉ áp khi phiếu ở trạng thái xong
  (completed / returned) — phiếu đang làm có `actual_return_date` cũ thì không đụng. Giữ hook Telegram /
  `mark_dashboard_changed` như các hàm prune khác (xem cách Hạng mục nhỏ làm). Không đổi luật KPI hệ số tiến độ
  (3.17, người dùng đã chốt — xong sớm vẫn được ×1,25 trên công thực tế).
- Nơi sửa: `backend/app/services/repair_daily_staffing.py`, `signals.py` (`repair_fit_daily_staffing`).
- Nghiệm thu: test mới trong `test_work_completion.py` (hoặc file test sửa chữa liên quan): phiếu lưới 3 ngày,
  hoàn thành 10:05 ngày đầu → còn đúng 1 ngày, ca S; phiếu hoàn thành đúng ngày cuối → không mất ô nào; mở lại
  phiếu → không tự thêm lại ô. Các test sửa chữa / work_completion / shift_window cũ vẫn qua.

### A4 · Việc quá giờ kết thúc mà chưa hoàn thành
- Ưu tiên: P1 · Tự động: có · Trạng thái: chưa làm
- Hiện trạng: 21:52 ngày 03/12, 6 việc ca 08:00–17:00 và MOBIFONE (hạn 17:56) vẫn «Đang làm», không nhãn gì;
  ô «0 hết giờ làm» trên Đội kỹ thuật hôm nay. Không có trạng thái / cờ «quá giờ».
- Yêu cầu: cờ suy ra (không thêm trạng thái, không migration): việc chưa Hoàn thành mà đã qua giờ kết thúc
  của ngày cuối (giờ phiếu; không có giờ thì hết giờ HC của Cài đặt OT ngày đó) ≥ 30 phút → «Quá giờ chưa đóng».
  Hiện ở: Việc hôm nay (Hôm nay), Bảng công việc (`taskModel` — cạnh nhãn «Cần xác nhận» sẵn có, dùng chung
  luật nếu được), Hàng đợi Hạng mục nhỏ (thay «Hết hạn hôm nay» khi đã qua giờ). Một nguồn luật ở backend trả kèm
  cờ, FE không tự tính lại giờ.
- Nơi sửa: `services/dashboard_schedule_today.py`, `services/staff_task_service.py` (danh sách việc), FE
  `pages/dashboard/`, `pages/tasks/taskModel.js`, `constructionWorkDisplayUtils.js`.
- Nghiệm thu: test backend: việc 08:00–17:00 hôm nay, lúc 17:40 → có cờ; lúc 17:10 → chưa; đã Hoàn thành →
  không. Nhắc Telegram KHÔNG làm trong hạng mục này.

### D1 · Điều phối bảo trì: hàng đợi hiện «Quá hạn chưa điều phối»
- Ưu tiên: P2 · Tự động: có · Trạng thái: chưa làm
- Hiện trạng: 52 công trình quá hạn bảo trì (43 chưa điều phối) chỉ thấy khi bấm thẻ «Bảo trì quá hạn»;
  hàng đợi mặc định chỉ có Làm hôm nay / Sắp làm / Xong gần đây.
- Yêu cầu: hàng đợi thêm nhóm đầu «Quá hạn chưa điều phối · N công trình», thu gọn mặc định, 5 dòng đầu
  (quá hạn lâu nhất trước) + «Xem tất cả» mở đúng bảng `NeedDispatchPanel` hiện có. Dữ liệu lấy từ nguồn sẵn có
  (`useDispatchSummary` / `maintenance_overview.schedule_states`), không tính lại ở FE.
- Nơi sửa: `pages/Assignments.jsx`, `pages/assignments/maintenanceQueueModel.js`, `components/workQueue/`.
- Nghiệm thu: số trong nhóm = số «chưa điều phối» trên thẻ Bảo trì quá hạn; `npm run build` qua.

### G2 · Dự án: cảnh báo «Kế hoạch chưa đủ» thay vì «Chậm»
- Ưu tiên: P2 · Tự động: có · Trạng thái: chưa làm
- Hiện trạng: TTTM Sense City (03/12/2026 → 30/04/2027) chỉ có 2 Công việc ở giai đoạn Chuẩn bị, 3 giai đoạn
  sau 0 việc; ngày đầu đã báo «Chậm 33% so với kế hoạch» (kế hoạch = Công việc lá «Dựng kho tạm» 03–05/12, ngày 1/3).
  Danh sách Dự án ô «Chậm tiến độ» lại = 0.
- Yêu cầu: `project_overview` trả cờ `plan_incomplete` khi có giai đoạn 0 Công việc lá hoặc tổng khoảng Công việc
  lá < 50% thời gian dự án; khi có cờ, kết luận tiến độ ghi «Kế hoạch chưa đủ — N giai đoạn chưa có công việc»
  (không ghi % chậm), ngăn Cần xử lý có dòng tương ứng. KHÔNG đổi `calc_planned_progress` (xem mục quyết định G1).
- Nơi sửa: `services/project_overview.py`, `pages/projects/workspace/` (`ProjectSummaryStrip`, `projectInsights.js`).
- Nghiệm thu: test trong `test_project_overview_team.py`: dự án 4 giai đoạn, 1 giai đoạn có việc → cờ bật;
  đủ việc → tắt.

### E3 · Sửa chữa: cảnh báo chờ trả khách quá lâu
- Ưu tiên: P3 · Tự động: có · Trạng thái: chưa làm
- Hiện trạng: 2 phiếu xong tại công ty từ 25–26/11 vẫn «Chờ trả khách» tới 03/12, không có tông cảnh báo.
- Yêu cầu: hằng số `RETURN_WAIT_DAYS = 3` ở `services/incidents_repairs_kpi.py`; phiếu chờ trả > 3 ngày (tính từ
  «Hoàn thành lúc») có `return_overdue`; hàng đợi Sửa chữa tô cam + «Chờ trả N ngày»; thẻ Chờ trả khách có dòng phụ
  «N phiếu quá 3 ngày». Dùng chung luật `?attention=not_returned`.
- Nghiệm thu: test trong `test_incidents_repairs_overview.py` (hoặc test KPI sửa chữa): xong 4 ngày trước → cờ bật.

### H3 · Dọn bộ nhớ trình duyệt (localStorage gần đầy)
- Ưu tiên: P2 · Tự động: có · Trạng thái: chưa làm
- Hiện trạng: trình duyệt của admin dùng ~4,3 MB localStorage (giới hạn ~5 MB): 3 khóa
  `mo_cache:/maintenance/plans/from_schedules/?…` mỗi khóa ~1,4 MB + khóa phiên bản cũ `mo_cache:v2:` / `v5:`.
  `utils/apiCache.js` có xử lý khi đầy (xóa hết rồi ghi lại) nhưng vẫn ghi lại khối lớn.
- Yêu cầu: không lưu bền (persist) giá trị > 200 KB (vẫn giữ trong RAM); khi mở app xóa khóa `mo_cache:` của
  phiên bản cũ (mọi tiền tố `v<số>:` khác phiên bản hiện tại) và khóa kế hoạch lớn còn sót.
- Nơi sửa: `frontend/src/utils/apiCache.js`.
- Nghiệm thu: `npm run build` qua; đọc lại mã: không còn đường ghi giá trị > 200 KB vào localStorage.

---

## Cần chủ app quyết (chưa giao tự động)

| Mã | Câu hỏi | Ghi chú |
|----|---------|---------|
| B1 | Bắt buộc ảnh trước / sau (+ checklist theo hệ thống) mới cho «Xác nhận hoàn thành»? Ngoại lệ ai duyệt? | 116/191 việc đã kết thúc có ảnh; 421 đợt bảo trì xong thiếu biên bản. Đội hiện trường có thể vướng — nên chọn: bắt buộc cho Bảo trì + Sửa chữa trước. |
| E10 | Sự cố bỏ mặc định «Trung bình», bắt buộc chọn mức độ khi ghi nhận? | 20/20 sự cố gần nhất đều Trung bình (kể cả «10 camera mất hình") → hạn SLA không phản ánh mức thật. |
| G1 | Kế hoạch tới hôm nay tính hết ngày hôm qua thay vì tính trọn hôm nay? | `calc_planned_progress` cố ý đếm trọn ngày (docstring + test). Đổi sẽ ảnh hưởng SPI, Tổng quan, rollup. |
| E6–E8 | Thêm báo giá được khách đồng ý, trạng thái đã thu / công nợ / số hóa đơn, giá vốn linh kiện? | Thực thu lệch xa dự kiến không có lý do (500.000 → 3.200.000; 800.000 → 2.700.000). Tính năng mới, cần phạm vi. |
| E9 | Chặn đóng phiếu thu phí khi chưa nhập giá? | Hiện là thẻ «Thu phí chưa nhập giá» (cố ý cho Sale Admin nhập sau). |
| D2 | Đợt bảo trì trễ (vd. PCCC trễ 2 đợt) cho phép gộp / bỏ đợt có lý do + báo khách? | Cần thống nhất với khách trước; liên quan luật tới hạn đã chốt 2026-10-24. |
| F1/F3 | Thiết bị quan trọng quản lý theo serial; phiếu Sửa chữa / Sự cố chọn thiết bị từ danh mục? | Hiện «Lỗi / đang bảo trì 0» và «Còn bảo hành 0» vì chưa nối. |
| E11 | Từ «Lặp lại 90 ngày» (16 hệ thống / 53 sự cố) tạo phiếu xử lý nguyên nhân gốc? | |

## Đã xem và bỏ (không phải lỗi / đã có / trái quyết định đã chốt)

- Chấm công điền sẵn N cả tháng: bảng công = «phải đi làm», KPI Chuyên cần lấy min(bảng công, lưới) (3.8).
- KPI «—» tháng 12: kỳ < 5 ngày công không chấm (`MIN_KPI_DAYS`). Công làm 3,5/3: hệ số tiến độ 3.17.
- KTV tự xác nhận hoàn thành: đã chốt không có bước duyệt hai cấp (3.16).
- Dự án «Đã đóng» mà «Đã nghiệm thu 0»: thẻ đếm trạng thái hiện tại; đóng chỉ đi từ Nghiệm thu (`project_lifecycle`).
- Chuẩn hóa khách hàng, mã sửa chữa: đã có (3.20, GĐ5 03/12). Kiểm tra khôi phục backup: đã có (`restore_check`).
- Token ở localStorage: chỉ khi tích «Duy trì đăng nhập» (đã chốt 2026-11-11).
- «chưa có dấu hiện trường»: là thuật ngữ «dấu hiện trường», không phải lỗi chính tả.
- Ca «S» cho việc 08:00–17:56: hợp lệ theo luật ca (người đó chỉ làm buổi sáng).
