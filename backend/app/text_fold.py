"""Chuẩn hoá chữ để tìm không phân biệt dấu và hoa thường."""
import unicodedata


def fold_text(value):
    text = str(value or '').replace('Đ', 'D').replace('đ', 'd')
    text = unicodedata.normalize('NFD', text)
    text = ''.join(ch for ch in text if unicodedata.category(ch) != 'Mn')
    return ' '.join(text.lower().split())
