/**
 * Dung lượng theo menu (logic thuần) — dữ liệu từ GET /system/host/ (services/host_status.py).
 * Mỗi trang (module) có: records, db_bytes, file_bytes, total_bytes, free_bytes, files,
 * tables[] (từng bảng: dữ liệu / chỉ mục / trống) và folders[] (thư mục 2 cấp: số file, byte).
 */
import { shareOf } from './hostFormat'

export const PLATFORM_SECTION = 'Nền tảng'

/** Thứ tự mục menu khi backend cũ chưa trả `sections`. */
const DEFAULT_SECTIONS = ['Hằng ngày', 'Tổng quan', 'Công trình & tài sản', 'Quản lý', 'Hệ thống']

const sumBy = (rows, field) => rows.reduce((sum, row) => sum + (Number(row[field]) || 0), 0)

export const sectionOf = (row) => (row.kind === 'platform' ? PLATFORM_SECTION : (row.section || row.group || 'Hệ thống'))

export const pageLabel = (row) => (row.subgroup ? `${row.subgroup} › ${row.label}` : row.label)

/**
 * Cây mục menu → trang. Mục "Nền tảng" (Django, chưa gán) đứng cuối.
 * hideEmpty: bỏ trang không có dữ liệu (trang tổng hợp).
 */
export const buildMenuTree = (modules, sections, { grand = 0, diskTotal = 0, hideEmpty = false, query = '' } = {}) => {
  const order = [...(sections?.length ? sections : DEFAULT_SECTIONS)]
  const q = query.trim().toLowerCase()
  const groups = new Map(order.map((name) => [name, []]))
  ;(modules || []).forEach((row) => {
    const section = sectionOf(row)
    if (!groups.has(section)) groups.set(section, [])
    groups.get(section).push(row)
  })
  const result = []
  groups.forEach((rows, section) => {
    let pages = rows
    if (hideEmpty) pages = pages.filter((row) => row.total_bytes > 0 || row.records > 0)
    if (q) {
      pages = pages.filter((row) => (
        `${section} ${pageLabel(row)} ${row.key}`.toLowerCase().includes(q)
        || (row.tables || []).some((t) => `${t.name} ${t.label}`.toLowerCase().includes(q))
        || (row.folders || []).some((f) => f.path.toLowerCase().includes(q))
      ))
    }
    if (pages.length === 0) return
    const children = pages.map((row) => ({
      ...row,
      rowKey: `page:${row.key}`,
      level: 'page',
      name: pageLabel(row),
      share: shareOf(row.total_bytes, grand),
      diskShare: shareOf(row.total_bytes, diskTotal),
    }))
    const total = sumBy(children, 'total_bytes')
    result.push({
      rowKey: `section:${section}`,
      level: 'section',
      name: section,
      records: sumBy(children, 'records'),
      db_bytes: sumBy(children, 'db_bytes'),
      file_bytes: sumBy(children, 'file_bytes'),
      files: sumBy(children, 'files'),
      free_bytes: sumBy(children, 'free_bytes'),
      total_bytes: total,
      share: shareOf(total, grand),
      diskShare: shareOf(total, diskTotal),
      pageCount: children.length,
      children,
    })
  })
  return result
}

/** Danh sách phẳng mọi bảng (bảng dùng chung xuất hiện một dòng / trang, kèm % được chia). */
export const flattenTables = (modules, query = '') => {
  const q = query.trim().toLowerCase()
  const rows = []
  ;(modules || []).forEach((module) => {
    ;(module.tables || []).forEach((table) => {
      rows.push({
        ...table,
        rowKey: `${module.key}:${table.name}`,
        moduleKey: module.key,
        menu: pageLabel(module),
        section: sectionOf(module),
      })
    })
  })
  const filtered = q
    ? rows.filter((row) => `${row.name} ${row.label} ${row.menu} ${row.section}`.toLowerCase().includes(q))
    : rows
  return filtered.sort((a, b) => b.total_bytes - a.total_bytes || a.name.localeCompare(b.name))
}

/** Danh sách phẳng mọi thư mục file theo trang. */
export const flattenFolders = (modules, query = '') => {
  const q = query.trim().toLowerCase()
  const rows = []
  ;(modules || []).forEach((module) => {
    ;(module.folders || []).forEach((folder, index) => {
      rows.push({
        ...folder,
        rowKey: `${module.key}:${folder.path}:${folder.orphan ? 'o' : 'm'}:${index}`,
        moduleKey: module.key,
        menu: pageLabel(module),
        section: sectionOf(module),
      })
    })
  })
  const filtered = q
    ? rows.filter((row) => `${row.path} ${row.menu} ${row.section}`.toLowerCase().includes(q))
    : rows
  return filtered.sort((a, b) => b.bytes - a.bytes || a.path.localeCompare(b.path))
}

/** N trang chiếm nhiều dung lượng nhất (cho tab Tổng quan). */
export const topPages = (modules, limit = 5) => [...(modules || [])]
  .filter((row) => row.total_bytes > 0)
  .sort((a, b) => b.total_bytes - a.total_bytes)
  .slice(0, limit)
