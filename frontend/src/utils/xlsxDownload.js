import api from './api'

const MAX_BYTES = 8 * 1024 * 1024

function apiRoot() {
  return String(api.defaults.baseURL || '/api').replace(/\/$/, '')
}

/**
 * Tải workbook .xlsx bằng URL HTTP thật.
 * Chrome chặn `XLSX.writeFile` (blob:) khi trang mở bằng http://.
 */
export async function downloadXlsxWorkbook(XLSX, workbook, filename) {
  const written = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })
  const bytes = written instanceof ArrayBuffer ? new Uint8Array(written) : written
  if (!bytes?.byteLength) {
    throw new Error('Không tạo được file Excel')
  }
  if (bytes.byteLength > MAX_BYTES) {
    throw new Error('File Excel quá lớn (tối đa 8 MB)')
  }
  const response = await api.post(
    `/downloads/xlsx-ticket/?filename=${encodeURIComponent(filename)}`,
    new Blob([bytes], { type: 'application/octet-stream' }),
    {
      headers: { 'Content-Type': 'application/octet-stream' },
      transformRequest: [(data) => data],
      timeout: 60000,
    },
  )
  const ticket = response.data?.ticket
  if (!ticket) {
    throw new Error('Không tạo được file tải xuống')
  }
  const anchor = document.createElement('a')
  anchor.href = `${apiRoot()}/downloads/xlsx-file/${ticket}/`
  anchor.rel = 'noopener'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
}
