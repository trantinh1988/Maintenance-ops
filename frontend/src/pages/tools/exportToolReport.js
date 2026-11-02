import dayjs from 'dayjs'
import { APP_BRAND_SHORT } from '../../utils/pageTitle'

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function renderSection(section) {
  if (section.type === 'pairs') {
    const rows = (section.rows || [])
      .map((row) => `
        <div class="pair">
          <div class="k">${esc(row.label)}</div>
          <div class="v">${esc(row.value)}</div>
        </div>`)
      .join('')
    return `<section><h3>${esc(section.heading)}</h3><div class="pairs">${rows}</div></section>`
  }
  if (section.type === 'table') {
    const head = (section.columns || []).map((col) => `<th>${esc(col.label)}</th>`).join('')
    const body = (section.rows || []).map((row) => `
      <tr>${(section.columns || []).map((col) => `<td>${esc(row[col.key])}</td>`).join('')}</tr>`).join('')
    return `<section><h3>${esc(section.heading)}</h3><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></section>`
  }
  if (section.type === 'note') {
    return `<p class="note">${esc(section.text)}</p>`
  }
  return ''
}

export function openToolReport({ title, preparedBy, sections }) {
  const now = dayjs().format('DD/MM/YYYY HH:mm')
  const who = preparedBy ? `Người xuất: ${esc(preparedBy)} · ` : ''
  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8"/>
  <title>${esc(title)}</title>
  <style>
    @page { size: A4 portrait; margin: 14mm 12mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: 'Segoe UI', Arial, sans-serif; color: #1f2937; font-size: 12px; }
    header { border-bottom: 3px solid #1677ff; padding-bottom: 10px; margin-bottom: 16px; }
    .brand { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: #64748b; font-weight: 700; }
    h1 { margin: 4px 0 0; font-size: 20px; color: #0f1e3c; }
    .meta { margin-top: 4px; color: #64748b; font-size: 11px; }
    h3 { margin: 0 0 8px; font-size: 13px; color: #0f1e3c; }
    section { margin-bottom: 16px; }
    .pairs { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 16px; }
    .pair { border-bottom: 1px solid #e5e9f0; padding: 4px 0; }
    .k { font-size: 10px; color: #64748b; text-transform: uppercase; letter-spacing: 0.03em; }
    .v { font-weight: 650; margin-top: 1px; }
    table { width: 100%; border-collapse: collapse; }
    th { background: #0f1e3c; color: #fff; text-align: left; font-size: 10px; padding: 6px 7px; }
    td { border-bottom: 1px solid #e5e9f0; padding: 5px 7px; vertical-align: top; }
    tr:nth-child(even) td { background: #f7f9fc; }
    thead { display: table-header-group; }
    .note { color: #334155; background: #f1f5f9; border-left: 3px solid #1677ff; padding: 8px 10px; font-size: 11px; }
    footer { margin-top: 18px; font-size: 10px; color: #94a3b8; text-align: right; }
  </style>
</head>
<body>
  <header>
    <div class="brand">${esc(APP_BRAND_SHORT)} · Tài nguyên · Công cụ kỹ thuật</div>
    <h1>${esc(title)}</h1>
    <div class="meta">${who}Xuất lúc ${esc(now)}</div>
  </header>
  ${(sections || []).map(renderSection).join('')}
  <footer>Báo cáo tính trên trình duyệt — ${esc(now)}</footer>
</body>
</html>`

  const win = window.open('', '_blank', 'width=900,height=800')
  if (!win) {
    return { ok: false, error: 'Trình duyệt đã chặn cửa sổ in. Hãy cho phép popup rồi xuất lại.' }
  }
  win.document.write(html)
  win.document.close()
  win.onload = () => {
    win.focus()
    win.print()
  }
  return { ok: true }
}
