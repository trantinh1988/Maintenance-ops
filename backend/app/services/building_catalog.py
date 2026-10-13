"""Công trình thuộc cây Danh mục → Khu vực trên trang Công trình bảo trì.

Ghi sự cố có thể tạo Building không có danh mục (parent trống) chỉ để gắn FK.
Những bản ghi đó không thuộc danh mục bảo trì và không được tính vào thống kê.
"""


def catalog_building_status_counts(rows):
    """Đếm công trình theo status. `rows` là dict id, parent_id, building_type, status."""
    by_id = {row['id']: row for row in rows}

    def under_category(row):
        seen = set()
        current_id = row.get('parent_id')
        while current_id and current_id not in seen:
            seen.add(current_id)
            parent = by_id.get(current_id)
            if parent is None:
                return False
            kind = parent.get('building_type')
            if kind == 'building':
                return False
            if kind == 'category':
                return True
            current_id = parent.get('parent_id')
        return False

    by_status = {}
    for row in rows:
        if row.get('building_type') != 'building' or not under_category(row):
            continue
        key = row.get('status') or 'unknown'
        by_status[key] = by_status.get(key, 0) + 1
    return by_status
