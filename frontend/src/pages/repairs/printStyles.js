/** CSS dùng chung cho phiếu in sửa chữa / danh sách — nhìn chuyên nghiệp, in A4. */
export const REPAIR_PRINT_BASE_CSS = `
  @page { size: A4; margin: 14mm 12mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 0;
    color: #1a1a1a;
    font-family: "Segoe UI", Tahoma, Arial, sans-serif;
    font-size: 11px;
    line-height: 1.45;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .sheet { max-width: 190mm; margin: 0 auto; }
  .meta-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 10px 0 14px;
  }
  .meta-chip {
    border: 1px solid #d9d9d9;
    background: #fafafa;
    border-radius: 6px;
    padding: 4px 10px;
    font-size: 11px;
  }
  .meta-chip strong { color: #0958d9; margin-right: 4px; }
  .section {
    border: 1px solid #e5e5e5;
    border-radius: 8px;
    margin-bottom: 12px;
    overflow: hidden;
    page-break-inside: avoid;
  }
  .section-head {
    background: #f5f7fa;
    border-bottom: 1px solid #e5e5e5;
    padding: 7px 12px;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.02em;
    text-transform: uppercase;
    color: #262626;
  }
  .section-body { padding: 10px 12px; }
  .grid-2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px 16px;
  }
  .field-label {
    display: block;
    font-size: 10px;
    color: #8c8c8c;
    margin-bottom: 1px;
  }
  .field-value {
    font-size: 12px;
    font-weight: 600;
    color: #141414;
    word-break: break-word;
  }
  .field-value.muted { font-weight: 400; color: #434343; white-space: pre-wrap; }
  .kv-table { width: 100%; border-collapse: collapse; }
  .kv-table th, .kv-table td {
    border-bottom: 1px solid #f0f0f0;
    padding: 7px 4px;
    text-align: left;
    vertical-align: top;
  }
  .kv-table th {
    width: 32%;
    color: #595959;
    font-weight: 500;
    font-size: 11px;
  }
  .kv-table td { font-weight: 600; color: #141414; }
  .status-pill {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 999px;
    background: #e6f4ff;
    color: #0958d9;
    font-weight: 700;
    font-size: 11px;
  }
  .money { color: #135200; font-variant-numeric: tabular-nums; }
  .photo-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }
  .photo-card {
    width: 140px;
    text-align: center;
  }
  .photo-card img {
    width: 140px;
    height: 105px;
    object-fit: contain;
    border: 1px solid #e8e8e8;
    border-radius: 6px;
    background: #fafafa;
  }
  .photo-card span {
    display: block;
    margin-top: 4px;
    font-size: 10px;
    color: #8c8c8c;
  }
  .sign-row {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    gap: 12px;
    margin-top: 22px;
    page-break-inside: avoid;
  }
  .sign-box {
    text-align: center;
    min-height: 90px;
  }
  .sign-box .role {
    font-weight: 700;
    font-size: 11px;
    margin-bottom: 48px;
  }
  .sign-box .line {
    border-top: 1px solid #bfbfbf;
    margin: 0 18px;
    padding-top: 6px;
    font-size: 10px;
    color: #8c8c8c;
  }
  .list-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 10.5px;
  }
  .list-table th, .list-table td {
    border: 1px solid #e0e0e0;
    padding: 6px 8px;
    text-align: left;
    vertical-align: top;
  }
  .list-table th {
    background: #f5f7fa;
    font-weight: 700;
    color: #262626;
  }
  .list-table tr:nth-child(even) td { background: #fcfcfc; }
  .list-table .num, .list-table .right { text-align: right; font-variant-numeric: tabular-nums; }
  .list-table .center { text-align: center; }
  .total-bar {
    margin-top: 10px;
    padding: 10px 12px;
    background: #f6ffed;
    border: 1px solid #b7eb8f;
    border-radius: 8px;
    display: flex;
    justify-content: space-between;
    font-weight: 700;
  }
  .footnote {
    margin-top: 12px;
    font-size: 10px;
    color: #8c8c8c;
  }
`

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
