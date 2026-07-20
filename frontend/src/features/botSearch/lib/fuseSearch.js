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

/** Không dấu + bỏ . ' để Co.opmart ≈ coopmart */
export function normalizeForMatch(text) {
  if (!text) return ''
  let t = removeDiacritics(text)
  t = t.replace(/[.'ʼ’`]/g, '')
  t = t.replace(/[^\w\s]+/g, ' ')
  return t.replace(/\s+/g, ' ').trim()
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
 */
export function searchLocal(fuse, query, limit = 25) {
  const parsed = parseSearchQuery(query)
  if (!parsed.needle) return []

  const { contentTokens, rankTokens, needle } = parsed
  const hits = fuse.search(needle, { limit: Math.max(limit * 4, 40) })

  // Fuse với cả cụm nội dung (không gồm "bao tri") để bắt công trình tốt hơn
  const contentNeedle = contentTokens.join(' ')
  const extra = contentNeedle && contentNeedle !== needle
    ? fuse.search(contentNeedle, { limit: Math.max(limit * 2, 20) })
    : []

  const seen = new Set()
  const mergedHits = []
  for (const hit of [...hits, ...extra]) {
    const id = hit.item?.id
    if (id && seen.has(id)) continue
    if (id) seen.add(id)
    mergedHits.push(hit)
  }

  const scored = []
  for (const hit of mergedHits) {
    const item = hit.item
    const blob = item._blobNorm || ''

    if (contentTokens.length >= 2) {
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
  return scored.slice(0, limit).map((s) => s.item)
}
