/**
 * Project task document open/download helpers.
 * Uploaded files always go through the authenticated API — not /media/ direct links.
 */
export const isExternalDocumentLink = (doc) => {
  const raw = String(doc?.url || doc?.file_url || '').trim()
  return /^https?:\/\//i.test(raw)
}

export const canOpenProjectDocument = (doc) =>
  Boolean(doc?.id || isExternalDocumentLink(doc))

/**
 * Open a project document in a new tab.
 */
export const openProjectDocument = async (doc, api, message) => {
  if (isExternalDocumentLink(doc)) {
    const url = String(doc.url || doc.file_url).trim()
    window.open(url, '_blank', 'noopener,noreferrer')
    return
  }

  if (!doc?.id) {
    message?.error?.('Không mở được tài liệu')
    return
  }

  const isPdf = String(doc.name || '').toLowerCase().endsWith('.pdf')
  try {
    const response = await api.get(`/project-task-documents/${doc.id}/download/`, {
      params: { inline: isPdf ? '1' : '0' },
      responseType: 'blob',
    })
    const contentType = response.headers['content-type'] || 'application/octet-stream'
    const blob = new Blob([response.data], { type: contentType })
    const objectUrl = window.URL.createObjectURL(blob)
    window.open(objectUrl, '_blank', 'noopener,noreferrer')
    setTimeout(() => window.URL.revokeObjectURL(objectUrl), 60_000)
  } catch (error) {
    console.error('openProjectDocument failed:', error)
    const status = error?.response?.status
    if (status === 404) {
      message?.error?.('Không tìm thấy file. Vui lòng tải lên lại tài liệu.')
    } else {
      message?.error?.('Không mở được tài liệu')
    }
    throw error
  }
}

/** @deprecated Use openProjectDocument — kept for compatibility */
export const resolveDocumentHref = () => null
