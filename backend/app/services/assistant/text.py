"""Chuẩn hóa chữ tiếng Việt để tìm tên người / công trình: bỏ dấu, đ → d, bỏ xưng hô đầu câu."""
import re
import unicodedata

_NON_WORD = re.compile(r'[^0-9a-z]+')
_WORD = re.compile(r'[^\W_]+', re.UNICODE)

# Xưng hô đứng trước tên ("anh Hoàng Chí", "c. Lan") — so trên chữ còn dấu, vì bỏ dấu thì
# "Chị" = "Chí", "Cô" = "Có", "Bà" = "Ba" (tên thật).
HONORIFICS = frozenset({
    'anh', 'chị', 'em', 'chú', 'cô', 'bác', 'ông', 'bà', 'thầy', 'sếp', 'bạn', 'cậu', 'dì', 'dượng',
    'a', 'c', 'e', 'mr', 'mrs', 'ms', 'ks', 'kts',
})
# Gõ không dấu: "chi lan" có thể là "chị Lan" hoặc tên "Chi Lan" → thử cả hai cách.
UNACCENTED_HONORIFICS = frozenset({'chi', 'chu', 'co', 'bac', 'ong', 'ba', 'thay', 'sep', 'cau', 'di', 'duong'})

TEXT_LIMIT = 160


def fold(value):
    """'Hoàng Chí' → 'hoang chi'."""
    text = unicodedata.normalize('NFD', str(value or ''))
    text = ''.join(ch for ch in text if unicodedata.category(ch) != 'Mn')
    text = text.replace('đ', 'd').replace('Đ', 'D').lower()
    return ' '.join(_NON_WORD.sub(' ', text).split())


def tokens(value):
    return fold(value).split()


def name_queries(value):
    """Các cách hiểu tên cần tìm (token đã bỏ dấu), cách nên thử trước đứng trước.

    'anh Hoàng Chí' → [['hoang', 'chi']]; 'chi lan' → [['lan'], ['chi', 'lan']].
    """
    words = _WORD.findall(unicodedata.normalize('NFC', str(value or '')).lower())
    while len(words) > 1 and words[0] in HONORIFICS:
        words = words[1:]
    folded = tokens(' '.join(words))
    variants = [folded] if folded else []
    if len(folded) > 1 and folded[0] in UNACCENTED_HONORIFICS and fold(words[0]) == words[0]:
        variants.insert(0, folded[1:])
    return variants


def name_matches(query, name):
    """Tên khớp câu tìm: mỗi chữ của câu tìm là đầu một chữ trong tên (không dấu), hoặc viết liền khớp
    ("coopmart trang bang" ↔ "Co.opmart Trảng Bàng", "coop" ↔ "Co.op Mart")."""
    words = tokens(query)
    if not words:
        return True
    parts = tokens(name)
    if all(any(p.startswith(w) for p in parts) for w in words):
        return True
    return ''.join(words) in ''.join(parts)


def clip(value, limit=TEXT_LIMIT):
    """Chữ người dùng nhập (tên, mô tả…) đưa vào ngữ cảnh Gemini: một dòng, cắt ngắn."""
    text = ' '.join(str(value or '').split())
    return text if len(text) <= limit else f'{text[:limit - 1]}…'
