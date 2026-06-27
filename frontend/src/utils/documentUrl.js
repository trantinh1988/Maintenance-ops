/**
 * Resolve a project task document URL for opening in the browser.
 * Returns null when the stored value is only a bare filename (invalid relative href).
 */
export const resolveDocumentHref = (doc) => {
  const raw = doc?.file_url || doc?.url
  if (!raw) return null

  const trimmed = String(raw).trim()
  if (!trimmed) return null

  if (/^https?:\/\//i.test(trimmed)) return trimmed

  if (trimmed.startsWith('/')) return trimmed

  if (trimmed.startsWith('media/')) return `/${trimmed}`

  // Path with slash but no leading slash — treat as media-relative.
  if (trimmed.includes('/')) return `/${trimmed.replace(/^\/+/, '')}`

  // Bare filename — must not be used as href (browser resolves against /projects/:id/).
  return null
}

/**
 * Open a project document: direct URL when valid, otherwise authenticated API download.
 */
export const openProjectDocument = async (doc, api, message) => {
  const href = resolveDocumentHref(doc)
  if (href) {
    window.open(href, '_blank', 'noopener,noreferrer')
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
    console.error(error)
    message?.error?.('Không mở được tài liệu. File có thể chưa được tải lên.')
    throw error
  }
}

export const canOpenProjectDocument = (doc) =>
  Boolean(resolveDocumentHref(doc) || doc?.id)
