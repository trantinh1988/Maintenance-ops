/**
 * Chuẩn hóa + Fuse + xếp hạng thông minh
 * (không phân biệt hoa thường / dấu / dấu câu Co.opmart≈coopmart).
 *
 * Ưu tiên:
 * 1. Exact / prefix title
 * 2. Đợt N khớp (vd. "đợt 2")
 * 3. Công trình + số phân biệt (Bình Tân 1 vs 2)
 * 4. Phủ token nội dung (AND mềm)
 * 5. Fuse fuzzy
 */
import Fuse from 'fuse.js'

const DIACRITICS_RE = /[\u0300-\u036f]/g

const TYPE_STOPWORDS = new Set([
  'bao', 'tri', 'baotri', 'maintenance',
  'su', 'co', 'suco', 'incident',
  'sua', 'chua', 'suachua', 'repair',
  'du', 'an', 'duan', 'project',
  'nhan', 'vien', 'nhanvien',
  'vat', 'tu', 'vattu',
  'thiet', 'bi', 'thietbi',
  'cong', 'viec', 'lich', 'tac',
  'hang', 'muc', 'nho',
  'quan', 'ly', 'bien', 'ban',
])

export function removeDiacritics(text) {
  if (!text) return ''
  // đ/Đ không tách được bằng NFD — map thủ công
  return String(text)
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/Ð/g, 'D')
    .normalize('NFD')
    .replace(DIACRITICS_RE, '')
    .toLowerCase()
}

/** Không dấu + bỏ . ' ; giữ / - để khớp mã DH26/0890 */
export function normalizeForMatch(text) {
  if (!text) return ''
  let t = removeDiacritics(text)
  t = t.replace(/[.'ʼ’`]/g, '')
  t = t.replace(/[^\w\s/\-]+/g, ' ')
  return t.replace(/\s+/g, ' ').trim()
}

/** Chuẩn hóa mã để so khớp: bỏ khoảng trắng, thống nhất - và / */
export function normalizeCode(text) {
  if (!text) return ''
  return normalizeForMatch(text).replace(/\s+/g, '').replace(/-/g, '/').toLowerCase()
}

/** Query dạng mã: MLP-26-013, DH26/0890, SC26-T7-82 */
export function looksLikeCode(query) {
  const n = normalizeForMatch(query)
  if (!n) return false
  const compact = n.replace(/\s+/g, '')
  if (/[a-z]+[-/]\d|\d[-/][a-z0-9]|[a-z]{2,}\d{2}[-/]?\d*/i.test(compact)) return true
  if (!/\s/.test(n) && /[a-z]/i.test(compact) && /\d/.test(compact)) return true
  return false
}

/** Mã trên item: search field hoặc phần trước " — " trên title */
export function getItemCode(item) {
  if (!item) return ''
  if (item.search) return String(item.search).trim()
  const title = String(item.title || '').trim()
  if (!title) return ''
  const beforeDash = title.split(/\s+[—–\-]\s+/)[0]?.trim()
  return beforeDash || title
}

export function isExactCodeMatch(item, query) {
  const q = normalizeCode(query)
  if (!q) return false
  const code = normalizeCode(getItemCode(item))
  if (code && code === q) return true
  // Title "DH26/0890 — MINI GO…"
  const titleHead = normalizeCode(String(item?.title || '').split(/\s+[—–\-]\s+/)[0] || '')
  if (titleHead && titleHead === q) return true
  // keywords / search chứa đúng mã
  const hay = [item?.search, item?.keywords, item?.title].filter(Boolean).join(' ')
  const parts = normalizeForMatch(hay).split(/[\s]+/).filter(Boolean)
  return parts.some((p) => normalizeCode(p) === q)
}

export function isPrefixCodeMatch(item, query) {
  const q = normalizeCode(query)
  if (!q || q.length < 3) return false
  const code = normalizeCode(getItemCode(item))
  return Boolean(code && (code.startsWith(q) || code.includes(q)))
}

/**
 * Nếu có khớp mã đúng 100% → chỉ giữ các bản ghi exact.
 * Prefix (MLP-26) → chỉ giữ prefix, không fuzzy.
 */
export function narrowCodeResults(items, query) {
  const list = items || []
  if (!looksLikeCode(query) || !list.length) return list
  const exact = list.filter((item) => isExactCodeMatch(item, query))
  if (exact.length > 0) return exact
  const prefix = list.filter((item) => isPrefixCodeMatch(item, query))
  return prefix.length > 0 ? prefix : list
}

const PLACE_BRANDS = new Set([
  'coopmart', 'coop', 'opmart', 'melinh', 'point', 'tops', 'market',
  'sieu', 'thi', 'benh', 'vien', 'bv', 'cm', 'cop', 'kho', 'mart',
])

/** Query tên người: ≥2 từ, hoặc 1 từ ≥3 ký tự (tên riêng) không phải mã/siêu thị. */
export function looksLikePersonQuery(query) {
  const tokens = tokenizeQuery(query)
  if (!tokens.length) return false
  if (tokens.some((t) => /^\d+$/.test(t))) return false
  if (tokens.some((t) => t === 'dot' || t === 'dotth')) return false
  if (looksLikeCode(query)) return false
  if (tokens.some((t) => PLACE_BRANDS.has(t) || t.startsWith('coop'))) return false
  const alpha = tokens.filter((t) => /[a-z]/.test(t) && t.length >= 2)
  if (alpha.length >= 2) return true
  if (alpha.length === 1 && alpha[0].length >= 3) return true
  return false
}

/** Query lịch sử siêu thị (+ đợt). */
export function looksLikeHistoryQuery(query) {
  const parsed = parseSearchQuery(query)
  if (parsed.batchNum) return true
  const tokens = parsed.tokens || tokenizeQuery(query)
  if (tokens.some((t) => PLACE_BRANDS.has(t) || t.startsWith('coop'))) return true
  // "binh tan" kiểu địa danh ≥2 từ, không phải tên người đã confirm
  if (!looksLikeCode(query) && tokens.length >= 2 && !looksLikePersonQuery(query)) {
    return tokens.every((t) => !/^\d+$/.test(t) || t.length <= 2)
  }
  return false
}

/** Lịch công tác: ẩn trạng thái Chưa bắt đầu (pending) */
const SCHEDULE_HIDDEN_STATUSES = new Set(['pending'])

export function isHiddenScheduleStatus(item) {
  if (!item || item.type !== 'Lịch công tác') return false
  const st = String(item.status || '').toLowerCase()
  return SCHEDULE_HIDDEN_STATUSES.has(st)
}

/**
 * Thu hẹp theo ý định query — tránh Fuse local lẫn loại.
 */
export function narrowByQueryIntent(items, query) {
  let list = items || []
  if (!list.length) return list
  // Luôn ẩn lịch "Chưa bắt đầu"
  list = list.filter((i) => !isHiddenScheduleStatus(i))
  if (looksLikePersonQuery(query)) {
    const tokens = tokenizeQuery(query).filter((t) => t.length >= 2)
    list = list.filter((i) => {
      if (i.type !== 'Lịch công tác') return false
      // Khớp họ tên trước ":" hoặc trong keywords (live đã gắn đúng NV)
      const namePart = String(i.title || '').split(':')[0]
      const hay = normalizeForMatch(`${namePart} ${i.keywords || ''}`)
      return tokens.every((t) => hay.includes(t))
    })
  } else if (looksLikeHistoryQuery(query) && !looksLikeCode(query)) {
    list = list.filter((i) => i.type === 'Lịch sử bảo trì')
  }
  list = narrowCodeResults(list, query)
  return list
}

/** Ngày task (ISO) để sort / hiển thị */
export function itemDateIso(item) {
  if (!item) return ''
  return (
    item.start_date
    || item.end_date
    || (item.updated_at ? String(item.updated_at).slice(0, 10) : '')
    || ''
  )
}

/** Dự án / Hạng mục: ẩn ngày khi chưa bắt đầu / lập kế hoạch */
const PROJECT_LIKE_TYPES = new Set(['Dự án', 'Hạng mục nhỏ'])
const HIDE_DATE_STATUSES = new Set(['pending', 'planning'])

export function formatItemDate(item) {
  if (!item) return ''

  let iso = ''
  if (PROJECT_LIKE_TYPES.has(item.type)) {
    const st = String(item.status || '').toLowerCase()
    if (HIDE_DATE_STATUSES.has(st)) return ''
    // Chỉ hiển thị khi có Ngày bắt đầu (không fallback end/updated)
    iso = item.start_date ? String(item.start_date).slice(0, 10) : ''
  } else {
    iso = itemDateIso(item)
  }

  if (!iso || iso.length < 10) return ''
  const [y, m, d] = iso.slice(0, 10).split('-')
  if (!y || !m || !d) return ''
  return `${d}/${m}/${y}`
}

export function sortByDateDesc(items) {
  return [...(items || [])].sort((a, b) => {
    const da = itemDateIso(a)
    const db = itemDateIso(b)
    if (da !== db) return db.localeCompare(da)
    return (a.title || '').localeCompare(b.title || '', 'vi')
  })
}

/** Lịch công tác theo NV: đang diễn ra / sắp tới trước, rồi quá khứ mới → cũ */
export function sortScheduleNearToday(items) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const todayIso = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0'),
  ].join('-')

  const relevance = (item) => {
    const start = String(item?.start_date || '').slice(0, 10)
    const end = String(item?.end_date || start).slice(0, 10)
    if (start && end && start <= todayIso && todayIso <= end) return todayIso
    if (start && start >= todayIso) return start
    return end || start || ''
  }

  return [...(items || [])].sort((a, b) => {
    const da = relevance(a)
    const db = relevance(b)
    const aFuture = da >= todayIso
    const bFuture = db >= todayIso
    if (aFuture !== bFuture) return aFuture ? -1 : 1
    if (aFuture) {
      if (da !== db) return da.localeCompare(db)
    } else if (da !== db) {
      return db.localeCompare(da)
    }
    return (a.title || '').localeCompare(b.title || '', 'vi')
  })
}

const SCHEDULE_TAB_ORDER = [
  'maintenance', 'incident', 'repair', 'construction', 'project',
]
const SCHEDULE_MIN_PER_TAB = 2

/**
 * Sau sort gần hôm nay: giữ tối thiểu mỗi loại lịch (Bảo trì / Sự cố / …)
 * trước khi cắt limit — tránh Thi công/Dự án nuốt hết slot.
 */
export function diversifyScheduleByTab(items, limit) {
  const list = items || []
  if (limit <= 0) return []
  if (list.length <= limit) return list
  const ordered = sortScheduleNearToday(list)
  const byTab = new Map()
  for (const row of ordered) {
    const tab = row?.tab || 'other'
    if (!byTab.has(tab)) byTab.set(tab, [])
    byTab.get(tab).push(row)
  }
  const out = []
  const seen = new Set()
  const take = (row) => {
    const rid = row?.id
    if (!rid || seen.has(rid) || out.length >= limit) return false
    out.push(row)
    seen.add(rid)
    return true
  }
  for (const tab of SCHEDULE_TAB_ORDER) {
    const bucket = byTab.get(tab) || []
    let taken = 0
    for (const row of bucket) {
      if (taken >= SCHEDULE_MIN_PER_TAB || out.length >= limit) break
      if (take(row)) taken += 1
    }
  }
  for (const [tab, bucket] of byTab) {
    if (SCHEDULE_TAB_ORDER.includes(tab)) continue
    if (bucket[0]) take(bucket[0])
  }
  for (const row of ordered) {
    if (out.length >= limit) break
    take(row)
  }
  return sortScheduleNearToday(out)
}

/** Tách từ khóa — giữ cả số (đợt 2, bình tân 1) */
export function tokenizeQuery(query) {
  const norm = normalizeForMatch(query)
  if (!norm) return []
  return norm.split(/\s+/).filter(Boolean)
}

/**
 * Parse: đợt N, số công trình (Bình Tân 1), token nội dung.
 */
export function parseSearchQuery(query) {
  const tokens = tokenizeQuery(query)
  const used = new Set()
  let batchNum = null
  let placeNum = null

  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i]
    if ((t === 'dot' || t === 'dotth') && tokens[i + 1] && /^\d+$/.test(tokens[i + 1])) {
      batchNum = tokens[i + 1]
      used.add(i)
      used.add(i + 1)
      break
    }
    const m = /^dot(\d+)$/.exec(t)
    if (m) {
      batchNum = m[1]
      used.add(i)
      break
    }
  }

  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    if (used.has(i)) continue
    if (/^\d+$/.test(tokens[i])) {
      placeNum = tokens[i]
      used.add(i)
      break
    }
  }

  const content = tokens.filter((_, i) => !used.has(i))
  const contentTokens = content.filter((t) => !TYPE_STOPWORDS.has(t) && !/^\d+$/.test(t))
  const rankTokens = tokens.filter((t) => !TYPE_STOPWORDS.has(t))

  return {
    tokens,
    needle: normalizeForMatch(query),
    batchNum,
    placeNum,
    contentTokens,
    rankTokens: rankTokens.length ? rankTokens : tokens,
  }
}

/** Enrich items with searchable ASCII fields (does not mutate originals). */
export function enrichForSearch(items) {
  return (items || []).map((item) => {
    const titleNorm = normalizeForMatch(item.title)
    const keywordsNorm = normalizeForMatch(item.keywords)
    const statusNorm = normalizeForMatch(item.status_label)
    const typeNorm = normalizeForMatch(item.type)
    return {
      ...item,
      _titleNorm: titleNorm,
      _keywordsNorm: keywordsNorm,
      _statusNorm: statusNorm,
      _typeNorm: typeNorm,
      _blobNorm: [titleNorm, keywordsNorm, typeNorm, statusNorm].filter(Boolean).join(' '),
    }
  })
}

export function createFuse(items) {
  const enriched = enrichForSearch(items)
  return new Fuse(enriched, {
    keys: [
      { name: '_titleNorm', weight: 0.55 },
      { name: '_keywordsNorm', weight: 0.25 },
      { name: '_typeNorm', weight: 0.12 },
      { name: '_statusNorm', weight: 0.08 },
    ],
    threshold: 0.32,
    distance: 200,
    ignoreLocation: true,
    includeScore: true,
    isCaseSensitive: false,
    minMatchCharLength: 1,
    findAllMatches: true,
    useExtendedSearch: false,
  })
}

/**
 * Điểm xếp hạng (cao = khớp hơn).
 */
export function relevanceScore(item, queryOrParsed, tokensArg = null, fuseScore = null) {
  const parsed = typeof queryOrParsed === 'string'
    ? parseSearchQuery(queryOrParsed)
    : queryOrParsed

  // Backward-compat: old call signature (item, queryNorm, tokens, fuseScore)
  if (tokensArg && Array.isArray(tokensArg) && typeof queryOrParsed === 'string') {
    // queryOrParsed already needle-like; prefer parse from original if possible
  }

  const title = item._titleNorm || normalizeForMatch(item.title)
  const blob = item._blobNorm || [
    title,
    normalizeForMatch(item.keywords),
    normalizeForMatch(item.type),
    normalizeForMatch(item.status_label),
  ].filter(Boolean).join(' ')

  const {
    needle, rankTokens: tokens, contentTokens: content, batchNum, placeNum,
  } = parsed

  if (!needle && !(tokens && tokens.length)) return 0

  let score = 0

  if (title === needle) score += 100
  else if (title.startsWith(needle)) score += 85
  else if (` ${title} `.includes(` ${needle} `)) score += 75
  else if (needle && title.includes(needle)) score += 50

  if (batchNum) {
    const re = new RegExp(`(?:^|\\s)dot\\s*${batchNum}(?:\\s|$)`)
    if (re.test(title)) score += 55
    else if (title.includes(batchNum)) score += 15
    else score -= 25
  }

  if (content && content.length) {
    const hit = content.filter((t) => blob.includes(t)).length
    const ratio = hit / content.length
    score += Math.round(ratio * 50)
    if (hit === content.length && content.every((t) => title.includes(t))) score += 30
    else if (ratio < 0.6) score -= 20
  }

  if (placeNum && content && content.length) {
    const placePhrase = content.join(' ')
    const exactPlace = `${placePhrase} ${placeNum}`
    if (title.includes(exactPlace) || blob.includes(exactPlace)) {
      score += 40
    } else if (placeNum === '1') {
      const higher = new RegExp(`${placePhrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+[2-9]\\d*`)
      if (title.includes(placePhrase) && !higher.test(title)) score += 35
      else if (higher.test(title)) score -= 30
    } else {
      const re = new RegExp(`${placePhrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*${placeNum}`)
      if (re.test(title)) score += 40
      else score -= 20
    }
  }

  if (tokens.length > 1) {
    if (tokens.every((t) => title.includes(t))) score += 25
    else if (tokens.every((t) => blob.includes(t))) score += 12
  } else if (tokens.length === 1 && blob.includes(tokens[0])) {
    score += 15
  }

  const typeNorm = item._typeNorm || normalizeForMatch(item.type)
  if (parsed.tokens.includes('bao') && parsed.tokens.includes('tri')) {
    if (typeNorm === 'bao tri') score += 45
    else if (typeNorm.includes('bao tri')) score += 28
  } else if (typeNorm && parsed.tokens.some((t) => TYPE_STOPWORDS.has(t) && typeNorm.includes(t))) {
    score += 10
  }

  if (typeof fuseScore === 'number' && Number.isFinite(fuseScore)) {
    score += Math.round((1 - Math.min(1, Math.max(0, fuseScore))) * 30)
  }

  return score
}

/**
 * Chạy Fuse + lọc token nội dung + sắp xếp theo relevance.
 * Mã chính xác → chỉ trả exact; mã prefix → chỉ prefix (không fuzzy lan).
 */
export function searchLocal(fuse, query, limit = 25) {
  const parsed = parseSearchQuery(query)
  if (!parsed.needle) return []

  const { contentTokens, rankTokens, needle } = parsed

  // Tra cứu mã: Fuse rộng rồi narrow exact/prefix (không để fuzzy lan)
  const hits = fuse.search(needle, { limit: Math.max(limit * 8, 80) })
  const codeNeedle = normalizeCode(query)
  const codeHits = codeNeedle && codeNeedle !== needle
    ? fuse.search(codeNeedle, { limit: Math.max(limit * 4, 40) })
    : []

  const contentNeedle = contentTokens.join(' ')
  const extra = contentNeedle && contentNeedle !== needle && !looksLikeCode(query)
    ? fuse.search(contentNeedle, { limit: Math.max(limit * 2, 20) })
    : []

  const seen = new Set()
  const mergedHits = []
  for (const hit of [...hits, ...codeHits, ...extra]) {
    const id = hit.item?.id
    if (id && seen.has(id)) continue
    if (id) seen.add(id)
    mergedHits.push(hit)
  }

  const scored = []
  for (const hit of mergedHits) {
    const item = hit.item
    const blob = item._blobNorm || ''

    if (looksLikeCode(query)) {
      if (!isExactCodeMatch(item, query) && !isPrefixCodeMatch(item, query)) continue
    } else if (contentTokens.length >= 2) {
      if (!contentTokens.every((t) => blob.includes(t))) continue
    } else if (contentTokens.length === 1) {
      if (!blob.includes(contentTokens[0])) continue
    } else if (rankTokens.length > 1) {
      const hitCount = rankTokens.filter((t) => blob.includes(t)).length
      if (hitCount < Math.ceil(rankTokens.length * 0.5)) continue
    }

    const score = relevanceScore(item, parsed, null, hit.score)
    scored.push({ item, score })
  }

  scored.sort((a, b) => b.score - a.score || (a.item.title || '').localeCompare(b.item.title || '', 'vi'))
  const ranked = scored.slice(0, limit).map((s) => s.item)
  return narrowCodeResults(ranked, query)
}
