/**
 * Logic thuần của Trợ lý tra cứu: đọc markdown giới hạn của câu trả lời, định dạng ô bảng, đường dẫn an toàn.
 *
 * Câu trả lời của Gemini KHÔNG được hiển thị bằng HTML: chỉ nhận đậm / nghiêng / mã, gạch đầu dòng,
 * danh sách số, bảng markdown nhỏ; không có ảnh, không có link (chống lộ dữ liệu qua link / ảnh do câu
 * trả lời bị chèn chỉ thị). Đường dẫn mở bản ghi chỉ lấy từ bảng kết quả của backend và chỉ là đường dẫn nội bộ.
 */

const TABLE_ROW = /^\s*\|.*\|\s*$/
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/
const BULLET = /^\s*[-*•]\s+(.*)$/
const NUMBERED = /^\s*(\d+)[.)]\s+(.*)$/
const SUB_BULLET = /^\s{2,}[-*•]\s+(.*)$/
const HEADING = /^\s*#{1,4}\s+(.*)$/
const INLINE = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g

function splitRow(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim())
}

/**
 * Câu trả lời → khối: { type: 'p' | 'h' | 'ul' | 'ol' | 'table', ... }.
 * ol giữ số đầu (`start`) — các bước chia nhóm bằng tiêu đề / gạch đầu dòng vẫn đánh số tiếp (4. 5. …);
 * gạch đầu dòng thụt vào ngay dưới một bước = ý con của bước đó (`subs[i]`).
 */
export function parseAnswer(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  let paragraph = []
  let list = null

  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ type: 'p', text: paragraph.join(' ') })
    paragraph = []
  }
  const flushList = () => {
    if (list) blocks.push(list)
    list = null
  }

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (!line.trim()) {
      flushParagraph()
      flushList()
      continue
    }
    if (TABLE_ROW.test(line) && TABLE_SEPARATOR.test(lines[i + 1] || '')) {
      flushParagraph()
      flushList()
      const header = splitRow(line)
      const rows = []
      i += 2
      while (i < lines.length && TABLE_ROW.test(lines[i])) {
        rows.push(splitRow(lines[i]))
        i += 1
      }
      i -= 1
      blocks.push({ type: 'table', header, rows })
      continue
    }
    const heading = line.match(HEADING)
    if (heading) {
      flushParagraph()
      flushList()
      blocks.push({ type: 'h', text: heading[1] })
      continue
    }
    const sub = line.match(SUB_BULLET)
    if (sub && list && list.type === 'ol' && list.items.length) {
      const last = list.items.length - 1
      list.subs[last] = [...(list.subs[last] || []), sub[1]]
      continue
    }
    const bullet = line.match(BULLET)
    const numbered = line.match(NUMBERED)
    if (bullet || numbered) {
      flushParagraph()
      const type = bullet ? 'ul' : 'ol'
      if (!list || list.type !== type) {
        flushList()
        list = { type, items: [], subs: {}, start: numbered ? Number(numbered[1]) || 1 : undefined }
      }
      list.items.push(bullet ? bullet[1] : numbered[2])
      continue
    }
    if (list && /^\s{2,}\S/.test(line)) {
      list.items[list.items.length - 1] += ` ${line.trim()}`
      continue
    }
    flushList()
    paragraph.push(line.trim())
  }
  flushParagraph()
  flushList()
  return blocks
}

/** Chữ trong một dòng → đoạn: { text, bold?, italic?, code? } */
export function parseInline(text) {
  const out = []
  const source = String(text || '')
  let last = 0
  source.replace(INLINE, (match, _group, offset) => {
    if (offset > last) out.push({ text: source.slice(last, offset) })
    if (match.startsWith('**') || match.startsWith('__')) out.push({ text: match.slice(2, -2), bold: true })
    else if (match.startsWith('`')) out.push({ text: match.slice(1, -1), code: true })
    else out.push({ text: match.slice(1, -1), italic: true })
    last = offset + match.length
    return match
  })
  if (last < source.length) out.push({ text: source.slice(last) })
  return out
}

/** Chỉ đường dẫn nội bộ của ứng dụng ("/incidents?id=1"), không nhận "//host" hay "http:". */
export function safeAppPath(value) {
  const path = String(value || '')
  return path.startsWith('/') && !path.startsWith('//') && !path.includes('\\') ? path : ''
}

// ---------- Trích dẫn tài liệu ----------
// Gemini ghi nguồn dạng "(Tên tài liệu, tr. N)". Chỉ biến thành link khi tên khớp một tài liệu có trong bảng
// nguồn backend trả về (id lấy từ backend, không từ chữ của Gemini).

const RESOURCE_DOC_LINK = /^\/resources\/(operation|system-info)\?doc=(\d+)(?:&page=(\d+))?$/
const CITATION_GROUP = /\(([^()]{2,400})\)/g
const CITATION_PAGE = /^(.*?)[,\s]+(?:tr\.?|trang|p\.?|page)\s*(\d{1,5})(?:\s*[–-]\s*\d{1,5})?\s*$/i

export function foldName(value) {
  return String(value || '')
    .replace(/\.(pdf|docx?|xlsx?|jpe?g|png)$/i, '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^0-9a-z]+/g, ' ')
    .trim()
}

/** Tài liệu trong các bảng nguồn của câu trả lời: [{ id, name, pagePath }] (không trùng id). */
export function citationSources(tables) {
  const byId = new Map()
  for (const table of tables || []) {
    const linkKey = table.link_key || 'link'
    for (const row of table.rows || []) {
      const match = String(row?.[linkKey] || '').match(RESOURCE_DOC_LINK)
      if (!match || byId.has(Number(match[2]))) continue
      byId.set(Number(match[2]), { id: Number(match[2]), name: String(row.document || ''), pagePath: `/resources/${match[1]}` })
    }
  }
  return [...byId.values()].filter((doc) => foldName(doc.name))
}

function findSource(name, sources) {
  const key = foldName(name)
  if (key.length < 3) return null
  return sources.find((doc) => foldName(doc.name) === key)
    || sources.find((doc) => foldName(doc.name).includes(key) || key.includes(foldName(doc.name)))
    || null
}

/** Chữ → đoạn: { text } hoặc { text, cite: { id, name, page } } cho từng nguồn trong ngoặc khớp tài liệu. */
export function splitCitations(text, sources) {
  const source = String(text || '')
  if (!sources?.length || !source.includes('(')) return [{ text: source }]
  const out = []
  let last = 0
  source.replace(CITATION_GROUP, (whole, inner, offset) => {
    const segments = inner.split(';')
    const parsed = segments.map((segment) => {
      const match = segment.match(CITATION_PAGE)
      const name = (match ? match[1] : segment).trim()
      const doc = findSource(name, sources)
      return doc ? { segment, doc, page: match ? Number(match[2]) : null } : { segment }
    })
    if (!parsed.some((item) => item.doc)) return whole
    if (offset > last) out.push({ text: source.slice(last, offset) })
    out.push({ text: '(' })
    parsed.forEach((item, index) => {
      if (index) out.push({ text: ';' })
      if (item.doc) out.push({ text: item.segment, cite: { id: item.doc.id, name: item.doc.name, page: item.page } })
      else out.push({ text: item.segment })
    })
    out.push({ text: ')' })
    last = offset + whole.length
    return whole
  })
  if (last < source.length) out.push({ text: source.slice(last) })
  return out
}

const MONEY = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 })
const NUMBER = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })

export function formatCell(value, type) {
  if (value == null || value === '') return ''
  if (type === 'money' && Number.isFinite(Number(value))) return `${MONEY.format(Number(value))} đ`
  if (type === 'number' && Number.isFinite(Number(value))) return NUMBER.format(Number(value))
  return String(value)
}

export const POLL_INTERVAL_MS = 1000
// Một lượt tối đa ~150 giây ở máy chủ; chờ thêm một chút rồi báo lỗi.
export const POLL_TIMEOUT_MS = 200000

export const MODEL_LABELS = {
  'gemini-3.8-flash': 'Gemini 3.8 Flash',
  'gemini-3.6-flash': 'Gemini 3.6 Flash',
  'gemini-3.5-flash-lite': 'Gemini 3.5 Flash Lite',
  'gemini-3.1-flash-lite': 'Gemini 3.1 Flash Lite',
}

export const modelLabel = (name) => MODEL_LABELS[name] || name || ''
