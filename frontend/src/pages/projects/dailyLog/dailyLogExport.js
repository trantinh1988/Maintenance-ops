/**
 * Xuất Nhật ký công trình (GĐ4): Excel một dòng / Công việc × ngày; PDF mẫu công ty, các ngày liền nhau, nhiều ngày / trang.
 * Dữ liệu = đúng các ngày đang hiện trên tab Nhật ký (khoảng ngày + bộ lọc đang chọn).
 */
import dayjs from 'dayjs'
import { exportStyledListExcel } from '../../../utils/listReportKit'
import { generateHeaderHTML, getHeaderCSS } from '../../../utils/reportLogo'
import { escapeHtml } from '../../assignments/exportReportUtils'
import { fetchWorkPhotoBlob } from '../../tasks/api'
import { dayTitle, entryNotes, progressText, shiftLabel } from './dailyLogModel'

/** Tối đa ảnh nhỏ in trong PDF (mỗi Công việc / cả báo cáo) — ảnh tải qua API nên giới hạn cho nhanh. */
export const PDF_PHOTOS_PER_ENTRY = 6
export const PDF_PHOTOS_TOTAL = 150

const peopleText = (people = []) =>
  people.map((p) => (p.shift && p.shift !== 'N' ? `${p.name} (${shiftLabel(p.shift)})` : p.name)).join(', ')

const notesText = (entry) =>
  entryNotes(entry).map((n) => (n.at ? `${n.at} ${n.text}` : n.text)).join('\n')

const rangeLabel = (from, to) =>
  `${dayjs(from).format('DD/MM/YYYY')} – ${dayjs(to).format('DD/MM/YYYY')}`

const projectLabel = (project) => [project?.code, project?.name].filter(Boolean).join(' · ')

/** Dòng Excel: một dòng / Công việc × ngày (+ dòng «Ghi chú chung công trình» nếu có). */
export function excelRows(days = []) {
  const rows = []
  for (const day of days) {
    const date = dayjs(day.date).format('DD/MM/YYYY')
    const g = day.general
    if (g && (g.lines?.length || g.photos?.length || g.done)) {
      rows.push({
        date,
        task: 'Ghi chú chung công trình',
        path: '',
        people: '',
        progress: '',
        done: g.done ? `Đã làm${g.done_by ? ` · ${g.done_by}` : ''}` : '',
        note: (g.lines || []).map((n) => (n.at ? `${n.at} ${n.text}` : n.text)).join('\n'),
        photos: g.photos?.length || 0,
        state: '',
      })
    }
    for (const e of day.entries || []) {
      rows.push({
        date,
        task: e.task_name,
        path: e.path || '',
        people: peopleText(e.people),
        progress: progressText(e.progress),
        done: e.done ? `Đã làm${e.done_by ? ` · ${e.done_by}` : ''}` : '',
        note: notesText(e),
        photos: e.photos?.length || 0,
        state: e.missing ? 'Chưa có nhật ký' : '',
      })
    }
  }
  return rows
}

const EXCEL_COLUMNS = [
  { key: 'date', label: 'Ngày', width: 12, align: 'center' },
  { key: 'task', label: 'Công việc', width: 30 },
  { key: 'path', label: 'Giai đoạn / hạng mục', width: 26 },
  { key: 'people', label: 'Người làm (ca)', width: 30 },
  { key: 'progress', label: '% trước → sau', width: 14, align: 'center' },
  { key: 'done', label: 'Đã làm', width: 18 },
  { key: 'note', label: 'Ghi chú', width: 50 },
  { key: 'photos', label: 'Số ảnh', width: 8, align: 'center' },
  { key: 'state', label: 'Tình trạng', width: 16 },
]

export async function exportDailyLogExcel({ project, data, days }) {
  const rows = excelRows(days)
  return exportStyledListExcel({
    title: 'NHẬT KÝ CÔNG TRÌNH',
    filenamePrefix: `NhatKy_${project?.code || 'DuAn'}`,
    metaItems: [
      { label: 'Dự án', value: projectLabel(project) || '—' },
      { label: 'Khoảng ngày', value: rangeLabel(data.from, data.to) },
    ],
    columns: EXCEL_COLUMNS,
    rows,
    sumLabel: `Tổng cộng (${rows.length} dòng)`,
  })
}

const blobToDataUrl = async (blobUrl) => {
  const blob = await fetch(blobUrl).then((r) => r.blob())
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

/** Ảnh nhỏ → data URL (cửa sổ in không gọi được API có JWT). Lỗi ảnh nào bỏ ảnh đó. */
async function loadThumbs(days) {
  const ids = []
  for (const day of days) {
    for (const p of (day.general?.photos || []).slice(0, PDF_PHOTOS_PER_ENTRY)) ids.push(p.id)
    for (const e of day.entries || []) {
      for (const p of (e.photos || []).slice(0, PDF_PHOTOS_PER_ENTRY)) ids.push(p.id)
    }
  }
  const wanted = ids.slice(0, PDF_PHOTOS_TOTAL)
  const map = {}
  let next = 0
  const worker = async () => {
    while (next < wanted.length) {
      const id = wanted[next++]
      try {
        const url = await fetchWorkPhotoBlob(id, 'thumb')
        try { map[id] = await blobToDataUrl(url) } finally { URL.revokeObjectURL(url) }
      } catch { /* bỏ ảnh lỗi */ }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  return map
}

const photosHtml = (photos = [], thumbs) => {
  if (!photos.length) return ''
  const shown = photos.slice(0, PDF_PHOTOS_PER_ENTRY).filter((p) => thumbs[p.id])
  const more = photos.length - shown.length
  const imgs = shown
    .map((p) => `<figure><img src="${thumbs[p.id]}" alt="" />${p.at ? `<figcaption>${escapeHtml(p.at)}</figcaption>` : ''}</figure>`)
    .join('')
  return `<div class="photos">${imgs}${more > 0 ? `<span class="more">+${more} ảnh</span>` : ''}</div>`
}

const notesHtml = (notes = []) => (notes.length
  ? `<ul class="notes">${notes.map((n) => `<li>${n.at ? `<b>${escapeHtml(n.at)}</b> ` : ''}${escapeHtml(n.text)}</li>`).join('')}</ul>`
  : '')

const entryHtml = (e, thumbs) => {
  const tags = [
    e.done ? `<span class="tag ok">✓ Đã làm${e.done_by ? ` · ${escapeHtml(e.done_by)}` : ''}</span>` : '',
    progressText(e.progress) ? `<span class="tag">${escapeHtml(progressText(e.progress))}</span>` : '',
    e.missing ? '<span class="tag warn">Chưa có nhật ký</span>' : '',
  ].join('')
  const people = peopleText(e.people)
  return `
    <div class="entry">
      <div class="entry-head">
        <div><div class="task">${escapeHtml(e.task_name)}</div>${e.path ? `<div class="path">${escapeHtml(e.path)}</div>` : ''}</div>
        <div class="tags">${tags}</div>
      </div>
      ${people ? `<div class="people">Người làm: ${escapeHtml(people)}</div>` : ''}
      ${notesHtml(entryNotes(e))}
      ${photosHtml(e.photos, thumbs)}
    </div>`
}

const dayHtml = (day, thumbs) => {
  const g = day.general
  const general = g && (g.lines?.length || g.photos?.length || g.done)
    ? `<div class="general"><div class="label">Ghi chú chung công trình${g.done ? ` <span class="tag ok">✓ Đã làm${g.done_by ? ` · ${escapeHtml(g.done_by)}` : ''}</span>` : ''}</div>${notesHtml(g.lines || [])}${photosHtml(g.photos, thumbs)}</div>`
    : ''
  const entries = (day.entries || []).map((e) => entryHtml(e, thumbs)).join('')
  return `
    <section class="day">
      <div class="day-head">
        <div class="day-title">${escapeHtml(dayTitle(day.date))}</div>
        <div class="day-meta">${day.entries.length} công việc · ${day.people_count} người${day.missing ? ` · ${day.missing} chưa có nhật ký` : ''}</div>
      </div>
      ${general}
      ${entries || '<p class="empty">Không có công việc trong ngày.</p>'}
    </section>`
}

const PRINT_CSS = `
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #222; font-size: 12px; margin: 0; }
  @page { size: A4 portrait; margin: 12mm; }
  .summary { font-size: 12px; color: #555; margin: 0 0 10px; }
  .day { margin-bottom: 14px; }
  .header { margin-bottom: 12px; padding-bottom: 10px; }
  .header h1 { font-size: 18px; }
  .day-head { break-after: avoid; page-break-after: avoid; display: flex; justify-content: space-between; align-items: baseline; gap: 12px; border-bottom: 1px solid #d9d9d9; padding-bottom: 6px; margin-bottom: 8px; }
  .day-title { font-size: 15px; font-weight: 700; }
  .day-meta { font-size: 11px; color: #666; text-align: right; }
  .general { background: #fafafa; border: 1px dashed #d9d9d9; border-radius: 6px; padding: 6px 8px; margin-bottom: 8px; }
  .general .label { font-weight: 600; color: #555; margin-bottom: 2px; }
  .entry { border: 1px solid #e5e5e5; border-radius: 6px; padding: 6px 8px; margin-bottom: 6px; break-inside: avoid; page-break-inside: avoid; }
  .entry-head { display: flex; justify-content: space-between; gap: 8px; }
  .task { font-weight: 600; }
  .path { font-size: 11px; color: #777; }
  .tags { display: flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end; align-items: flex-start; }
  .tag { font-size: 11px; border: 1px solid #d9d9d9; border-radius: 4px; padding: 0 5px; white-space: nowrap; }
  .tag.ok { color: #389e0d; border-color: #b7eb8f; }
  .tag.warn { color: #d46b08; border-color: #ffd591; }
  .people { font-size: 11px; color: #555; margin-top: 2px; }
  .notes { margin: 4px 0 0; padding-left: 16px; }
  .notes li { margin: 1px 0; white-space: pre-wrap; }
  .photos { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; align-items: flex-end; }
  .photos figure { margin: 0; width: 96px; }
  .photos img { width: 96px; height: 72px; object-fit: cover; border-radius: 3px; display: block; }
  .photos figcaption { font-size: 9px; color: #777; text-align: center; }
  .photos .more { font-size: 11px; color: #777; }
  .empty { color: #888; font-style: italic; }
  .sign { break-inside: avoid; page-break-inside: avoid; display: flex; justify-content: space-around; text-align: center; margin-top: 18px; min-height: 70px; font-size: 12px; }
  .sign i { font-size: 10px; color: #777; }
`

/**
 * PDF / In: mở cửa sổ ngay trong cú bấm (trình duyệt chặn cửa sổ mở sau khi chờ tải ảnh), rồi ghi nội dung.
 * @param {{project, data, days, withPhotos?: boolean, mode?: 'pdf'|'print'}} opts
 */
export async function printDailyLog({ project, data, days, withPhotos = true }) {
  if (!days?.length) return { ok: false, reason: 'empty' }
  const win = window.open('', '_blank')
  if (!win) return { ok: false, reason: 'popup_blocked' }
  win.document.write('<p style="font-family:sans-serif;padding:24px">Đang tạo nhật ký…</p>')
  try {
    const [headerHtml, thumbs] = await Promise.all([
      generateHeaderHTML({
        title: 'NHẬT KÝ CÔNG TRÌNH',
        subtitle: escapeHtml(projectLabel(project)),
        exportDate: dayjs().format('DD/MM/YYYY HH:mm'),
      }),
      withPhotos ? loadThumbs(days) : Promise.resolve({}),
    ])
    const missing = days.reduce((n, d) => n + (d.missing || 0), 0)
    const summary = `<p class="summary">${escapeHtml(rangeLabel(data.from, data.to))} · ${days.length} ngày${missing ? ` · ${missing} dòng chưa có nhật ký` : ''}</p>`
    const sign = `<div class="sign">
        <div><b>Người lập</b><br /><i>(Ký, ghi rõ họ tên)</i></div>
        <div><b>Phụ trách dự án</b><br /><i>(Ký, ghi rõ họ tên)</i></div>
      </div>`
    const pages = `${headerHtml}${summary}${days.map((d) => dayHtml(d, thumbs)).join('')}${sign}`
    const html = `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8" />
      <title>Nhật ký công trình ${escapeHtml(project?.code || '')} ${escapeHtml(rangeLabel(data.from, data.to))}</title>
      <style>${getHeaderCSS()}${PRINT_CSS}</style></head><body>${pages}</body></html>`
    win.document.open()
    win.document.write(html)
    win.document.close()
    setTimeout(() => win.print(), 400)
    return { ok: true, count: days.length }
  } catch (err) {
    win.close()
    throw err
  }
}
