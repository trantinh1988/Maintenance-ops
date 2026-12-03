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

E10, C1, G1, A1, A4, E6, D1, G2, E3, H3, E11, D2, F3

---

### E10 · Sự cố: bắt buộc chọn mức độ khi ghi nhận
- Ưu tiên: P1 · Tự động: có · Trạng thái: chưa làm
- Quyết định: chủ app đồng ý 03/12/2026
- Hiện trạng: `Incident.priority` default `'medium'`, form `IncidentFormDrawer` đặt sẵn `initialValue="medium"` →
  20/20 sự cố gần nhất đều «Trung bình» (kể cả «10 camera mất hình»), hạn xử lý theo `INCIDENT_SLA_HOURS` sai thực tế.
- Yêu cầu: form Ghi nhận (tạo mới) không chọn sẵn mức độ, ô bắt buộc, tooltip ghi giờ xử lý của từng mức
  (Khẩn cấp 4 · Cao 8 · Trung bình 24 · Thấp 72 giờ). Backend: API **tạo** sự cố thiếu `priority` → 400 «Chọn mức
  độ sự cố». Không đổi default của model (không migration), không đổi sự cố cũ, không áp cho đường tạo tự động
  (Telegram / tạo từ Hạng mục nhỏ / Dự án — kiểm từng đường, đường nào không có người chọn thì giữ `medium`).
- Nghiệm thu: test API tạo không `priority` → 400; có → 201; sửa sự cố cũ không gửi `priority` → vẫn lưu được.
  `npm run build` qua.

### G1 · Dự án: «kế hoạch tới hôm nay» tính tới hết ngày hôm qua
- Ưu tiên: P1 · Tự động: có · Trạng thái: chưa làm
- Quyết định: chủ app đồng ý 03/12/2026
- Hiện trạng: `calc_planned_progress` (`services/project_planned_progress.py`) đếm trọn ngày hôm nay → việc 3 ngày
  ngày đầu = 33% kế hoạch, 0% thực tế = «chậm 33%» dù đội đang làm.
- Yêu cầu: kế hoạch tới hôm nay = số ngày **đã qua trọn** (bắt đầu → hết hôm qua) ÷ tổng ngày; ngày bắt đầu = 0%,
  ngày kết thúc = (n−1)/n, sau ngày kết thúc = 100%. Sửa docstring. Đây là **đổi luật có chủ đích**: được sửa giá trị
  kỳ vọng trong test cũ liên quan (`test_project_earned_value.py`, `test_project_rollup.py`,
  `test_project_overview_team.py`, `test_construction_overview_kpi.py`, …) — mỗi chỗ sửa phải đúng luật mới, ghi
  rõ trong commit. Ghi luật mới vào CLAUDE.md mục 3.4.
- Nghiệm thu: việc 03–05/12: ngày 03 → 0%, 04 → 33%, 05 → 67%, 06 → 100%. Toàn bộ test dự án xanh.

### E6 · Sửa chữa: thực thu lệch dự kiến > 20% phải ghi lý do
- Ưu tiên: P2 · Tự động: có · Trạng thái: chưa làm
- Quyết định: chủ app đồng ý 03/12/2026 (bước 1; «đã thu / số hóa đơn» làm sau)
- Hiện trạng: `Repair.estimated_cost` / `actual_cost` không có lý do chênh lệch (500.000 → 3.200.000; 800.000 → 2.700.000).
- Yêu cầu: lý do lưu ở **bảng riêng** (vd. `RepairCostNote`: repair, lý do, người ghi, lúc ghi) — không thêm cột vào
  `repairs` (worker đọc bảng này; CLAUDE.md khuyên bảng riêng + `table_ready()`). Lưu phiếu thu phí có cả hai giá
  mà |thực thu − dự kiến| > 20% dự kiến và chưa có lý do → 400 kèm câu báo; form hiện ô «Lý do chênh lệch giá»
  ngay khi vượt ngưỡng. Hằng số ngưỡng một chỗ (backend), FE đọc từ API. Tab Doanh thu: dòng có lý do hiện ⓘ.
  Phiếu cũ không bị chặn khi lưu lại nếu giá không đổi.
- Nghiệm thu: test: 500k → 3,2tr không lý do → 400; có lý do → lưu; 1tr → 1,1tr → không cần; sửa phiếu cũ không đổi
  giá → lưu được. Có migration (bảng mới), `makemigrations --check` sạch.

### E11 · Sự cố lặp lại: tạo việc xử lý gốc
- Ưu tiên: P3 · Tự động: có · Trạng thái: chưa làm
- Quyết định: chủ app đồng ý 03/12/2026
- Hiện trạng: thẻ «Lặp lại 90 ngày: 16 hệ thống · 53 sự cố» (`?attention=repeat`) chỉ liệt kê sự cố.
- Yêu cầu: chế độ xem gom theo **công trình + hệ thống** (số lần, lần gần nhất, người xử lý gần nhất) với nút
  «Tạo việc xử lý gốc» → mở form Sự cố có sẵn công trình + hệ thống, tiêu đề «Xử lý gốc: <hệ thống> lặp N lần / 90
  ngày», mô tả liệt kê mã các sự cố lặp. Nhóm đã có việc xử lý gốc đang mở thì hiện việc đó thay nút. Không thêm
  loại phiếu mới (dùng Sự cố); nhận biết việc xử lý gốc bằng tiền tố tiêu đề hoặc bảng liên kết riêng — chọn cách
  đơn giản nhất không cần migration nếu được.
- Nghiệm thu: test backend cho API gom nhóm (đếm khớp `?attention=repeat`); `npm run build` qua.

### D2 · Bảo trì: gộp / bỏ đợt trễ có lý do và người duyệt
- Ưu tiên: P2 · Tự động: có · Trạng thái: chưa làm
- Quyết định: chủ app đồng ý 03/12/2026 (từng trường hợp do người dùng quyết trên app)
- Hiện trạng: đợt trễ chỉ có cách làm bù; vd. PCCC Co.opmart Văn Thánh đợt 2/8 quá 141 ngày, trễ 2 đợt. Luật tới
  hạn / quá hạn chốt 2026-10-24 (CLAUDE.md 3.5) đã coi «đợt chưa làm nằm trước đợt đã làm» là gộp.
- Yêu cầu: bảng riêng ghi quyết định theo hợp đồng + số đợt (vd. `MaintenanceRoundWaiver`: schedule, so_thu_tu_dot,
  loại `merge` (gộp vào đợt kế tiếp) | `skip` (bỏ), lý do bắt buộc, người đề xuất, người duyệt, lúc duyệt) — không sửa
  `MaintenancePlanItem` (cache kế hoạch + `plan-cache-warmer` đọc / ghi bảng đó). Đợt đã duyệt gộp / bỏ: không còn
  tính Quá hạn / Tới hạn trong `maintenance_overview` (một nguồn số liệu), ngày đến hạn đợt sau tính như đợt đó đã
  xong vào ngày duyệt. Quyền: đề xuất = Sửa `maintenance_plans`, duyệt = Xóa `maintenance_plans` (không tự duyệt đề
  xuất của mình). Giao diện: nút «Gộp / bỏ đợt» ở tab Quá hạn của Kế hoạch bảo trì và dòng tương ứng ở Điều phối;
  ma trận Lịch sử hiện ô «Gộp» / «Bỏ». Nhớ hết hạn cache kế hoạch khi duyệt.
- Nghiệm thu: test `test_maintenance_overview.py`: đợt quá hạn → duyệt bỏ → hết quá hạn, đợt kế tiếp tính từ ngày
  duyệt; đề xuất chưa duyệt → vẫn quá hạn; tự duyệt → 403. Có migration.

### F3 · Phiếu Sửa chữa / Sự cố chọn thiết bị từ danh mục
- Ưu tiên: P3 · Tự động: có · Trạng thái: chưa làm
- Quyết định: chủ app đồng ý 03/12/2026
- Hiện trạng: `Repair.equipment` (FK Equipment) và `incident_equipment` đã có nhưng form chủ yếu dùng
  `equipment_name` gõ tay → trang Thiết bị «Lỗi / đang bảo trì 0». `Equipment` có `serial_number`, `quantity`.
- Yêu cầu: (1) form Sửa chữa và Sự cố: ô Thiết bị gợi ý thiết bị của công trình (+ hệ thống) đã chọn, chọn thì gắn
  FK, vẫn cho gõ tay khi không có; (2) trang Thiết bị: «Lỗi / đang bảo trì» = số thiết bị có phiếu Sửa chữa / Sự cố
  **đang mở** gắn FK (một nguồn ở backend); chi tiết thiết bị liệt kê phiếu liên quan; (3) nhóm thiết bị quan trọng
  (đầu ghi, tủ báo cháy, motor cổng, barrier — khai báo hằng số một chỗ, khớp theo hệ thống / tên): form Thiết bị gợi
  ý nhập Serial và SL = 1 / dòng (cảnh báo, không chặn). Không làm hạn bảo hành theo thiết bị trong hạng mục này.
- Nghiệm thu: test: phiếu sửa chữa mở gắn thiết bị → thiết bị tính «Lỗi / đang bảo trì»; đóng phiếu → hết.
  `npm run build` qua.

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

## Quyết định của chủ app (03/12/2026)

- B1 bắt buộc ảnh / checklist mới cho hoàn thành: **không làm** — có việc không được chụp ảnh. Không thêm điều kiện
  ảnh vào luồng hoàn thành ở bất kỳ hạng mục nào.
- E10, G1, E6 (bước 1), E11, D2, F3: đồng ý theo đề xuất → đã thành hạng mục ở trên.
- E9 chặn đóng phiếu thu phí chưa nhập giá: **không chặn**, giữ thẻ «Thu phí chưa nhập giá».
- E7 (đã thu / công nợ / số hóa đơn), E8 (giá vốn linh kiện): để đợt sau.

## Đã xem và bỏ (không phải lỗi / đã có / trái quyết định đã chốt)

- Chấm công điền sẵn N cả tháng: bảng công = «phải đi làm», KPI Chuyên cần lấy min(bảng công, lưới) (3.8).
- KPI «—» tháng 12: kỳ < 5 ngày công không chấm (`MIN_KPI_DAYS`). Công làm 3,5/3: hệ số tiến độ 3.17.
- KTV tự xác nhận hoàn thành: đã chốt không có bước duyệt hai cấp (3.16).
- Dự án «Đã đóng» mà «Đã nghiệm thu 0»: thẻ đếm trạng thái hiện tại; đóng chỉ đi từ Nghiệm thu (`project_lifecycle`).
- Chuẩn hóa khách hàng, mã sửa chữa: đã có (3.20, GĐ5 03/12). Kiểm tra khôi phục backup: đã có (`restore_check`).
- Token ở localStorage: chỉ khi tích «Duy trì đăng nhập» (đã chốt 2026-11-11).
- «chưa có dấu hiện trường»: là thuật ngữ «dấu hiện trường», không phải lỗi chính tả.
- Ca «S» cho việc 08:00–17:56: hợp lệ theo luật ca (người đó chỉ làm buổi sáng).
