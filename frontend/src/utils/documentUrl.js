/**
 * Project task document open/download helpers.
 * Uploaded files always go through the authenticated API — not /media/ direct links.
 */

const isHttpUrl = (value) => /^https?:\/\//i.test(String(value || '').trim())

/** True only for external web links (Google Drive, SharePoint, …), not uploaded /media/ files. */
export const isExternalDocumentLink = (doc) => {
  if (doc?.doc_type === 'file') return false

  const raw = String(doc?.url || '').trim()
  if (!isHttpUrl(raw)) return false

  try {
    const { pathname } = new URL(raw)
    if (pathname.startsWith('/media/')) return false
  } catch {
    return false
  }

  return true
}

export const canOpenProjectDocument = (doc) =>
  Boolean(doc?.id || isExternalDocumentLink(doc))

const getDocumentDownloadPath = (doc) => {
  if (doc?._downloadEndpoint === 'project-files') {
    return `/project-files/${doc.id}/download/`
  }
  return `/project-task-documents/${doc.id}/download/`
}

/**
 * Open a project document in a new tab.
 */
export const openProjectDocument = async (doc, api, message) => {
  if (isExternalDocumentLink(doc)) {
    window.open(String(doc.url).trim(), '_blank', 'noopener,noreferrer')
    return
  }

  if (!doc?.id) {
    message?.error?.('Không mở được tài liệu')
    return
  }

  const isPdf = String(doc.name || '').toLowerCase().endsWith('.pdf')
  const downloadUrl = getDocumentDownloadPath(doc)
  // Mobile browsers thường chặn window.open nếu gọi sau await.
  const preOpenedWindow = window.open('', '_blank', 'noopener,noreferrer')

  try {
    const response = await api.get(downloadUrl, {
      params: { inline: isPdf ? '1' : '0' },
      responseType: 'blob',
    })

    const contentType = response.headers['content-type'] || 'application/octet-stream'
    if (contentType.includes('application/json')) {
      message?.error?.('Không tìm thấy file. Vui lòng tải lên lại tài liệu.')
      return
    }

    const blob = new Blob([response.data], { type: contentType })
    const objectUrl = window.URL.createObjectURL(blob)

    if (preOpenedWindow) {
      preOpenedWindow.location.href = objectUrl
    } else {
      const anchor = document.createElement('a')
      anchor.href = objectUrl
      anchor.target = '_blank'
      anchor.rel = 'noopener noreferrer'
      anchor.click()
    }

    setTimeout(() => window.URL.revokeObjectURL(objectUrl), 60_000)
  } catch (error) {
    if (preOpenedWindow && !preOpenedWindow.closed) {
      preOpenedWindow.close()
    }
    console.error('openProjectDocument failed:', downloadUrl, error)
    const status = error?.response?.status
    if (status === 404) {
      message?.error?.('Không tìm thấy file. Vui lòng tải lên lại tài liệu.')
    } else {
      message?.error?.('Không mở được tài liệu')
    }
  }
}

/** @deprecated Use openProjectDocument */
export const resolveDocumentHref = () => null
