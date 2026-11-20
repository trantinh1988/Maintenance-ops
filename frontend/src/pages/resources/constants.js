export const RESOURCE_ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png'

/**
 * Ba trang tài liệu dùng chung một màn hình. Khóa `module` / `category` giữ nguyên (quyền đã lưu theo khóa),
 * chỉ tên hiển thị đổi theo đúng nội dung từng kho.
 */
export const RESOURCE_PAGES = {
  '/resources/operation': {
    category: 'operation',
    indexed: true,
    module: 'resources_operation',
    title: 'Hướng dẫn vận hành',
    hint: 'Sách hướng dẫn cài đặt, sử dụng, vận hành thiết bị — xếp theo hệ thống và hãng.',
    scope: 'brand',
  },
  '/resources/system-info': {
    category: 'system_info',
    indexed: true,
    module: 'resources_system',
    title: 'Tài liệu kỹ thuật',
    hint: 'Datasheet, catalogue, chứng chỉ CO/CQ, thông số kỹ thuật — xếp theo hệ thống và hãng.',
    scope: 'brand',
  },
  '/resources/technical': {
    category: 'technical',
    module: 'resources_technical',
    title: 'Hồ sơ công trình',
    hint: 'Bản vẽ, hồ sơ hoàn công, sơ đồ đấu nối, biên bản bàn giao — xếp theo công trình và hệ thống.',
    scope: 'building',
  },
}

export function foldSearch(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim()
}

export function groupBrandOptions(brands = []) {
  const groups = new Map()
  brands.forEach((brand) => {
    const letter = String(brand.letter || brand.name || '#').trim().charAt(0).toUpperCase() || '#'
    if (!groups.has(letter)) groups.set(letter, [])
    groups.get(letter).push({ value: brand.id, label: brand.name })
  })
  return Array.from(groups.entries()).map(([label, options]) => ({ label, options }))
}

export function resourceFileExt(name = '') {
  const base = String(name || '').split(/[/\\]/).pop() || ''
  const dot = base.lastIndexOf('.')
  if (dot < 0) return ''
  return base.slice(dot + 1).toLowerCase()
}

export function resourceFileKind(name = '') {
  const ext = resourceFileExt(name)
  if (ext === 'pdf') return 'pdf'
  if (ext === 'jpg' || ext === 'jpeg' || ext === 'png') return 'image'
  if (ext === 'doc' || ext === 'docx') return 'word'
  if (ext === 'xls' || ext === 'xlsx') return 'excel'
  return 'other'
}

export function resourceKindLabel(name = '') {
  const kind = resourceFileKind(name)
  if (kind === 'pdf') return 'PDF'
  if (kind === 'image') return 'Ảnh'
  if (kind === 'word') return 'Word'
  if (kind === 'excel') return 'Excel'
  const ext = resourceFileExt(name)
  return ext ? ext.toUpperCase() : 'File'
}

export function formatFileSize(bytes) {
  const size = Number(bytes) || 0
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

export function apiErrorMessage(error, fallback) {
  const data = error?.response?.data
  if (!data) return fallback
  if (typeof data.detail === 'string') return data.detail
  if (typeof data === 'string') return data
  if (typeof data === 'object') {
    const first = Object.values(data)[0]
    if (Array.isArray(first) && first.length) return String(first[0])
    if (typeof first === 'string') return first
  }
  return fallback
}
