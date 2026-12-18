/** Nguồn công trình khi ghi nhận sự cố */
export const INCIDENT_SITE_SOURCES = [
  { value: 'maintenance', label: 'Bảo trì' },
  { value: 'construction', label: 'Hạng mục nhỏ' },
  { value: 'project', label: 'Dự án' },
]

export const DEFAULT_INCIDENT_SITE_SOURCES = ['maintenance']

function normName(value) {
  return String(value || '').trim().toLowerCase()
}

/** Mã nội bộ máy tự cấp (công trình khách hàng CT-…, Sự cố tự tạo SITE-…) — không hiện cho người dùng. */
const AUTO_SITE_CODE = /^(SITE|CT|TMP)-/i

/** Label dropdown: "Tên công trình — Mã công trình" (bỏ tiền tố nguồn; bỏ mã tự cấp). */
function formatSiteLabel(buildingName, code) {
  const name = String(buildingName || '').trim()
  const rawCode = String(code || '').trim()
  const siteCode = AUTO_SITE_CODE.test(rawCode) ? '' : rawCode
  if (name && siteCode && name !== siteCode) return `${name} — ${siteCode}`
  return name || siteCode || ''
}

export function findBuildingByName(buildings, name) {
  const key = normName(name)
  if (!key) return null
  return (buildings || []).find((b) => normName(b?.name) === key) || null
}

/**
 * Gom danh sách công trình từ 3 nguồn để chọn khi ghi nhận sự cố.
 * value = siteKey (maintenance:1 | construction:2 | project:3)
 * buildingId = Building.id đã khớp (có thể null với Hạng mục nhỏ / Dự án chưa có trong danh mục)
 */
export function buildIncidentSiteOptions({
  buildings = [],
  constructionWorks = [],
  projects = [],
  sources = DEFAULT_INCIDENT_SITE_SOURCES,
  /** Map building_id → `fill` của /site-options/ (liên hệ công trình, thiếu thì của khách hàng) */
  siteFills = null,
} = {}) {
  const fillOf = (id) => (id != null && siteFills ? siteFills.get(Number(id)) || null : null)
  const sourceSet = new Set(sources || [])
  const options = []

  if (sourceSet.has('maintenance')) {
    ;(buildings || []).forEach((b) => {
      if (b?.id == null) return
      options.push({
        value: `maintenance:${b.id}`,
        label: b.name || `Công trình #${b.id}`,
        source: 'maintenance',
        buildingId: b.id,
        name: b.name || '',
        address: b.address || fillOf(b.id)?.address || '',
        contact_person: fillOf(b.id)?.contact_name || '',
        contact_phone: fillOf(b.id)?.contact_phone || '',
        constructionWorkId: null,
        projectId: null,
        // Khách hàng của công trình (API buildings trả `customer`) — sự cố thuộc khách hàng này
        customer: b.customer || null,
      })
    })
  }

  if (sourceSet.has('construction')) {
    ;(constructionWorks || []).forEach((w) => {
      if (w?.id == null) return
      // Hạng mục nhỏ: building_name = tên CT, name = mã CT
      const siteName = (w.building_name || '').trim()
      const siteCode = (w.name || '').trim()
      // Hạng mục đã gắn công trình trong danh mục (customer_sites) → đúng công trình đó, liên hệ tại công trình
      const site = w.site || null
      const matched = site ? null : findBuildingByName(buildings, siteName || siteCode)
      const fill = site?.fill || fillOf(matched?.id)
      options.push({
        value: `construction:${w.id}`,
        label: formatSiteLabel(siteName, siteCode) || `#${w.id}`,
        source: 'construction',
        buildingId: site?.id ?? matched?.id ?? null,
        name: siteName || siteCode,
        address: site?.address || w.address || matched?.address || fill?.address || '',
        contact_person: site?.contact_name || w.contact_person || fill?.contact_name || '',
        contact_phone: site?.contact_phone || w.contact_phone || fill?.contact_phone || '',
        constructionWorkId: w.id,
        projectId: null,
        customer: site?.customer || matched?.customer || w.customer || null,
      })
    })
  }

  if (sourceSet.has('project')) {
    ;(projects || []).forEach((p) => {
      if (p?.id == null) return
      // Dự án: building_name = tên CT, code = mã dự án
      const siteName = (p.building_name || p.name || '').trim()
      const siteCode = (p.code || '').trim()
      const site = p.site || null
      const matched = site ? null : (
        (p.building != null
          ? (buildings || []).find((b) => String(b.id) === String(p.building))
          : null) || findBuildingByName(buildings, siteName)
      )
      const fill = site?.fill || fillOf(matched?.id ?? p.building)
      options.push({
        value: `project:${p.id}`,
        label: formatSiteLabel(siteName, siteCode) || `#${p.id}`,
        source: 'project',
        buildingId: site?.id ?? matched?.id ?? p.building ?? null,
        name: siteName || siteCode,
        address: site?.address || p.address || matched?.address || fill?.address || '',
        contact_person: site?.contact_name || p.contact_person || fill?.contact_name || '',
        contact_phone: site?.contact_phone || p.contact_phone || fill?.contact_phone || '',
        constructionWorkId: null,
        projectId: p.id,
        customer: site?.customer || matched?.customer || p.customer || null,
      })
    })
  }

  return options.slice().sort((a, b) =>
    String(a.label || '').localeCompare(String(b.label || ''), 'vi'),
  )
}

export function siteKeyFromBuildingId(buildingId) {
  if (buildingId == null || buildingId === '') return undefined
  return `maintenance:${buildingId}`
}
