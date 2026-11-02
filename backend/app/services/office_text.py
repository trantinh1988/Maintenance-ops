"""Làm sạch chữ trước khi ghi Word / Excel (dùng chung cho chuyển PDF, OCR và dịch).

- Chuẩn hóa Unicode NFC: Gemini / OCR đôi khi trả tiếng Việt dạng tổ hợp (NFD: "e" + dấu rời),
  Word hiện dấu lệch, tìm kiếm không ra, Excel so sánh sai.
- Bỏ ký tự điều khiển XML không cho phép: python-docx báo "All strings must be XML compatible"
  và hỏng cả file.
- Số kiểu Việt Nam không mơ hồ ("1.234.567", "1.234,5", "12,5") → số trong Excel.
"""
import re
import unicodedata

# Ký tự XML 1.0 không hợp lệ (giữ \t \n \r).
_XML_ILLEGAL_RE = re.compile('[\x00-\x08\x0b\x0c\x0e-\x1f\x7f￾￿]')
_SPACES_RE = re.compile(r'[    ]+')
_INT_RE = re.compile(r'^-?(0|[1-9]\d{0,14})$')
# Nhóm nghìn bằng dấu chấm (ít nhất 2 dấu chấm, hoặc 1 dấu chấm kèm phần thập phân phẩy).
_VN_GROUPED_RE = re.compile(r'^-?[1-9]\d{0,2}(\.\d{3}){2,}(,\d+)?$|^-?[1-9]\d{0,2}(\.\d{3})+,\d+$')
# Thập phân phẩy 1–2 chữ số ("12,5", "0,75"): không thể là nhóm nghìn (cần đủ 3 chữ số).
_VN_DECIMAL_RE = re.compile(r'^-?(0|[1-9]\d{0,11}),\d{1,2}$')


def safe_text(value):
    """NFC + bỏ ký tự điều khiển, KHÔNG cắt / gộp khoảng trắng.

    Dùng cho từng run của Word: khoảng trắng ở đầu / cuối run là dấu cách giữa hai kiểu chữ
    ("Kiểm tra " + "camera" in đậm), cắt đi là chữ dính nhau.
    """
    if value is None:
        return ''
    return _XML_ILLEGAL_RE.sub('', unicodedata.normalize('NFC', str(value)))


def clean_text(value, *, keep_newlines=True):
    """Chuỗi an toàn cho Word / Excel: NFC, không ký tự điều khiển, gộp khoảng trắng thừa."""
    if value is None:
        return ''
    text = unicodedata.normalize('NFC', str(value))
    text = _XML_ILLEGAL_RE.sub('', text).replace('\r\n', '\n').replace('\r', '\n')
    if not keep_newlines:
        text = text.replace('\n', ' ')
    lines = [_SPACES_RE.sub(' ', line).strip() for line in text.split('\n')]
    return '\n'.join(lines).strip()


def number_value(text):
    """(số, định dạng Excel) nếu chuỗi là số không mơ hồ, ngược lại None.

    "1.234" giữ chữ (có thể là 1234 hoặc 1,234); mã có số 0 đầu ("0123") giữ chữ.
    """
    if _INT_RE.match(text):
        return int(text), None
    if _VN_GROUPED_RE.match(text):
        whole, _sep, frac = text.partition(',')
        digits = whole.replace('.', '')
        if frac:
            return float(f'{digits}.{frac}'), '#,##0.' + '0' * min(len(frac), 4)
        return int(digits), '#,##0'
    if _VN_DECIMAL_RE.match(text):
        whole, frac = text.split(',')
        return float(f'{whole}.{frac}'), '0.' + '0' * len(frac)
    return None
