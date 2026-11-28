"""Đọc nội dung tài liệu Tài nguyên cho Trợ lý tra cứu.

Chỉ hai trang **Hướng dẫn vận hành** (`operation`) và **Tài liệu kỹ thuật** (`system_info`);
Hồ sơ công trình (`technical`) không đọc vì nội dung sẽ gửi lên Gemini khi trả lời.

- Mỗi file một dòng `ResourceDocIndex`; job `resource_index` (command `index_resource_docs`, vòng backup-cron)
  tự tạo dòng cho file mới / file cũ chưa đọc, rồi đọc trong `TIME_BUDGET` giây mỗi vòng để không chặn
  Telegram / backup chạy cùng vòng.
- PDF: đọc từng trang, trang có lớp chữ đọc thẳng (PyMuPDF), trang gần như không chữ (scan) OCR bằng
  Tesseract (`pdf_ocr`). PDF dài đọc dần qua nhiều vòng (`next_page`), đoạn đã đọc lưu ngay.
- Word (.docx): đoạn văn + bảng theo thứ tự trong thân; tiêu đề (Heading) = `section` và bắt đầu đoạn mới.
  Word không lưu số trang đáng tin → `page` trống.
- Excel (.xlsx): mỗi sheet, mỗi dòng "ô | ô | ô", đầu mỗi đoạn lặp lại dòng tiêu đề của sheet.
- Ảnh (JPG / PNG): OCR một trang.
- .doc / .xls đời cũ: không hỗ trợ (báo lưu lại dạng mới).
- Đoạn ≈ `CHUNK_CHARS` ký tự, không vượt trang / sheet / mục; `folded` = chữ bỏ dấu để tìm.
- Lỗi: thử lại sau `RETRY_AFTER`, tối đa `MAX_ATTEMPTS` lần; "Đọc lại" trên giao diện đặt lại.
"""
from __future__ import annotations

import logging
import os
import re
import tempfile
import time
from datetime import timedelta
from pathlib import Path

from django.core.cache import cache
from django.db import connection, transaction
from django.utils import timezone

from app.services.office_text import clean_text
from app.text_fold import fold_text

logger = logging.getLogger(__name__)

INDEXED_CATEGORIES = ('operation', 'system_info')
CHUNK_CHARS = 1000
MAX_CHUNK_CHARS = 1400
TIME_BUDGET = 40
READ_SHARE = 0.7
# Trang PDF có ít chữ hơn ngần này coi như trang scan → OCR.
MIN_PAGE_CHARS = 40
MAX_PAGES = 1500
MAX_SHEET_ROWS = 3000
MAX_FILE_CHARS = 2_000_000
MAX_ATTEMPTS = 3
RETRY_AFTER = timedelta(minutes=30)
LOCK_KEY = 'resource_index:lock'
LOCK_SECONDS = 600

LEGACY_EXTENSIONS = {'.doc', '.xls'}
IMAGE_EXTENSIONS = {'.jpg', '.jpeg', '.png'}

_SENTENCE_RE = re.compile(r'(?<=[.!?;:])\s+')


class IndexingError(Exception):
    """Lỗi có câu báo cho người dùng."""


class _Skip(Exception):
    """File không đọc được theo cách này (định dạng không hỗ trợ)."""


def tables_ready() -> bool:
    from app.models import ResourceDocChunk, ResourceDocIndex

    try:
        names = set(connection.introspection.table_names())
    except Exception:
        return False
    return {ResourceDocIndex._meta.db_table, ResourceDocChunk._meta.db_table} <= names


def is_indexed_category(category) -> bool:
    return category in INDEXED_CATEGORIES


# ---------- Cắt đoạn ----------

def _split_long(text, limit=CHUNK_CHARS):
    """Đoạn văn dài hơn MAX_CHUNK_CHARS → cắt theo câu, câu quá dài cắt theo từ."""
    pieces = []
    current = ''
    for sentence in _SENTENCE_RE.split(text):
        sentence = sentence.strip()
        if not sentence:
            continue
        while len(sentence) > MAX_CHUNK_CHARS:
            cut = sentence.rfind(' ', 0, limit)
            if cut <= 0:
                cut = limit
            head, sentence = sentence[:cut].strip(), sentence[cut:].strip()
            if current:
                pieces.append(current)
                current = ''
            pieces.append(head)
        if current and len(current) + 1 + len(sentence) > limit:
            pieces.append(current)
            current = sentence
        else:
            current = f'{current} {sentence}' if current else sentence
    if current:
        pieces.append(current)
    return pieces


def split_chunks(paragraphs, limit=CHUNK_CHARS, prefix=''):
    """Gộp các đoạn văn liền nhau thành đoạn ≈ `limit` ký tự. `prefix` lặp ở đầu mỗi đoạn (tiêu đề bảng)."""
    chunks = []
    current = []
    size = 0
    budget = max(200, limit - len(prefix))
    for raw in paragraphs:
        text = clean_text(raw)
        if not text:
            continue
        parts = _split_long(text, budget) if len(text) > MAX_CHUNK_CHARS else [text]
        for part in parts:
            if current and size + len(part) + 1 > budget:
                chunks.append(current)
                current, size = [], 0
            current.append(part)
            size += len(part) + 1
    if current:
        chunks.append(current)
    head = f'{prefix}\n' if prefix else ''
    return [head + '\n'.join(parts) for parts in chunks]


# ---------- Trích chữ ----------

def _join_block(text):
    """Khối chữ PyMuPDF (các dòng xuống hàng cứng) → một đoạn; nối chữ bị ngắt bằng gạch nối."""
    result = ''
    for line in str(text or '').split('\n'):
        line = line.strip()
        if not line:
            continue
        if result.endswith('-') and len(result) > 1 and result[-2].isalpha():
            result = result[:-1] + line
        else:
            result = f'{result} {line}' if result else line
    return result


def pdf_page_paragraphs(page):
    blocks = page.get_text('blocks', sort=True) or []
    return [_join_block(block[4]) for block in blocks if len(block) > 6 and block[6] == 0]


def _ocr_image(image_path):
    from app.services import pdf_ocr

    lang = pdf_ocr.resolve_lang(pdf_ocr.DEFAULT_LANG)
    return pdf_ocr.paragraphs(pdf_ocr.parse_tsv(pdf_ocr._run_tesseract(image_path, lang)))


def ocr_available() -> bool:
    from app.services import pdf_ocr

    try:
        return pdf_ocr.is_available()
    except Exception:
        return False


def _ocr_pdf_page(doc, page_no):
    from app.services import pdf_ocr

    with tempfile.TemporaryDirectory(prefix='residx-') as workdir:
        image = Path(workdir) / f'p{page_no}.png'
        pdf_ocr._render_page(doc, page_no, image)
        return _ocr_image(image)


def docx_sections(path):
    """[(tiêu đề mục, [đoạn văn])] theo thứ tự trong thân file Word."""
    import docx
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    from app.services.office_text import zip_bomb_reason

    bomb = zip_bomb_reason(str(path))
    if bomb:
        raise IndexingError(bomb)
    try:
        document = docx.Document(str(path))
    except Exception as exc:
        raise IndexingError('Không mở được file Word (file hỏng hoặc không phải .docx).') from exc

    sections = [['', []]]
    for element in document.element.body.iterchildren():
        tag = element.tag.rsplit('}', 1)[-1]
        if tag == 'p':
            paragraph = Paragraph(element, document)
            text = clean_text(paragraph.text, keep_newlines=False)
            if not text:
                continue
            style = (getattr(paragraph.style, 'name', '') or '').lower()
            if style.startswith('heading') or style == 'title':
                sections.append([text[:255], []])
            else:
                sections[-1][1].append(text)
        elif tag == 'tbl':
            table = Table(element, document)
            for row in table.rows:
                cells = []
                for cell in row.cells:
                    text = clean_text(cell.text, keep_newlines=False)
                    if text and (not cells or cells[-1] != text):
                        cells.append(text)
                if cells:
                    sections[-1][1].append(' | '.join(cells))
    return [(title, paras) for title, paras in sections if paras or title]


def _cell_text(value):
    if value is None:
        return ''
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return clean_text(value, keep_newlines=False)


def xlsx_sheets(path):
    """[(tên sheet, dòng tiêu đề, [dòng])] — mỗi dòng 'ô | ô'; dòng tiêu đề = dòng có chữ đầu tiên."""
    import openpyxl

    from app.services.office_text import zip_bomb_reason

    bomb = zip_bomb_reason(str(path))
    if bomb:
        raise IndexingError(bomb)
    try:
        workbook = openpyxl.load_workbook(str(path), read_only=True, data_only=True)
    except Exception as exc:
        raise IndexingError('Không mở được file Excel (file hỏng hoặc không phải .xlsx).') from exc
    result = []
    try:
        for sheet in workbook.worksheets:
            header = ''
            rows = []
            for index, values in enumerate(sheet.iter_rows(values_only=True)):
                if index >= MAX_SHEET_ROWS:
                    break
                cells = [_cell_text(value) for value in values or ()]
                cells = [cell for cell in cells if cell]
                if not cells:
                    continue
                line = ' | '.join(cells)
                if not header:
                    header = line[:300]
                else:
                    rows.append(line)
            if header or rows:
                result.append((str(sheet.title)[:255], header, rows))
    finally:
        workbook.close()
    return result


# ---------- Lưu ----------

def _make_chunks(index, items):
    """items: [(page, section, text)] → tạo ResourceDocChunk nối tiếp `chunk_count`."""
    from app.models import ResourceDocChunk

    rows = []
    seq = index.chunk_count
    chars = 0
    for page, section, text in items:
        text = text.strip()
        if not text:
            continue
        rows.append(ResourceDocChunk(
            resource_file_id=index.resource_file_id,
            category=index.resource_file.category,
            seq=seq,
            page=page,
            section=(section or '')[:255],
            text=text,
            folded=fold_text(text),
        ))
        seq += 1
        chars += len(text)
    if rows:
        ResourceDocChunk.objects.bulk_create(rows, batch_size=200)
    index.chunk_count = seq
    index.char_count += chars


def _start(index):
    from app.models import ResourceDocChunk, ResourceDocIndex

    ResourceDocChunk.objects.filter(resource_file_id=index.resource_file_id).delete()
    index.status = ResourceDocIndex.STATUS_INDEXING
    index.next_page = 1
    index.page_count = 0
    index.ocr_pages = 0
    index.chunk_count = 0
    index.char_count = 0
    index.error = ''


def _finish(index, note=''):
    from app.models import ResourceDocIndex

    index.status = ResourceDocIndex.STATUS_READY if index.chunk_count else ResourceDocIndex.STATUS_EMPTY
    index.error = note
    index.indexed_at = timezone.now()
    index.attempts = 0


def _check_size(index):
    if index.char_count > MAX_FILE_CHARS:
        raise IndexingError(f'Tài liệu quá dài (trên {MAX_FILE_CHARS:,} ký tự).'.replace(',', '.'))


def _index_pdf(index, path, deadline):
    import fitz

    from app.models import ResourceDocIndex

    try:
        doc = fitz.open(str(path))
    except Exception as exc:
        raise IndexingError('Không mở được file PDF (file hỏng hoặc có mật khẩu).') from exc
    with doc:
        if doc.needs_pass:
            raise IndexingError('PDF có mật khẩu, không đọc được.')
        if index.status != ResourceDocIndex.STATUS_INDEXING:
            _start(index)
        index.page_count = min(doc.page_count, MAX_PAGES)
        can_ocr = ocr_available()
        skipped_scan = 0
        while index.next_page <= index.page_count:
            page_no = index.next_page
            paragraphs = pdf_page_paragraphs(doc[page_no - 1])
            if sum(len(p) for p in paragraphs) < MIN_PAGE_CHARS:
                if can_ocr:
                    paragraphs = _ocr_pdf_page(doc, page_no)
                    index.ocr_pages += 1
                else:
                    skipped_scan += 1
            items = [(page_no, '', text) for text in split_chunks(paragraphs)]
            with transaction.atomic():
                _make_chunks(index, items)
                index.next_page = page_no + 1
                index.save()
            _check_size(index)
            if time.monotonic() >= deadline:
                break
        if index.next_page <= index.page_count:
            return False
        note = ''
        if skipped_scan:
            note = f'{skipped_scan} trang scan chưa đọc được: máy chủ chưa cài OCR.'
        if doc.page_count > MAX_PAGES:
            note = f'Chỉ đọc {MAX_PAGES} trang đầu. {note}'.strip()
        _finish(index, note)
        return True


def _index_docx(index, path):
    _start(index)
    items = []
    for title, paragraphs in docx_sections(path):
        for text in split_chunks(paragraphs, prefix=title):
            items.append((None, title, text))
    _make_chunks(index, items)
    _check_size(index)
    _finish(index)


def _index_xlsx(index, path):
    _start(index)
    items = []
    sheets = xlsx_sheets(path)
    for title, header, rows in sheets:
        prefix = f'Sheet {title}: {header}' if header else f'Sheet {title}'
        for text in split_chunks(rows or [''], prefix=prefix):
            items.append((None, title, text))
    index.page_count = len(sheets)
    _make_chunks(index, items)
    _check_size(index)
    _finish(index)


def _index_image(index, path):
    _start(index)
    if not ocr_available():
        index.page_count = 1
        _finish(index, 'Ảnh cần OCR nhưng máy chủ chưa cài Tesseract.')
        return
    paragraphs = _ocr_image(path)
    index.page_count = 1
    index.ocr_pages = 1
    _make_chunks(index, [(1, '', text) for text in split_chunks(paragraphs)])
    _finish(index)


def _file_path(resource_file):
    if not resource_file.file:
        return None
    try:
        path = resource_file.file.path
    except (NotImplementedError, ValueError):
        return None
    return path if path and os.path.isfile(path) else None


def process(index, deadline):
    """Đọc một file (hoặc một phần PDF tới `deadline`). Trả True khi xong file này."""
    from app.models import ResourceDocIndex

    resource_file = index.resource_file
    index.last_attempt_at = timezone.now()
    ext = os.path.splitext(resource_file.file.name or '')[1].lower() if resource_file.file else ''
    try:
        if ext in LEGACY_EXTENSIONS:
            raise _Skip('Định dạng cũ (.doc / .xls): mở bằng Word / Excel, lưu lại dạng .docx / .xlsx rồi tải lên lại.')
        path = _file_path(resource_file)
        if not path:
            raise IndexingError('Không tìm thấy file trên máy chủ.')
        if ext == '.pdf':
            done = _index_pdf(index, path, deadline)
        elif ext == '.docx':
            _index_docx(index, path)
            done = True
        elif ext == '.xlsx':
            _index_xlsx(index, path)
            done = True
        elif ext in IMAGE_EXTENSIONS:
            _index_image(index, path)
            done = True
        else:
            raise _Skip('Loại file này chưa đọc được nội dung.')
    except _Skip as exc:
        index.status = ResourceDocIndex.STATUS_SKIPPED
        index.error = str(exc)
        done = True
    except Exception as exc:
        if not isinstance(exc, IndexingError):
            logger.exception('resource index failed file=%s', resource_file.pk)
        index.attempts += 1
        index.status = ResourceDocIndex.STATUS_FAILED
        index.error = str(exc) if isinstance(exc, IndexingError) else f'Lỗi khi đọc file: {exc.__class__.__name__}'
        done = True
    index.save()
    return done


# ---------- Hàng đợi ----------

def ensure_rows():
    """Tạo dòng chỉ mục cho file chưa có (file mới tải lên và file có từ trước)."""
    from app.models import ResourceDocIndex, ResourceFile

    missing = list(
        ResourceFile.objects.filter(category__in=INDEXED_CATEGORIES, doc_index__isnull=True)
        .values_list('id', flat=True)[:500]
    )
    if missing:
        ResourceDocIndex.objects.bulk_create(
            [ResourceDocIndex(resource_file_id=pk) for pk in missing], ignore_conflicts=True,
        )
    return len(missing)


def next_index(now=None):
    from app.models import ResourceDocIndex

    now = now or timezone.now()
    qs = ResourceDocIndex.objects.select_related('resource_file').filter(
        resource_file__category__in=INDEXED_CATEGORIES,
    )
    return (
        qs.filter(status=ResourceDocIndex.STATUS_INDEXING).order_by('last_attempt_at', 'id').first()
        or qs.filter(status=ResourceDocIndex.STATUS_PENDING).order_by('-resource_file_id').first()
        or qs.filter(
            status=ResourceDocIndex.STATUS_FAILED,
            attempts__lt=MAX_ATTEMPTS,
            last_attempt_at__lt=now - RETRY_AFTER,
        ).order_by('last_attempt_at').first()
    )


def counts():
    from django.db.models import Count

    from app.models import ResourceDocIndex

    rows = (
        ResourceDocIndex.objects.filter(resource_file__category__in=INDEXED_CATEGORIES)
        .values('status').annotate(n=Count('id'))
    )
    return {row['status']: row['n'] for row in rows}


def run(time_budget=TIME_BUDGET, embed_enabled=True):
    """Một vòng của job: tạo dòng còn thiếu rồi đọc file tới hết `time_budget` giây."""
    if not tables_ready():
        return {'skipped': 'not_migrated'}
    locked = cache.add(LOCK_KEY, 1, LOCK_SECONDS)
    if locked is False:
        return {'skipped': 'busy'}
    started = time.monotonic()
    deadline = started + time_budget
    # Chừa phần cuối vòng cho bước tính vector (Trợ lý tìm theo nghĩa) khi còn file phải đọc.
    read_deadline = started + time_budget * READ_SHARE
    done_files = 0
    touched = 0
    embed = {}
    try:
        added = ensure_rows()
        while time.monotonic() < read_deadline:
            index = next_index()
            if index is None:
                break
            touched += 1
            if process(index, read_deadline):
                done_files += 1
        if embed_enabled and time.monotonic() < deadline:
            from app.services import resource_search

            try:
                embed = resource_search.embed_pending(deadline)
            except Exception:
                logger.exception('resource embed step failed')
                embed = {'stopped': 'error'}
    finally:
        if locked:
            cache.delete(LOCK_KEY)
    result = {'added': added, 'files': done_files, 'touched': touched, **counts()}
    if embed:
        result['embed'] = embed
    return result


def request_reindex(resource_file):
    """Đọc lại từ đầu ở vòng job kế tiếp."""
    from app.models import ResourceDocIndex

    if not tables_ready() or not is_indexed_category(resource_file.category):
        return None
    index, _created = ResourceDocIndex.objects.get_or_create(resource_file=resource_file)
    index.status = ResourceDocIndex.STATUS_PENDING
    index.next_page = 1
    index.attempts = 0
    index.error = ''
    index.save()
    return index


def serialize_index(resource_file):
    """Trạng thái cho danh sách tài liệu (None = trang không đọc nội dung)."""
    from django.core.exceptions import ObjectDoesNotExist

    from app.models import ResourceDocIndex

    if not is_indexed_category(resource_file.category):
        return None
    try:
        index = resource_file.doc_index
    except ObjectDoesNotExist:
        index = None
    if index is None:
        return {'status': ResourceDocIndex.STATUS_PENDING, 'label': 'Chờ đọc'}
    data = {
        'status': index.status,
        'label': index.get_status_display(),
        'pages': index.page_count,
        'ocr_pages': index.ocr_pages,
        'chunks': index.chunk_count,
        'error': index.error,
        'indexed_at': index.indexed_at,
    }
    if index.status == ResourceDocIndex.STATUS_INDEXING and index.page_count:
        data['progress'] = f'{max(0, index.next_page - 1)}/{index.page_count}'
    return data
