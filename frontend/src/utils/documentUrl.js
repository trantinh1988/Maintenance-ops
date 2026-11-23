/**
 * Project task document open/download helpers.
 * Uploaded files always go through the authenticated API — not /media/ direct links.
 */

const isHttpUrl = (value) => /^https?:\/\//i.test(String(value || '').trim())
const isIOS = () => /iPad|iPhone|iPod/i.test(window.navigator.userAgent || '')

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
  if (doc?._downloadEndpoint === 'construction-work-files') {
    return `/construction-work-files/${doc.id}/download/`
  }
  if (doc?._downloadEndpoint === 'resource-files') {
    return `/resource-files/${doc.id}/download/`
  }
  return `/project-task-documents/${doc.id}/download/`
}

const escapeHtml = (value) => String(value || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;')

const isPreviewableContentType = (contentType = '', fileName = '') => {
  const lowerType = String(contentType).toLowerCase()
  const lowerName = String(fileName).toLowerCase()

  if (lowerType.includes('application/pdf')) return true
  if (lowerType.startsWith('image/')) return true
  if (lowerType.startsWith('text/')) return true
  if (lowerName.endsWith('.pdf')) return true
  if (lowerName.endsWith('.png') || lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg') || lowerName.endsWith('.webp') || lowerName.endsWith('.gif')) return true

  return false
}

const triggerDownload = (objectUrl, fileName) => {
  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = fileName || 'tai-lieu'
  anchor.rel = 'noopener noreferrer'
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
}

const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onloadend = () => resolve(String(reader.result || ''))
  reader.onerror = () => reject(new Error('Không chuyển được file sang data URL'))
  reader.readAsDataURL(blob)
})

const writePreviewPage = (win, objectUrl, fileName) => {
  if (!win || win.closed) return false

  const safeFileName = escapeHtml(fileName || 'Tài liệu')
  const safeUrl = escapeHtml(objectUrl)

  win.document.open()
  win.document.write(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeFileName}</title>
  <style>
    html, body { margin: 0; height: 100%; background: #111; color: #fff; font-family: Arial, sans-serif; }
    .bar { height: 44px; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 10px; background: #1f1f1f; box-sizing: border-box; }
    .name { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 70vw; }
    .actions { display: inline-flex; gap: 6px; }
    .actions button, .actions a { color: #fff; background: transparent; text-decoration: none; font-size: 13px; border: 1px solid #666; padding: 4px 8px; border-radius: 6px; }
    .actions button:active, .actions a:active { opacity: 0.8; }
    iframe { width: 100%; height: calc(100% - 44px); border: 0; background: #fff; }
  </style>
</head>
<body>
  <div class="bar">
    <div class="name">${safeFileName}</div>
    <div class="actions">
      <button type="button" id="btn-back">Quay lại</button>
      <a href="${safeUrl}" download="${safeFileName}" id="btn-download">Tải xuống</a>
    </div>
  </div>
  <iframe src="${safeUrl}" title="${safeFileName}"></iframe>
  <script>
    (function () {
      var backBtn = document.getElementById('btn-back')
      if (backBtn) {
        backBtn.addEventListener('click', function () {
          try {
            if (window.opener && !window.opener.closed) {
              window.opener.focus()
              window.close()
              return
            }
          } catch (e) {}
          if (window.history.length > 1) {
            window.history.back()
            return
          }
          window.location.href = '/'
        })
      }
    })()
  </script>
</body>
</html>`)
  win.document.close()
  return true
}

const writePdfDataPreviewPage = (win, dataUrl, fileName) => {
  if (!win || win.closed) return false

  const safeFileName = escapeHtml(fileName || 'Tài liệu PDF')
  const safeUrl = escapeHtml(dataUrl)

  win.document.open()
  win.document.write(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeFileName}</title>
  <style>
    html, body { margin: 0; height: 100%; background: #111; color: #fff; font-family: Arial, sans-serif; }
    .bar { height: 44px; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 10px; background: #1f1f1f; box-sizing: border-box; }
    .name { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 66vw; }
    .actions { display: inline-flex; gap: 6px; }
    .actions button, .actions a { color: #fff; background: transparent; text-decoration: none; font-size: 13px; border: 1px solid #666; padding: 4px 8px; border-radius: 6px; }
    .actions button:active, .actions a:active { opacity: 0.8; }
    .viewer { width: 100%; height: calc(100% - 44px); border: 0; background: #fff; }
  </style>
</head>
<body>
  <div class="bar">
    <div class="name">${safeFileName}</div>
    <div class="actions">
      <button type="button" id="btn-back">Quay lại</button>
      <button type="button" id="btn-save">Lưu tệp</button>
    </div>
  </div>
  <embed class="viewer" src="${safeUrl}" type="application/pdf" />
  <script>
    (function () {
      var dataUrl = ${JSON.stringify(dataUrl)}
      var fileName = ${JSON.stringify(fileName || 'tai-lieu.pdf')}

      function backToApp() {
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.focus()
            window.close()
            return
          }
        } catch (e) {}
        if (window.history.length > 1) {
          window.history.back()
          return
        }
        window.location.href = '/'
      }

      async function saveFile() {
        try {
          var response = await fetch(dataUrl)
          var blob = await response.blob()
          var file = new File([blob], fileName, { type: 'application/pdf' })

          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: fileName })
            return
          }

          var link = document.createElement('a')
          link.href = dataUrl
          link.download = fileName
          document.body.appendChild(link)
          link.click()
          document.body.removeChild(link)
        } catch (e) {
          var fallback = document.createElement('a')
          fallback.href = dataUrl
          fallback.target = '_blank'
          fallback.rel = 'noopener noreferrer'
          fallback.click()
        }
      }

      var backBtn = document.getElementById('btn-back')
      if (backBtn) backBtn.addEventListener('click', backToApp)

      var saveBtn = document.getElementById('btn-save')
      if (saveBtn) saveBtn.addEventListener('click', saveFile)
    })()
  </script>
</body>
</html>`)
  win.document.close()
  return true
}

/**
 * Open a project document in a new tab.
 * options.page: PDF mở ở trang này (trình xem PDF của Chrome / Edge / Firefox nhận `#page=N`; iOS bỏ qua).
 */
export const openProjectDocument = async (doc, api, message, options = {}) => {
  if (isExternalDocumentLink(doc)) {
    window.open(String(doc.url).trim(), '_blank', 'noopener,noreferrer')
    return
  }

  if (!doc?.id) {
    message?.error?.('Không mở được tài liệu')
    return
  }

  const fileName = String(doc.name || '').trim() || 'tai-lieu'
  const isPdf = fileName.toLowerCase().endsWith('.pdf')
  const downloadUrl = getDocumentDownloadPath(doc)
  // Mở tab có thể điều khiển được (đặc biệt iOS) trước khi await.
  const preOpenedWindow = window.open('', '_blank')

  try {
    const response = await api.get(downloadUrl, {
      params: { inline: isPdf ? '1' : '0' },
      responseType: 'blob',
    })

    const contentType = response.headers['content-type'] || 'application/octet-stream'
    if (contentType.includes('application/json')) {
      if (preOpenedWindow && !preOpenedWindow.closed) preOpenedWindow.close()
      message?.error?.('Không tìm thấy file. Vui lòng tải lên lại tài liệu.')
      return
    }

    const blob = new Blob([response.data], { type: contentType })
    const objectUrl = window.URL.createObjectURL(blob)

    const canPreview = isPreviewableContentType(contentType, fileName)

    const isPdfContent =
      String(contentType).toLowerCase().includes('application/pdf') ||
      fileName.toLowerCase().endsWith('.pdf')

    if (isPdfContent && preOpenedWindow && !preOpenedWindow.closed) {
      if (isIOS()) {
        // iOS không hỗ trợ blob URL trong iframe, dùng data URL qua embed tag.
        try {
          const dataUrl = await blobToDataUrl(blob)
          if (dataUrl) {
            writePdfDataPreviewPage(preOpenedWindow, dataUrl, fileName)
            setTimeout(() => window.URL.revokeObjectURL(objectUrl), 60_000)
            return
          }
        } catch {
          // Fallback sang preview/download nếu data URL không khả dụng.
        }
      } else {
        // Desktop: dùng blob URL (blob://) trong iframe thay vì data: URL.
        // Các trình duyệt hiện đại (Chrome, Firefox, Edge) chặn điều hướng đến
        // data: URL từ window.open vì lý do bảo mật, khiến PDF không mở được.
        const page = Number(options?.page)
        const viewUrl = Number.isInteger(page) && page > 0 ? `${objectUrl}#page=${page}` : objectUrl
        writePreviewPage(preOpenedWindow, viewUrl, fileName)
        setTimeout(() => window.URL.revokeObjectURL(objectUrl), 60_000)
        return
      }
    }

    if (canPreview && preOpenedWindow && !preOpenedWindow.closed) {
      writePreviewPage(preOpenedWindow, objectUrl, fileName)
    } else {
      triggerDownload(objectUrl, fileName)
      if (preOpenedWindow && !preOpenedWindow.closed) {
        preOpenedWindow.close()
      }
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
