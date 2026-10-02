import api from '../../utils/api'
import { resourceFileExt } from './constants'

const MIME_BY_EXT = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

export function resourceDownloadPath(id, inline = false) {
  const query = inline ? '?inline=1' : ''
  return `/resource-files/${id}/download/${query}`
}

export async function fetchResourceBlob(record, inline = false) {
  const response = await api.get(resourceDownloadPath(record.id, inline), {
    responseType: 'blob',
    skipConcurrencyQueue: true,
  })
  const headerType = response.headers?.['content-type'] || ''
  if (String(headerType).includes('application/json')) {
    throw new Error('Không tìm thấy file')
  }
  const ext = resourceFileExt(record.name || record.file || '')
  const type = headerType && !headerType.includes('octet-stream')
    ? headerType
    : (MIME_BY_EXT[ext] || 'application/octet-stream')
  return new Blob([response.data], { type })
}

export function triggerBlobDownload(blob, fileName) {
  const objectUrl = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = fileName || 'tai-lieu'
  anchor.rel = 'noopener noreferrer'
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000)
}
