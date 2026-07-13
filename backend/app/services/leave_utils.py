"""Tiện ích tính ngày nghỉ phép – trừ Chủ nhật, gộp ngày liền kề."""
from __future__ import annotations

from datetime import date, timedelta


def is_sunday(d: date) -> bool:
    return d.weekday() == 6


def iter_working_days(start: date, end: date):
    """Sinh các ngày trong khoảng [start, end], bỏ qua Chủ nhật."""
    current = start
    while current <= end:
        if not is_sunday(current):
            yield current
        current += timedelta(days=1)


def count_working_leave_days(start: date, end: date) -> int:
    """Đếm số ngày nghỉ trong khoảng, không tính Chủ nhật."""
    if not start or not end or end < start:
        return 0
    return sum(1 for _ in iter_working_days(start, end))


def can_bridge_leave_days(block_end: date, next_leave: date, leave_days: set[date]) -> bool:
    """
    Hai ngày nghỉ có thuộc cùng một khoảng liền kề không.
    Chủ nhật ở giữa không làm đứt khoảng (vd. 9–13 qua CN 12/7).
    """
    current = block_end + timedelta(days=1)
    while current < next_leave:
        if not is_sunday(current) and current not in leave_days:
            return False
        current += timedelta(days=1)
    return True


def group_consecutive_leave_blocks(leave_dates: list[date]) -> list[tuple[date, date]]:
    """Gộp danh sách ngày nghỉ thành các khoảng (start, end)."""
    if not leave_dates:
        return []

    sorted_dates = sorted(leave_dates)
    leave_days = set(sorted_dates)
    blocks: list[tuple[date, date]] = []

    block_start = sorted_dates[0]
    block_end = sorted_dates[0]

    for d in sorted_dates[1:]:
        if can_bridge_leave_days(block_end, d, leave_days):
            block_end = d
        else:
            blocks.append((block_start, block_end))
            block_start = d
            block_end = d

    blocks.append((block_start, block_end))
    return blocks
