# -*- coding: utf-8 -*-
"""Generate docs/HUONG_DAN_BANG_TIEN_DO.docx — hướng dẫn sử dụng Bảng tiến độ."""
from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor

OUT = Path(__file__).resolve().parents[1] / 'docs' / 'HUONG_DAN_BANG_TIEN_DO.docx'
OUT_FALLBACK = Path(__file__).resolve().parents[1] / 'docs' / 'HUONG_DAN_BANG_TIEN_DO_moi.docx'


def set_run_font(run, size=11, bold=False, color=None):
    run.font.name = 'Calibri'
    run._element.rPr.rFonts.set(qn('w:eastAsia'), 'Calibri')
    run.font.size = Pt(size)
    run.bold = bold
    if color:
        run.font.color.rgb = color


def add_heading_vn(doc, text, level=1):
    p = doc.add_heading(text, level=level)
    for run in p.runs:
        set_run_font(run, size=16 if level == 1 else 13 if level == 2 else 12, bold=True)
    return p


def add_para(doc, text, *, bold=False, size=11, space_after=6):
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(space_after)
    run = p.add_run(text)
    set_run_font(run, size=size, bold=bold)
    return p


def add_bullets(doc, items):
    for item in items:
        p = doc.add_paragraph(style='List Bullet')
        run = p.add_run(item)
        set_run_font(run)
        p.paragraph_format.space_after = Pt(2)


def add_numbered(doc, items):
    for item in items:
        p = doc.add_paragraph(style='List Number')
        run = p.add_run(item)
        set_run_font(run)
        p.paragraph_format.space_after = Pt(2)


def add_formula(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(4)
    p.paragraph_format.left_indent = Pt(18)
    run = p.add_run(text)
    set_run_font(run, size=11, bold=True, color=RGBColor(0x0F, 0x4C, 0x81))
    return p


def build():
    doc = Document()
    section = doc.sections[0]
    section.top_margin = Pt(56)
    section.bottom_margin = Pt(56)
    section.left_margin = Pt(64)
    section.right_margin = Pt(64)

    title = doc.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = title.add_run('HƯỚNG DẪN SỬ DỤNG BẢNG TIẾN ĐỘ')
    set_run_font(r, size=18, bold=True, color=RGBColor(0x0F, 0x4C, 0x81))

    sub = doc.add_paragraph()
    sub.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = sub.add_run('Trang Dự án · Maintenance Ops')
    set_run_font(r, size=12, color=RGBColor(0x55, 0x55, 0x55))

    meta = doc.add_paragraph()
    meta.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = meta.add_run(
        'Tài liệu giải thích thao tác trên Bảng tiến độ (WBS + Gantt) '
        'và cách hệ thống tính % HT, % KH, Δ, CTP, FT, FTD.'
    )
    set_run_font(r, size=10, color=RGBColor(0x66, 0x66, 0x66))

    # --- 1 ---
    add_heading_vn(doc, '1. Bảng tiến độ là gì?', 1)
    add_para(
        doc,
        'Bảng tiến độ là không gian làm việc chính của một dự án: kết hợp cây phân rã công việc '
        '(WBS) bên trái và lịch Gantt bên phải. Hai bên cuộn đồng bộ theo dòng.',
    )
    add_para(doc, 'Mở Bảng tiến độ:', bold=True)
    add_numbered(
        doc,
        [
            'Vào menu Dự án → chọn một dự án.',
            'Trong chi tiết dự án, mở tab Bảng tiến độ (hoặc tương đương Workspace / tiến độ).',
        ],
    )

    # --- 2 ---
    add_heading_vn(doc, '2. Cấu trúc cây WBS', 1)
    add_para(doc, 'Thứ tự cấp từ trên xuống:')
    add_bullets(
        doc,
        [
            'Dự án — dòng gốc; tiến độ tổng hợp từ các giai đoạn.',
            'Giai đoạn — nhóm lớn theo mốc / phạm vi.',
            'Hạng mục — nhóm công việc trong giai đoạn.',
            'Công việc / công việc con — cấp nhập tiến độ và lịch chi tiết.',
        ],
    )
    add_para(
        doc,
        'Số thứ tự (1, 1.1, 1.1.1, …) tự sinh theo cấu trúc. '
        'Dùng nút + trên dòng để thêm cấp con; mở rộng / thu gọn bằng mũi tên hoặc nút trên thanh công cụ.',
    )

    # --- 3 ---
    add_heading_vn(doc, '3. Thao tác thường dùng', 1)
    add_heading_vn(doc, '3.1. Chỉnh sửa trên bảng', 2)
    add_bullets(
        doc,
        [
            'Bấm vào ô (tên, ngày, % HT, trạng thái…) rồi Enter hoặc bấm đúp để sửa (tùy quyền).',
            'Mũi tên ↑/↓ di chuyển dòng; Esc hủy sửa.',
            'Kéo mép cột Tên để đổi độ rộng.',
            'Rê chuột vào tiêu đề cột (có gạch chấm) để xem tooltip giải thích chỉ số.',
        ],
    )
    add_heading_vn(doc, '3.2. Lịch Gantt', 2)
    add_bullets(
        doc,
        [
            'Thanh màu thể hiện khoảng Bắt đầu → Kết thúc của dự án / giai đoạn / công việc.',
            'Hạng mục thường chỉ hiện dòng WBS, không vẽ thanh Gantt.',
            'Chế độ Tổng quan / Chi tiết đổi mức zoom và mức mở rộng cây.',
            'Có thể kéo thanh công việc để đổi ngày (nếu được phép).',
            'Công việc đường găng thường có viền đỏ; xem chú thích (legend) trên Gantt.',
        ],
    )
    add_heading_vn(doc, '3.3. Lịch thủ công / tự động', 2)
    add_bullets(
        doc,
        [
            'Thủ công: đổi ngày một công việc không tự đẩy các công việc phụ thuộc.',
            'Tự động: khi đổi ngày hoặc liên kết phụ thuộc (FS/SS/FF/SF + lag), hệ thống tính lại lịch '
            'và có thể hiện xem trước thay đổi trước khi áp dụng.',
        ],
    )
    add_heading_vn(doc, '3.4. Mốc chuẩn (Baseline)', 2)
    add_para(
        doc,
        'Tạo mốc chuẩn để lưu ảnh chụp lịch tại một thời điểm. Sau đó có thể so sánh lệch lịch '
        'và khôi phục (restore) nếu cần.',
    )
    add_heading_vn(doc, '3.5. Phân công nhân sự (cột NS)', 2)
    add_para(
        doc,
        'Cột NS hiển thị số nhân sự/ngày. Bấm để mở tab Phân công và lập lịch theo ngày. '
        'Có thể bật hiện số NS trên thanh Gantt.',
    )

    # --- 4 ---
    add_heading_vn(doc, '4. Giải thích các cột chỉ số', 1)
    add_para(
        doc,
        'Mặc định Bảng tiến độ dùng chế độ đơn giản: cột «Lệch KH» và «Đường găng». '
        'Tick «Chỉ số kỹ thuật» trên thanh công cụ để hiện Δ, CTP, FT, FTD. '
        'Rê chuột vào tiêu đề cột để xem tooltip.',
    )

    add_heading_vn(doc, '4.0. Chế độ đơn giản (mặc định)', 2)
    add_para(doc, 'Lệch KH (= % HT − % KH, viết bằng lời)', bold=True)
    add_bullets(
        doc,
        [
            'Đúng KH: lệch trong khoảng ±5 điểm %.',
            'Chậm X%: thực tế thấp hơn kế hoạch X điểm %.',
            'Vượt X%: thực tế cao hơn kế hoạch X điểm %.',
        ],
    )
    add_para(doc, 'Đường găng', bold=True)
    add_bullets(
        doc,
        [
            'Có: công việc then chốt — trì hoãn sẽ kéo dài dự án (float ≤ 0).',
            'Còn N ngày: còn dư địa N ngày trước khi ảnh hưởng cả dự án.',
            '—: không áp dụng ở giai đoạn / hạng mục.',
        ],
    )

    add_heading_vn(doc, '4.1. Số ngày', 2)
    add_para(doc, 'Số ngày lịch bao gồm cả ngày bắt đầu và ngày kết thúc:')
    add_formula(doc, 'Số ngày = (Ngày kết thúc − Ngày bắt đầu) + 1')
    add_para(doc, 'Ví dụ: 01/08 → 03/08 = 3 ngày. Cột này chỉ đọc, tự tính từ hai ngày.')

    add_heading_vn(doc, '4.2. % HT — Phần trăm hoàn thành thực tế', 2)
    add_para(doc, 'Ý nghĩa: mức độ hoàn thành thực tế đã ghi nhận.', bold=True)
    add_para(doc, 'Cấp công việc / công việc con')
    add_bullets(
        doc,
        [
            'Người dùng nhập trực tiếp 0–100%.',
            'Khi trạng thái = Hoàn thành, hệ thống có thể đồng bộ % HT = 100%.',
        ],
    )
    add_para(doc, 'Cấp hạng mục / giai đoạn / dự án')
    add_bullets(
        doc,
        [
            'Không sửa tay (ô có dấu ↑ = tổng hợp).',
            'Tổng hợp từ cấp dưới theo thứ tự ưu tiên trọng số: '
            'trọng số thủ công → nỗ lực kế hoạch → số ngày lịch → trung bình cộng.',
            'Hạng mục chưa có công việc: hiển thị «—».',
        ],
    )
    add_para(
        doc,
        'Ví dụ đơn giản (trung bình theo ngày): CV A 3 ngày đã 100%, CV B 1 ngày đã 0% '
        '→ hạng mục ≈ (100×3 + 0×1) / 4 = 75%.',
    )

    add_heading_vn(doc, '4.3. % KH — Phần trăm kế hoạch theo thời gian', 2)
    add_para(
        doc,
        'Ý nghĩa: nếu công việc chạy đều theo lịch từ Bắt đầu đến Kết thúc, '
        'đến ngày hôm nay (hoặc ngày báo cáo) đáng lẽ phải hoàn thành bao nhiêu phần trăm.',
        bold=True,
    )
    add_para(doc, 'Cấp công việc:')
    add_formula(doc, '% KH = làm_tròn( ngày_đã_qua ÷ tổng_số_ngày × 100 )')
    add_bullets(
        doc,
        [
            'Ngày đã qua và tổng số ngày đều tính inclusive (gồm ngày bắt đầu).',
            'Chưa tới ngày bắt đầu → % KH = 0%.',
            'Đã tới hoặc qua ngày kết thúc → % KH = 100%.',
            'Trong khoảng: ví dụ bắt đầu 01/08, kết thúc 03/08 (3 ngày); ngày 02/08 '
            '→ đã qua 2 ngày → % KH = làm_tròn(2/3×100) = 67%.',
        ],
    )
    add_para(
        doc,
        'Cấp trên: trung bình có trọng số theo số ngày của các phần tử con '
        '(cùng logic thời lượng), không lấy đơn giản theo thời gian của riêng giai đoạn '
        'khi đã có con.',
    )

    add_heading_vn(doc, '4.4. Δ (delta) — Chênh lệch thực tế − kế hoạch', 2)
    add_formula(doc, 'Δ = % HT − % KH')
    add_bullets(
        doc,
        [
            'Δ > 0 (màu xanh): đang vượt kế hoạch.',
            'Δ < 0 (màu đỏ): đang chậm hơn kế hoạch.',
            'Δ = 0: đúng kế hoạch tại thời điểm tính.',
            'Ở cấp dự án, trạng thái lịch (đúng / vượt / chậm) thường dùng ngưỡng ±5 điểm phần trăm.',
        ],
    )
    add_para(doc, 'Ví dụ: % HT = 40%, % KH = 67% → Δ = −27 (chậm).')

    add_heading_vn(doc, '4.5. CTP — Chỉ số tiến độ lịch', 2)
    add_para(
        doc,
        'CTP là Schedule Performance Index theo tiến độ phần trăm (không phải EVM tiền tệ).',
        bold=True,
    )
    add_formula(doc, 'CTP = % HT ÷ % KH   (làm tròn 2 chữ số thập phân)')
    add_bullets(
        doc,
        [
            'CTP < 1: chậm (đỏ).',
            'CTP = 1: đúng kế hoạch.',
            'CTP > 1: vượt kế hoạch (xanh).',
            'Khi % KH = 0 (chưa tới ngày bắt đầu), CTP hiển thị «—» (không chia cho 0).',
        ],
    )
    add_para(doc, 'Ví dụ: % HT = 40, % KH = 67 → CTP = 0,60.')
    add_para(
        doc,
        'Lưu ý: trên tab Tổng quan còn có CTP EVM (= EV/PV) khi dùng ngân sách — '
        'khác với cột CTP trên Bảng tiến độ (% HT/% KH).',
    )

    add_heading_vn(doc, '4.6. FT — Float tổng (Total Float)', 2)
    add_para(
        doc,
        'Chỉ hiển thị ở cấp công việc. Cho biết còn bao nhiêu ngày dư địa trước khi làm trễ '
        'ngày kết thúc dự án.',
        bold=True,
    )
    add_formula(doc, 'FT = LS − ES')
    add_para(
        doc,
        'ES = Early Start (bắt đầu sớm nhất), LS = Late Start (bắt đầu muộn nhất) '
        'theo phân tích đường găng (CPM) trên mạng công việc và liên kết phụ thuộc.',
    )
    add_bullets(
        doc,
        [
            'FT ≤ 0: công việc nằm trên đường găng (critical) — trì hoãn sẽ kéo dài dự án.',
            'FT > 0: còn dư địa (ngày).',
        ],
    )

    add_heading_vn(doc, '4.7. FTD — Float tự do (Free Float)', 2)
    add_para(
        doc,
        'Chỉ hiển thị ở cấp công việc. Cho biết còn bao nhiêu ngày dư địa trước khi làm trễ '
        'công việc kế tiếp (successor), không nhất thiết là cả dự án.',
        bold=True,
    )
    add_bullets(
        doc,
        [
            'FTD được lấy theo liên kết phụ thuộc (FS/SS/FF/SF + lag); nếu không có successor '
            'thì xét tới ngày kết thúc dự án.',
            'Luôn FTD ≤ FT.',
            'FTD ≤ 0: không còn dư địa với công việc kế tiếp.',
        ],
    )
    add_para(
        doc,
        'Ví dụ: FT = 5, FTD = 1 → trì hoãn tối đa 1 ngày mà không chạm successor; '
        'trì hoãn tới 5 ngày vẫn chưa trễ cả dự án nhưng đã ảnh hưởng successor từ ngày thứ 2.',
    )

    add_heading_vn(doc, '4.8. Còn lại', 2)
    add_formula(doc, 'Còn lại = max(Số ngày − Ngày đã qua, 0)')
    add_bullets(
        doc,
        [
            'Khi % HT = 100% → Còn lại = 0.',
            'Đã qua ngày kết thúc mà chưa xong → hiển thị «Quá hạn».',
        ],
    )

    add_heading_vn(doc, '4.9. Trạng thái', 2)
    add_para(
        doc,
        'Trạng thái công việc / giai đoạn có thể chỉnh trên bảng. '
        'Cấp tổng hợp thường suy ra từ % HT (ví dụ ≥ 100% → hoàn thành; ≥ 1% → đang làm).',
    )

    # --- 5 ---
    add_heading_vn(doc, '5. Bảng tóm tắt công thức', 1)
    table = doc.add_table(rows=7, cols=3)
    table.style = 'Table Grid'
    headers = ('Cột', 'Công thức / quy tắc', 'Ghi chú')
    rows = [
        ('% HT', 'Nhập tay (CV) hoặc rollup có trọng số (cấp trên)', '↑ = tổng hợp'),
        ('% KH', 'làm_tròn(đã_qua ÷ tổng_ngày × 100)', '0 trước start; 100 từ finish'),
        ('Δ', '% HT − % KH', '+ vượt / − chậm'),
        ('CTP', '% HT ÷ % KH', '— nếu % KH = 0'),
        ('FT', 'LS − ES', '≤ 0 = đường găng'),
        ('FTD', 'Dư địa với successor (≤ FT)', 'Chỉ cấp công việc'),
    ]
    for i, h in enumerate(headers):
        cell = table.rows[0].cells[i]
        cell.text = h
        for p in cell.paragraphs:
            for run in p.runs:
                set_run_font(run, bold=True, size=10)
    for r_idx, row in enumerate(rows, start=1):
        for c_idx, val in enumerate(row):
            cell = table.rows[r_idx].cells[c_idx]
            cell.text = val
            for p in cell.paragraphs:
                for run in p.runs:
                    set_run_font(run, size=10)

    # --- 6 ---
    add_heading_vn(doc, '6. Quy trình làm việc gợi ý', 1)
    add_numbered(
        doc,
        [
            'Tạo / mở dự án; khai báo ngày bắt đầu và kết thúc dự án.',
            'Thêm giai đoạn → hạng mục → công việc; gắn ngày và (nếu có) liên kết phụ thuộc.',
            'Chọn lịch Thủ công hoặc Tự động tùy nhu cầu đẩy lịch.',
            'Phân công nhân sự theo ngày (tab Phân công) nếu cần theo dõi NS.',
            'Cập nhật % HT định kỳ trên từng công việc; theo dõi Δ và CTP.',
            'Theo dõi FT/FTD và đường găng để ưu tiên công việc then chốt.',
            'Tạo mốc chuẩn trước các mốc quan trọng; xuất PDF/Excel khi báo cáo.',
        ],
    )

    # --- 7 ---
    add_heading_vn(doc, '7. Câu hỏi thường gặp', 1)
    add_para(doc, 'Vì sao % HT cấp giai đoạn không sửa được?', bold=True)
    add_para(doc, 'Vì đây là tổng hợp từ cấp dưới. Hãy cập nhật % HT trên từng công việc.')
    add_para(doc, 'Vì sao CTP hiện «—»?', bold=True)
    add_para(doc, 'Thường do % KH = 0 (chưa tới ngày bắt đầu hoặc thiếu ngày lịch).')
    add_para(doc, 'FT / FTD trống trên giai đoạn?', bold=True)
    add_para(doc, 'Đúng thiết kế: float chỉ tính và hiển thị ở cấp công việc.')
    add_para(doc, 'Đổi ngày nhưng công việc khác không đổi?', bold=True)
    add_para(
        doc,
        'Đang ở chế độ Thủ công, hoặc chưa có liên kết phụ thuộc. '
        'Chuyển Tự động và kiểm tra quan hệ FS/SS/FF/SF.',
    )

    add_heading_vn(doc, '8. Liên quan', 1)
    add_bullets(
        doc,
        [
            'Tab Tổng quan: KPI dự án, EVM (BAC/PV/EV/AC), đường cong S.',
            'Tab Phân công: lịch nhân sự theo ngày, xuất báo cáo nhân công.',
            'Xuất báo cáo dự án: PDF/Excel WBS + Gantt (có đánh dấu đường găng ★).',
        ],
    )

    foot = doc.add_paragraph()
    foot.paragraph_format.space_before = Pt(18)
    r = foot.add_run(
        'Tài liệu này phản ánh hành vi hiện tại của module Dự án trong Maintenance Ops. '
        'Khi công thức thay đổi trên hệ thống, cập nhật lại file này cho đồng bộ với tooltip trên Bảng tiến độ.'
    )
    set_run_font(r, size=9, color=RGBColor(0x77, 0x77, 0x77))

    OUT.parent.mkdir(parents=True, exist_ok=True)
    try:
        doc.save(OUT)
        print(f'Wrote {OUT}')
    except PermissionError:
        doc.save(OUT_FALLBACK)
        print(f'Wrote {OUT_FALLBACK} (original file is locked)')


if __name__ == '__main__':
    build()
