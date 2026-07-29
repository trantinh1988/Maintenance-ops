# -*- coding: utf-8 -*-
"""Generate HUONG_DAN_SU_DUNG_UI.docx — hướng dẫn sử dụng giao diện Maintenance Ops."""
from pathlib import Path

from docx import Document
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

OUT = Path(__file__).resolve().parents[1] / "docs" / "HUONG_DAN_SU_DUNG_UI.docx"


def set_run_font(run, name="Times New Roman", size=12, bold=False, color=None):
    run.font.name = name
    run._element.rPr.rFonts.set(qn("w:eastAsia"), name)
    run.font.size = Pt(size)
    run.bold = bold
    if color:
        run.font.color.rgb = color


def add_para(doc, text, *, size=12, bold=False, align=None, space_after=6, space_before=0, first_line=None):
    p = doc.add_paragraph()
    if align is not None:
        p.alignment = align
    pf = p.paragraph_format
    pf.space_after = Pt(space_after)
    pf.space_before = Pt(space_before)
    pf.line_spacing_rule = WD_LINE_SPACING.SINGLE
    if first_line is not None:
        pf.first_line_indent = Cm(first_line)
    run = p.add_run(text)
    set_run_font(run, size=size, bold=bold)
    return p


def add_heading_custom(doc, text, level=1):
    # Use built-in heading styles for TOC-friendly outline
    h = doc.add_heading(text, level=level)
    for run in h.runs:
        set_run_font(
            run,
            size={1: 16, 2: 14, 3: 12}.get(level, 12),
            bold=True,
            color=RGBColor(0x1F, 0x4E, 0x79) if level == 1 else RGBColor(0x2E, 0x75, 0xB6),
        )
    h.paragraph_format.space_before = Pt(14 if level == 1 else 10)
    h.paragraph_format.space_after = Pt(8)
    return h


def add_bullets(doc, items, *, numbered=False):
    style = "List Number" if numbered else "List Bullet"
    for item in items:
        p = doc.add_paragraph(style=style)
        p.clear()
        run = p.add_run(item)
        set_run_font(run, size=12)
        p.paragraph_format.space_after = Pt(3)
        p.paragraph_format.space_before = Pt(0)


def add_table(doc, headers, rows):
    table = doc.add_table(rows=1 + len(rows), cols=len(headers))
    table.style = "Table Grid"
    hdr = table.rows[0].cells
    for i, h in enumerate(headers):
        hdr[i].text = ""
        p = hdr[i].paragraphs[0]
        run = p.add_run(h)
        set_run_font(run, size=11, bold=True)
    for r_idx, row in enumerate(rows):
        cells = table.rows[r_idx + 1].cells
        for c_idx, val in enumerate(row):
            cells[c_idx].text = ""
            p = cells[c_idx].paragraphs[0]
            run = p.add_run(str(val))
            set_run_font(run, size=10)
    doc.add_paragraph()


def section_intro(doc, muc_dich, cach_vao, quyen=""):
    add_para(doc, f"Mục đích: {muc_dich}", bold=False)
    add_para(doc, f"Cách vào: {cach_vao}")
    if quyen:
        add_para(doc, f"Quyền: {quyen}")


def build():
    doc = Document()

    # Page setup A4
    section = doc.sections[0]
    section.page_width = Cm(21.0)
    section.page_height = Cm(29.7)
    section.left_margin = Cm(2.0)
    section.right_margin = Cm(2.0)
    section.top_margin = Cm(1.8)
    section.bottom_margin = Cm(1.8)

    # Normal style
    styles = doc.styles
    normal = styles["Normal"]
    normal.font.name = "Times New Roman"
    normal.font.size = Pt(12)
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), "Times New Roman")

    # ---------- Cover ----------
    for _ in range(3):
        doc.add_paragraph()
    add_para(
        doc,
        "CÔNG TY TNHH TV TM DV GIA BẢO",
        size=14,
        bold=True,
        align=WD_ALIGN_PARAGRAPH.CENTER,
        space_after=6,
    )
    add_para(
        doc,
        "MAINTENANCE OPS PLATFORM",
        size=13,
        bold=True,
        align=WD_ALIGN_PARAGRAPH.CENTER,
        space_after=24,
    )
    add_para(
        doc,
        "HƯỚNG DẪN SỬ DỤNG GIAO DIỆN (UI)",
        size=20,
        bold=True,
        align=WD_ALIGN_PARAGRAPH.CENTER,
        space_after=12,
    )
    add_para(
        doc,
        "Hệ thống Quản lý Bảo trì & Dự án Kỹ thuật",
        size=13,
        align=WD_ALIGN_PARAGRAPH.CENTER,
        space_after=24,
    )
    add_para(
        doc,
        "Tài liệu dành cho người dùng cuối — thao tác trên Web UI",
        size=12,
        align=WD_ALIGN_PARAGRAPH.CENTER,
        space_after=6,
    )
    add_para(
        doc,
        "Phiên bản tài liệu: 1.1  |  Cập nhật: 07/2026",
        size=11,
        align=WD_ALIGN_PARAGRAPH.CENTER,
        space_after=6,
    )
    doc.add_page_break()

    # ---------- TOC-like ----------
    add_heading_custom(doc, "MỤC LỤC", 1)
    toc_items = [
        "1. Giới thiệu chung",
        "2. Đăng nhập và khung làm việc",
        "3. Dashboard",
        "4. Quản lý công trình",
        "5. Quản lý bảo trì",
        "6. Công trình bảo hành",
        "7. Bảo trì & Sửa chữa",
        "8. Quản lý Nhân sự",
        "9. Quản lý vật tư",
        "10. Hệ thống (Admin)",
        "11. Phụ lục — Ma trận menu & quyền",
        "12. Mẹo sử dụng nhanh",
    ]
    for t in toc_items:
        add_para(doc, t, space_after=4)
    doc.add_page_break()

    # ========== 1 ==========
    add_heading_custom(doc, "1. Giới thiệu chung", 1)
    add_para(
        doc,
        "Maintenance Ops là hệ thống web giúp Công ty quản lý bảo trì công trình/thiết bị kỹ thuật, "
        "sự cố & sửa chữa, dự án thi công (WBS + Gantt), lịch công tác, nhân sự và vật tư kho.",
    )
    add_para(doc, "Nguyên tắc quyền truy cập:", bold=True)
    add_bullets(
        doc,
        [
            "Mỗi mục menu gắn một module quyền với các hành động: Xem (view), Thêm (create), Sửa (edit), Xóa (delete).",
            "Nhóm menu Quản lý Nhân sự và Hệ thống chỉ hiện với tài khoản được phép (adminOnly).",
            "Vai trò Kỹ thuật viên (technician) không dùng Web UI — chỉ dùng ứng dụng Mobile.",
            "Thủ kho (warehouse_keeper) thường vào thẳng Quản lý vật tư sau khi đăng nhập.",
            "Quản lý dự án (project_manager) ưu tiên các module Dự án / Hạng mục nhỏ / Tổng quan công trình.",
            "Nếu không thấy một nút hoặc menu: tài khoản của bạn chưa được cấp quyền tương ứng.",
        ],
    )
    add_para(doc, "Truy cập hệ thống:", bold=True)
    add_bullets(
        doc,
        [
            "Môi trường nội bộ (Docker): http://localhost:3000 hoặc qua proxy http://localhost:3001",
            "Domain công khai (nếu đã cấu hình): theo hướng dẫn triển khai của đơn vị (ví dụ baotri.giabaosecurity.vn).",
        ],
    )

    # ========== 2 ==========
    add_heading_custom(doc, "2. Đăng nhập và khung làm việc", 1)

    add_heading_custom(doc, "2.1. Đăng nhập", 2)
    section_intro(
        doc,
        "Xác thực người dùng và vào hệ thống.",
        "Mở địa chỉ Web → trang Đăng nhập (/login).",
    )
    add_para(doc, "Các bước:", bold=True)
    add_bullets(
        doc,
        [
            "Nhập Tên đăng nhập và Mật khẩu.",
            "Bấm nút Đăng nhập.",
            "Hệ thống chuyển tới trang mặc định theo vai trò (Dashboard, Dự án, Vật tư…).",
            "Nếu tài khoản chỉ dành cho Mobile: sẽ báo lỗi và không vào được Web.",
        ],
        numbered=True,
    )
    add_para(
        doc,
        "Lưu ý bảo mật: Đổi mật khẩu ngay sau lần đăng nhập đầu tiên trên môi trường thật "
        "(Avatar → Thông tin cá nhân → tab Đổi mật khẩu).",
    )

    add_heading_custom(doc, "2.2. Sidebar, Header và Mobile", 2)
    add_para(doc, "Sau khi đăng nhập, mọi trang nằm trong khung làm việc chung.")
    add_table(
        doc,
        ["Vùng", "Chức năng"],
        [
            ["Sidebar (máy tính)", "Menu theo nhóm nghiệp vụ; có thể thu/mở thanh bên"],
            ["Tiêu đề trang", "Hiển thị tên trang đang mở"],
            ["Chuông thông báo", "Sự cố mới, Sửa chữa mới, Dự án mới, Hạng mục nhỏ mới; Xem tất cả"],
            ["Tìm kiếm nhanh", "Nút kính lúp hoặc Ctrl+K — tìm mã SC/DA/HM, tên nhân viên…"],
            ["Avatar", "Thông tin cá nhân, Đăng xuất"],
            ["Menu mobile", "Nút Mở menu → Drawer; ô Tìm trong menu…"],
            [
                "Thanh lối tắt mobile",
                "Dashboard, Sự cố, Sửa chữa, Bảo trì, Công trình, Lịch CT, Thiết bị",
            ],
            [
                "Nút thao tác nhanh (FAB)",
                "Sự cố mới / Sửa chữa / Bảo trì — hiện khi có quyền Thêm tương ứng",
            ],
        ],
    )

    add_heading_custom(doc, "2.3. Thông tin cá nhân & đổi mật khẩu", 2)
    add_bullets(
        doc,
        [
            "Bấm Avatar (góc trên) → Thông tin cá nhân.",
            "Tab Thông tin: họ tên, username, email, SĐT, phòng ban, mã NV, vai trò…",
            "Tab Đổi mật khẩu: nhập mật khẩu hiện tại, mật khẩu mới, xác nhận → Đổi mật khẩu.",
            "Đăng xuất: Avatar → Đăng xuất.",
        ],
        numbered=True,
    )

    # ========== 3 ==========
    add_heading_custom(doc, "3. Dashboard", 1)
    section_intro(
        doc,
        "Xem nhanh KPI và danh sách công việc / sự cố / sửa chữa gần đây.",
        "Sidebar → Dashboard.",
        "Module dashboard — chỉ quyền Xem.",
    )
    add_para(doc, "Các vùng chính:", bold=True)
    add_bullets(
        doc,
        [
            "Panel Quản lý công trình: Dự án đang thực hiện / lên kế hoạch; Hạng mục nhỏ đang làm / chưa bắt đầu.",
            "Panel Quản lý bảo trì: Tới hạn, Quá hạn, Đang làm, Hết hạn HĐ, Ngưng, số Công trình.",
            "Panel Quản lý nhân sự: Nghỉ phép (sáng/chiều/cả ngày), kỹ thuật ngoài công trình.",
            "Cột Lịch công tác hôm nay — bấm dòng để xem chi tiết và mở phân công / sự cố / sửa chữa / dự án.",
            "Cột Sửa chữa gần đây và Sự cố gần đây — xem modal chi tiết hoặc Xem tất cả.",
        ],
    )
    add_para(doc, "Thao tác thường dùng:", bold=True)
    add_bullets(
        doc,
        [
            "Bấm card KPI để nhảy sang trang nghiệp vụ đã lọc sẵn.",
            "Bấm dòng lịch / sự cố / sửa chữa → xem modal → dùng nút mở trang chi tiết.",
            "Dùng link Tổng quan trên từng panel để vào trang tổng quan chuyên môn.",
        ],
        numbered=True,
    )

    # ========== 4 ==========
    add_heading_custom(doc, "4. Quản lý công trình", 1)

    add_heading_custom(doc, "4.1. Tổng quan", 2)
    section_intro(
        doc,
        "Thống kê Dự án và Hạng mục nhỏ theo trạng thái.",
        "Quản lý công trình → Tổng quan.",
        "Module construction_overview — Xem.",
    )
    add_bullets(
        doc,
        [
            "Chọn năm / tháng để lọc dữ liệu.",
            "Card trạng thái Dự án: Tổng, Kế hoạch, Đang làm, Chờ NT, Đã NT, Đã đóng.",
            "Card Hạng mục nhỏ (kèm chỉ số Chuyển BH).",
            "Biểu đồ donut và cột ngang hỗ trợ trực quan.",
            "Bấm card để mở danh sách đã lọc tương ứng.",
        ],
    )

    add_heading_custom(doc, "4.2. Dự án — Danh sách", 2)
    section_intro(
        doc,
        "Quản lý dự án thi công; mở Workspace WBS + Gantt.",
        "Quản lý công trình → Dự án.",
        "Module projects — Thêm / Sửa / Xóa / Xem.",
    )
    add_para(doc, "Vùng giao diện:", bold=True)
    add_bullets(
        doc,
        [
            "KPI: Tổng Dự Án, Lên Kế Hoạch, Đang Thực Hiện, Đã Đóng, Chờ Nghiệm Thu, Đã Nghiệm Thu.",
            "Ô tìm kiếm: mã, tên dự án…; lọc trạng thái; lọc năm/tháng.",
            "Chế độ xem: Dạng thẻ / Dạng danh sách.",
            "Nút: Làm mới, Thêm dự án.",
        ],
    )
    add_para(doc, "Quy trình tạo dự án:", bold=True)
    add_bullets(
        doc,
        [
            "Bấm Thêm dự án.",
            "Điền thông tin form (có thể kèm tài liệu).",
            "Lưu — dự án xuất hiện trên lưới thẻ/danh sách.",
        ],
        numbered=True,
    )
    add_para(doc, "Thao tác trên thẻ/dòng dự án:", bold=True)
    add_bullets(
        doc,
        [
            "Mở Workspace — vào màn hình chi tiết WBS/Gantt.",
            "Ghim / Bỏ ghim dự án ưu tiên.",
            "Tài liệu dự án — quản lý file đính kèm.",
            "Xuất báo cáo PDF.",
            "Sửa / Xóa (xác nhận Xóa dự án này?).",
            "Chi tiết / Đổi trạng thái.",
        ],
    )

    add_heading_custom(doc, "4.3. Dự án — Chi tiết (Workspace)", 2)
    add_para(doc, "Đường dẫn: /projects/<id>. Các tab chính: Workspace | Phân công | Tổng quan | Nhân sự | Tài liệu.")
    add_para(doc, "Thanh hành động phía trên:", bold=True)
    add_bullets(
        doc,
        [
            "Danh sách — quay lại danh sách dự án.",
            "Tải lại, Xuất báo cáo.",
            "Nghiệm thu — khi trạng thái Đang thực hiện hoặc Chờ nghiệm thu.",
            "Chuyển bảo hành — sau khi nghiệm thu (nếu chưa chuyển).",
            "Đóng dự án — sau nghiệm thu.",
        ],
    )
    add_para(doc, "Làm việc với WBS + Gantt (tab Workspace):", bold=True)
    add_bullets(
        doc,
        [
            "Toolbar: thêm Giai đoạn, Hạng mục, Công việc; Mở rộng / Thu gọn cây; chế độ Lịch thủ công hoặc Lịch tự động.",
            "Cột trái: cây WBS (Giai đoạn → Hạng mục → Công việc / Subtask). Sửa trực tiếp trên ô hoặc mở modal Thêm/Sửa → Lưu / Xóa / Hủy.",
            "Cột phải: biểu đồ Gantt — chế độ Tổng quan / Chi tiết, zoom, kéo timeline (nếu có quyền), mở staffing.",
            "Trạng thái dự án điển hình: Lập kế hoạch → Đang thực hiện → Chờ nghiệm thu → Đã nghiệm thu / Đã đóng / Đã hủy.",
        ],
        numbered=True,
    )

    add_heading_custom(doc, "4.4. Hạng mục nhỏ", 2)
    section_intro(
        doc,
        "Quản lý công việc thi công ngắn ngoài dự án lớn.",
        "Quản lý công trình → Hạng mục nhỏ.",
        "Module assignments_construction — CRUD.",
    )
    add_bullets(
        doc,
        [
            "Đổi chế độ Thẻ / Danh sách; Làm mới; Xuất Excel/PDF; Thêm công việc thi công; chọn năm.",
            "Lọc theo ngày hoặc tháng/năm; tìm Mã CT / Tên công trình / Hệ thống; lọc Trạng thái, Người phụ trách.",
            "Trạng thái: Chưa bắt đầu / Đang thực hiện / Hoàn thành / Đã hủy.",
        ],
    )
    add_para(doc, "Quy trình:", bold=True)
    add_bullets(
        doc,
        [
            "Bấm Thêm công việc thi công → Drawer Thêm Công việc Thi công Mới → điền thông tin → Lưu.",
            "Sửa: mở Chỉnh sửa Công việc Thi công → Lưu.",
            "Chuyển sang bảo hành: Drawer Chuyển sang công trình bảo hành.",
            "Xuất danh sách bằng Xuất Excel hoặc Xuất PDF trên thanh công cụ.",
        ],
        numbered=True,
    )

    # ========== 5 ==========
    add_heading_custom(doc, "5. Quản lý bảo trì", 1)

    add_heading_custom(doc, "5.1. Tổng quan bảo trì", 2)
    section_intro(
        doc,
        "KPI công trình bảo trì và kế hoạch theo đợt.",
        "Quản lý bảo trì → Tổng quan.",
        "Module maintenance_overview — Xem.",
    )
    add_bullets(
        doc,
        [
            "Card: Danh mục / Khu vực / Công trình / Hoạt động / Ngừng.",
            "Chỉ số Bảo trì tới hạn / quá hạn.",
            "Kế hoạch: Tổng CT / Chưa làm / Đang làm / Đã xong.",
            "Biểu đồ theo tháng; bấm card để sang Kế hoạch hoặc Công trình.",
        ],
    )

    add_heading_custom(doc, "5.2. Công Trình Bảo Trì", 2)
    section_intro(
        doc,
        "Quản lý cây Danh mục → Khu vực → Công trình.",
        "Quản lý bảo trì → Công Trình Bảo Trì.",
        "Module buildings — CRUD.",
    )
    add_bullets(
        doc,
        [
            "Chọn node trên cây để xem Chi tiết công trình (drawer).",
            "Thêm nhanh: + Danh mục, + Khu vực, + Công trình (cần quyền Thêm).",
            "Sao chép URL; Xóa chọn (cần quyền Xóa).",
            "Từ công trình có thể mở Dashboard công trình / chi tiết hệ thống (nếu được cấu hình trên UI).",
        ],
        numbered=True,
    )

    add_heading_custom(doc, "5.3. Thiết bị bảo trì", 2)
    section_intro(
        doc,
        "Danh mục thiết bị và loại hệ thống gắn với công trình.",
        "Quản lý bảo trì → Thiết bị bảo trì.",
        "Module equipment — CRUD.",
    )
    add_bullets(
        doc,
        [
            "Khu vực thao tác: Thêm thiết bị, Danh mục thiết bị, Hệ thống.",
            "Tìm theo tên, model, serial number…",
            "Lọc: danh mục, khu vực, công trình, hệ thống, trạng thái.",
            "Xóa đã chọn; xuất In / Excel / PDF.",
            "Form Thêm thiết bị mới / Sửa thiết bị → Lưu.",
        ],
    )

    add_heading_custom(doc, "5.4. Kế hoạch bảo trì", 2)
    section_intro(
        doc,
        "Theo dõi hợp đồng, đợt bảo trì, tới hạn / quá hạn và chu kỳ.",
        "Quản lý bảo trì → Kế hoạch bảo trì.",
        "Module maintenance_plans — CRUD.",
    )
    add_para(
        doc,
        "Chọn Năm vận hành ở đầu trang (có tùy chọn Tất cả năm). Giá trị này ảnh hưởng phạm vi dữ liệu trên các tab.",
    )
    add_table(
        doc,
        ["Tab", "Nội dung"],
        [
            ["Thời hạn hợp đồng", "Lịch hợp đồng bảo trì theo công trình + hệ thống"],
            ["Đợt bảo trì", "Các đợt theo kế hoạch (Chưa làm / Đang làm / Đã xong)"],
            ["Bảo trì tới hạn", "Các hạng mục sắp đến hạn"],
            ["Bảo trì quá hạn", "Các hạng mục đã quá hạn"],
            ["Chu kỳ", "Định nghĩa chu kỳ (3 / 4 / 6 tháng…)"],
        ],
    )
    add_para(doc, "Lọc chung: Danh mục, Khu vực, Công trình, Hệ thống. Tab Hợp đồng thêm Chu kỳ và trạng thái "
                  "(Đang hoạt động / Hết hạn HĐ / Đã gia hạn / Ngừng).")
    add_para(doc, "Quy trình điển hình:", bold=True)
    add_bullets(
        doc,
        [
            "Tab Thời hạn hợp đồng → Thêm Công Trình → điền drawer lịch HĐ → Lưu.",
            "Gia hạn / sửa lịch qua drawer tương ứng.",
            "Tab Đợt → chỉnh ngày bắt đầu kế hoạch, trạng thái đợt.",
            "Tab Tới hạn / Quá hạn → mở drawer chi tiết để xem và xử lý.",
            "Tab Chu kỳ → thêm/sửa định nghĩa chu kỳ.",
            "Xuất dữ liệu: In / Xuất Excel / Xuất PDF theo tab đang xem.",
        ],
        numbered=True,
    )
    add_para(
        doc,
        "Lưu ý: Công trình ở trạng thái Ngừng thường bị ẩn khỏi các tab Đợt / Tới hạn / Quá hạn.",
    )

    add_heading_custom(doc, "5.5. Biên bản bảo trì", 2)
    section_intro(
        doc,
        "Lập và quản lý biên bản theo đợt bảo trì.",
        "Quản lý bảo trì → Biên bản bảo trì.",
        "Module maintenance_reports — CRUD.",
    )
    add_bullets(
        doc,
        [
            "Bấm Thêm biên bản → điền form → Lưu.",
            "Dùng Lọc (Danh mục / Khu vực / Công trình / Hệ thống / Đợt) và Làm mới.",
            "Trên dòng: Sửa, Xem; có thể Xóa đã chọn.",
        ],
        numbered=True,
    )

    add_heading_custom(doc, "5.6. Lịch Sử Bảo Trì", 2)
    section_intro(
        doc,
        "Tra cứu lịch sử thực hiện bảo trì.",
        "Quản lý bảo trì → Lịch Sử Bảo Trì.",
        "Module maintenance_history — CRUD.",
    )
    add_bullets(
        doc,
        [
            "Lọc theo cây danh mục–khu vực–công trình, trạng thái, đợt, người phụ trách, khoảng ngày, từ khóa.",
            "Xuất Excel / PDF.",
            "Xem Chi tiết (drawer Chi tiết Lịch Sử Bảo Trì); Xóa khi có quyền.",
        ],
    )

    # ========== 6 ==========
    add_heading_custom(doc, "6. Công Trình Bảo Hành", 1)
    section_intro(
        doc,
        "Theo dõi công trình đang / sắp hết / hết bảo hành.",
        "Sidebar → Công Trình Bảo Hành (menu cấp 1).",
        "Module maintenance_warranty — CRUD.",
    )
    add_bullets(
        doc,
        [
            "KPI: Tổng Công Trình, Còn Bảo Hành, Sắp Hết (≤30 ngày), Hết Bảo Hành, Chưa Hiệu Lực.",
            "Thêm Công Trình; Lọc; Làm mới; In; Xuất Excel/PDF.",
            "Dữ liệu có thể nhận từ Dự án hoặc Công việc thi công (Chuyển bảo hành).",
            "Xem chi tiết / Chỉnh sửa / Xóa trên từng dòng.",
        ],
    )

    # ========== 7 ==========
    add_heading_custom(doc, "7. Bảo trì & Sửa chữa", 1)

    add_heading_custom(doc, "7.1. Tổng quan", 2)
    section_intro(
        doc,
        "KPI Bảo trì định kỳ, Sự cố, Sửa chữa và doanh thu.",
        "Bảo trì & Sửa chữa → Tổng quan.",
        "Module incidents_repairs_overview — Xem.",
    )
    add_bullets(
        doc,
        [
            "Panel Bảo trì: Tổng / Chưa làm / Đang BT / Hoàn thành.",
            "Panel Sự cố: Mở / Đang XL / Đã XL / Đã đóng / Chuyển.",
            "Panel Sửa chữa: Tiếp nhận / Đang SC / Hoàn thành / Đã trả / Đã hủy.",
            "Ranking công trình; khối tổng hợp doanh thu (số phiếu, tổng DT…).",
        ],
    )

    add_heading_custom(doc, "7.2. Bảo trì (Điều phối phân công)", 2)
    section_intro(
        doc,
        "Phân công công việc bảo trì định kỳ cho nhân sự.",
        "Bảo trì & Sửa chữa → Bảo trì.",
        "Module assignments_maintenance — CRUD. Tiêu đề trang: Bảo trì.",
    )
    add_para(doc, "Cột bảng chính: Ngày phân công, Khu vực, Công trình, Loại, Hệ thống, "
                  "Ngày thực hiện/kết thúc, Người phụ trách, Nhân viên, Trạng thái.")
    add_bullets(
        doc,
        [
            "Bấm Thêm phân công → chọn công trình, hệ thống, đợt, nhân sự, ngày → Lưu.",
            "Trên dòng: Xem chi tiết, Sửa, Xóa, Hoàn thành.",
            "Lọc / Làm mới; chọn Năm vận hành.",
            "Xuất PDF/Excel danh sách hoặc báo cáo chi tiết (có thể kèm ngày công).",
        ],
        numbered=True,
    )

    add_heading_custom(doc, "7.3. Sự cố", 2)
    section_intro(
        doc,
        "Ghi nhận → phân công → ghi kết quả xử lý sự cố.",
        "Bảo trì & Sửa chữa → Sự cố.",
        "Module incidents — CRUD.",
    )
    add_para(doc, "Quy trình drawer (wizard):", bold=True)
    add_bullets(
        doc,
        [
            "Bấm Thêm → Ghi nhận sự cố mới — bước Ghi nhận sự cố → Ghi nhận hoặc Lưu & sang Phân công.",
            "Bước Phân công → Lưu phân công hoặc Lưu & sang Kết quả.",
            "Bước Kết quả — nhập kết quả / giải pháp → Lưu.",
            "Trên bảng: Xác nhận đã xử lý, Sửa, Xóa sự cố; Xuất Excel/PDF; lọc theo mã/CT/phụ trách, mức độ, trạng thái.",
        ],
        numbered=True,
    )

    add_heading_custom(doc, "7.4. Sửa chữa và Doanh thu", 2)
    section_intro(
        doc,
        "Quản lý phiếu sửa chữa và theo dõi doanh thu.",
        "Bảo trì & Sửa chữa → Sửa chữa (tab Doanh thu nằm trong cùng trang).",
        "Module repairs (CRUD); tab Doanh thu dùng module repairs_revenue.",
    )
    add_para(doc, "Tab Sửa chữa:", bold=True)
    add_bullets(
        doc,
        [
            "Thêm sửa chữa → drawer tạo phiếu → Lưu.",
            "Lọc theo tiêu đề/CT/hệ thống, Nơi SC (Sửa tại công ty / Sửa tại công trình), trạng thái.",
            "Hoàn thành phiếu; Xóa phiếu sửa chữa; Xuất báo cáo.",
        ],
        numbered=True,
    )
    add_para(doc, "Tab Doanh thu:", bold=True)
    add_bullets(
        doc,
        [
            "Chuyển tab Doanh thu trên trang Sửa chữa (hoặc URL /repairs?tab=revenue).",
            "Xem phiếu có chi phí / ngày trả; lọc năm vận hành, ngày trả, CT, hệ thống, thiết bị.",
            "Xuất In / Excel / PDF; xem tổng hợp theo công trình / hệ thống.",
        ],
        numbered=True,
    )

    # ========== 8 ==========
    add_heading_custom(doc, "8. Quản lý Nhân sự", 1)
    add_para(
        doc,
        "Nhóm menu này thường chỉ hiện với tài khoản Admin / được cấp adminOnly. "
        "Nếu không thấy menu, liên hệ quản trị để cấp quyền.",
    )

    add_heading_custom(doc, "8.1. Tổng quan Nhân sự", 2)
    section_intro(
        doc,
        "Tổng hợp lực lượng và tình hình chấm công.",
        "Quản lý Nhân sự → Tổng quan.",
        "Module hr_overview — Xem.",
    )
    add_bullets(
        doc,
        [
            "Chế độ xem Ngày / Tháng.",
            "KPI: Đang làm việc, Phòng ban, Thử việc, Nghỉ việc.",
            "Chấm công: Đi làm, Nghỉ phép sáng/chiều/cả ngày.",
            "Panel Phòng Kỹ thuật: Ngoài CT / Nghỉ phép / Văn phòng; danh sách nhanh; biểu đồ xu hướng.",
        ],
    )

    add_heading_custom(doc, "8.2. Nhân viên", 2)
    section_intro(
        doc,
        "Quản lý hồ sơ nhân viên, đội ngoài và phòng ban.",
        "Quản lý Nhân sự → Nhân viên.",
        "Module hr_employees — CRUD.",
    )
    add_para(doc, "Các tab: Nhân viên | Đội ngoài | Phòng ban.")
    add_bullets(
        doc,
        [
            "Thêm nhân viên → điền form → Lưu.",
            "Sửa thông tin; xử lý Nghỉ việc qua hộp thoại xác nhận.",
            "Tab Phòng ban: thêm / sửa / xóa phòng ban.",
        ],
        numbered=True,
    )

    add_heading_custom(doc, "8.3. Chấm Công", 2)
    section_intro(
        doc,
        "Bảng chấm công, ngày nghỉ lễ, nghỉ phép, nghỉ việc và ngoài giờ (OT).",
        "Quản lý Nhân sự → Chấm Công.",
        "Module hr_attendance — CRUD.",
    )
    add_table(
        doc,
        ["Tab", "Thao tác chính"],
        [
            ["Bảng chấm công", "Chọn tháng; chỉnh trạng thái từng ngày"],
            ["Ngày nghỉ - lễ", "Thêm / Xóa ngày nghỉ lễ"],
            ["Nghỉ phép", "Theo dõi và xử lý đơn nghỉ phép"],
            ["Nghỉ việc", "Danh sách / trạng thái nghỉ việc"],
            ["Ngoài giờ (OT)", "Đồng bộ từ Lịch công tác; xuất dữ liệu OT"],
        ],
    )

    add_heading_custom(doc, "8.4. Lịch Công Tác", 2)
    section_intro(
        doc,
        "Xem lịch làm việc tổng hợp từ nhiều nguồn; thống kê phân công nhân sự.",
        "Quản lý Nhân sự → Lịch Công Tác.",
        "Module hr_schedule — Xem.",
    )
    add_para(doc, "Nguồn công việc hiển thị: Bảo trì, Sự cố, Thi công (hạng mục nhỏ), Sửa chữa, Dự án.")
    add_para(doc, "Vùng lọc & xuất:", bold=True)
    add_bullets(
        doc,
        [
            "Nút Lọc (drawer): khoảng thời gian, Công trình, Nhân viên, Loại thực hiện, Danh mục, Khu vực…",
            "Lọc nhanh: Hôm nay / 3 ngày / 7 ngày / 30 ngày.",
            "Xuất: In / Excel / PDF.",
            "Lọc Ngoài giờ: Tất cả / Ngoài giờ / Trong giờ — có thể gắn OT hàng loạt khi đủ quyền.",
        ],
    )
    add_para(doc, "Ba chế độ xem:", bold=True)
    add_table(
        doc,
        ["Chế độ", "Mô tả"],
        [
            ["Thẻ", "Hiển thị lịch dạng thẻ theo ngày / nhân sự"],
            ["Danh sách", "Bảng danh sách chi tiết các mục lịch"],
            ["Thống kê", "Thống kê phân công nhân sự (xem mục 8.5)"],
        ],
    )

    add_heading_custom(doc, "8.5. Thống kê phân công nhân sự", 2)
    add_para(
        doc,
        "Vào Lịch Công Tác → chọn chế độ Thống kê. Màn hình giúp đo lường khối lượng phân công theo nhân sự.",
    )
    add_bullets(
        doc,
        [
            "Chọn tab phòng ban: Kỹ thuật / Đội ngoài.",
            "Chọn khoảng thời gian: Hôm nay, Tháng này/trước, Năm nay/trước, hoặc Tùy chỉnh.",
            "Lọc nhân viên; vai trò: Tất cả / Chỉ Người phụ trách / Chỉ Nhân sự thực hiện.",
            "Lọc nguồn: Dự án, Hạng mục nhỏ, Sửa chữa, Sự cố, Bảo trì.",
            "Xem card metric (tổng lượt công việc, số người phụ trách, nhân sự thực hiện, số site/công trình) và bảng tổng hợp.",
            "Bấm dòng để mở drawer chi tiết phân công hoặc drawer timeline làm việc của nhân viên.",
            "Dùng chức năng xuất báo cáo / timeline nếu có trên thanh công cụ.",
        ],
        numbered=True,
    )

    add_para(
        doc,
        "Ghi chú: Mục KPI trong menu Nhân sự hiện đang ẩn (chờ phát triển) — chưa thao tác trên Web.",
    )

    # ========== 9 ==========
    add_heading_custom(doc, "9. Quản lý vật tư", 1)
    section_intro(
        doc,
        "Quản lý kho dụng cụ / thiết bị: xuất – trả – chuyển.",
        "Sidebar → Quản lý vật tư.",
        "Module materials — CRUD. Vai trò Thủ kho dùng chính module này.",
    )
    add_para(doc, "Thanh công cụ: Thêm loại, Thêm thiết bị, Xuất Excel/PDF, Làm mới.")
    add_table(
        doc,
        ["Tab", "Việc làm"],
        [
            ["Danh sách vật tư", "Cây loại → thiết bị; Xuất / Trả / Chuyển; xem lịch sử asset; sửa ghi chú"],
            ["Lịch sử mượn / trả", "Theo phiếu; mở slip; trả từ dòng đang mở"],
            ["Cảnh báo quá hạn", "Danh sách quá hạn + xuất"],
        ],
    )
    add_para(doc, "Quy trình xuất – trả:", bold=True)
    add_bullets(
        doc,
        [
            "Thêm loại vật tư / Thêm thiết bị vào kho.",
            "Xuất kho: chọn đích (dự án, hạng mục, sự cố, sửa chữa…), ngày, hạn trả → Lưu.",
            "Trả kho: xác nhận trả; có thể đánh dấu Hư hỏng chờ sửa.",
            "Xóa loại/thiết bị: chỉ xóa thiết bị đang Trong kho khi xóa hàng loạt.",
        ],
        numbered=True,
    )

    # ========== 10 ==========
    add_heading_custom(doc, "10. Hệ thống (Admin)", 1)
    add_para(doc, "Chỉ tài khoản được phép (adminOnly) mới thấy nhóm menu này.")

    add_heading_custom(doc, "10.1. Quản trị viên", 2)
    section_intro(
        doc,
        "Quản lý tài khoản quản trị và vai trò / phân quyền chi tiết.",
        "Hệ thống → Quản trị viên.",
        "Module users_admin — CRUD.",
    )
    add_bullets(
        doc,
        [
            "Tab Quản trị: thêm / sửa / xóa tài khoản (có thể liên kết hồ sơ nhân viên khi tạo).",
            "Tab Vai trò: Thêm vai trò / cập nhật / xóa.",
            "Cấu hình Phân quyền chi tiết: ma trận theo đúng cây menu sidebar (view/create/edit/delete từng module).",
        ],
        numbered=True,
    )

    add_heading_custom(doc, "10.2. Backup", 2)
    section_intro(
        doc,
        "Sao lưu và khôi phục dữ liệu hệ thống.",
        "Hệ thống → Backup.",
        "Module system_backup — CRUD.",
    )
    add_bullets(
        doc,
        [
            "Tạo backup hệ thống → chờ thông báo Tạo backup thành công.",
            "Trên dòng backup: Chi tiết, Tải xuống, Khôi phục (có xác nhận), Xóa.",
            "Có thể Chọn file backup rồi khôi phục từ file đã tải về.",
            "Hệ thống có thể chạy backup theo lịch tự động (nền) — vẫn kiểm tra danh sách trên UI định kỳ.",
        ],
        numbered=True,
    )
    add_para(
        doc,
        "CẢNH BÁO: Khôi phục backup sẽ ghi đè dữ liệu hiện tại. Luôn tải bản backup mới nhất trước khi restore.",
        bold=True,
    )

    add_heading_custom(doc, "10.3. Log", 2)
    section_intro(
        doc,
        "Xem nhật ký hoạt động hệ thống.",
        "Hệ thống → Log.",
        "Module system_log — chỉ Xem.",
    )
    add_bullets(
        doc,
        [
            "Lọc theo khoảng ngày hoặc tháng-năm; tìm theo tên, mô tả.",
            "Bảng gồm: Thời gian, Người thực hiện, Hành động, Module, Đối tượng, Mô tả, IP.",
            "Lọc / Làm mới; xuất file log khi cần đối soát.",
        ],
    )

    # ========== 11 ==========
    add_heading_custom(doc, "11. Phụ lục — Ma trận menu và quyền", 1)
    add_table(
        doc,
        ["Menu", "Đường dẫn", "Module", "Hành động", "Admin"],
        [
            ["Dashboard", "/", "dashboard", "Xem", "—"],
            ["TQ Công trình", "/construction-mgmt/overview", "construction_overview", "Xem", "—"],
            ["Dự án", "/projects", "projects", "CRUD", "—"],
            ["Hạng mục nhỏ", "/assignments/construction", "assignments_construction", "CRUD", "—"],
            ["TQ Bảo trì", "/maintenance/overview", "maintenance_overview", "Xem", "—"],
            ["Công trình BT", "/buildings/list", "buildings", "CRUD", "—"],
            ["Thiết bị BT", "/equipment", "equipment", "CRUD", "—"],
            ["Kế hoạch BT", "/maintenance/projects", "maintenance_plans", "CRUD", "—"],
            ["Biên bản", "/maintenance/reports", "maintenance_reports", "CRUD", "—"],
            ["Lịch sử BT", "/maintenance/history", "maintenance_history", "CRUD", "—"],
            ["Bảo hành", "/maintenance/warranty-projects", "maintenance_warranty", "CRUD", "—"],
            ["TQ BT & SC", "/incidents-repairs/overview", "incidents_repairs_overview", "Xem", "—"],
            ["Điều phối BT", "/assignments/add", "assignments_maintenance", "CRUD", "—"],
            ["Sự cố", "/incidents", "incidents", "CRUD", "—"],
            ["Sửa chữa", "/repairs", "repairs", "CRUD", "—"],
            ["Doanh thu (tab)", "/repairs?tab=revenue", "repairs_revenue", "CRUD", "Ẩn menu"],
            ["TQ Nhân sự", "/hr/overview", "hr_overview", "Xem", "Có"],
            ["Nhân viên", "/hr?tab=employees", "hr_employees", "CRUD", "Có"],
            ["Chấm Công", "/hr/attendance", "hr_attendance", "CRUD", "Có"],
            ["Lịch Công Tác", "/reports/employee", "hr_schedule", "Xem", "Có"],
            ["Vật tư", "/materials", "materials", "CRUD", "—"],
            ["Quản trị viên", "/users", "users_admin", "CRUD", "Có"],
            ["Backup", "/backup", "system_backup", "CRUD", "Có"],
            ["Log", "/log", "system_log", "Xem", "Có"],
        ],
    )

    add_para(doc, "Vai trò thường gặp:", bold=True)
    add_table(
        doc,
        ["Mã vai trò", "Ghi chú sử dụng UI"],
        [
            ["admin", "Toàn quyền; quản trị user, backup, log"],
            ["manager", "Quản lý vận hành, báo cáo, phân công"],
            ["project_manager", "Ưu tiên Dự án / Hạng mục nhỏ / Tổng quan CT"],
            ["sale", "Xem + tạo/sửa dự án"],
            ["office", "Chủ yếu xem; hạn chế HR / Hệ thống"],
            ["warehouse_keeper", "Dashboard + CRUD Vật tư"],
            ["technician", "Không dùng Web UI (Mobile)"],
        ],
    )

    # ========== 12 ==========
    add_heading_custom(doc, "12. Mẹo sử dụng nhanh", 1)
    add_bullets(
        doc,
        [
            "Năm vận hành xuất hiện ở Kế hoạch bảo trì, Điều phối bảo trì, Doanh thu — chọn đúng năm trước khi lọc/xuất.",
            "Pattern chung hầu hết trang: Thêm → Drawer/Modal → Lưu/Hủy; Lọc; Xuất In/Excel/PDF; icon Sửa/Xóa trên dòng.",
            "Máy tính: bảng + thanh công cụ. Điện thoại: danh sách dạng thẻ + FilterDrawer + menu drawer.",
            "Ctrl+K mở tìm kiếm nhanh toàn hệ thống.",
            "FAB góc màn hình tạo nhanh Sự cố / Sửa chữa / Bảo trì khi có quyền Thêm.",
            "Không thấy nút: kiểm tra quyền module (view/create/edit/delete) với quản trị viên.",
            "Trước khi Khôi phục Backup: tải bản backup hiện tại về máy để phòng rủi ro.",
        ],
        numbered=True,
    )

    add_heading_custom(doc, "Hỗ trợ", 1)
    add_para(doc, "Công ty: Công Ty TNHH TV TM DV Gia Bảo")
    add_para(doc, "Hotline: 028 6264 8569")
    add_para(
        doc,
        "Khi báo lỗi: ghi rõ bước thao tác, tài khoản (không gửi mật khẩu), ảnh màn hình và thời điểm xảy ra.",
    )
    add_para(
        doc,
        "— Hết tài liệu —",
        align=WD_ALIGN_PARAGRAPH.CENTER,
        space_before=18,
    )

    OUT.parent.mkdir(parents=True, exist_ok=True)
    doc.save(OUT)
    print(f"Wrote: {OUT}")
    return OUT


if __name__ == "__main__":
    build()
