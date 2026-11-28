import api from '../../utils/api'

/**
 * Mở biên bản PDF sự cố qua API có JWT (tránh /media/ bị chặn / 401).
 */
export async function openIncidentConfirmationPdf(incident, messageApi) {
  const incidentId = incident?.id
  if (!incidentId || (!incident?.customer_confirmation_pdf && !incident?.customer_confirmation_pdf_url && !incident?.customer_confirmation_pdf_name)) {
    messageApi?.warning?.('Chưa có biên bản xác nhận')
    return
  }

  const fileName = incident.customer_confirmation_pdf_name || 'bien-ban-xac-nhan.pdf'
  const path = `/incidents/${incidentId}/confirmation-pdf/?inline=1`
  const preOpenedWindow = window.open('', '_blank')

  try {
    const response = await api.get(path, { responseType: 'blob' })
    const contentType = response.headers['content-type'] || 'application/pdf'
    if (String(contentType).includes('application/json')) {
      if (preOpenedWindow && !preOpenedWindow.closed) preOpenedWindow.close()
      messageApi?.error?.('Không tìm thấy file. Vui lòng tải lên lại.')
      return
    }
    // Chỉ dựng blob PDF; loại khác (file cũ tải lên trước khi kiểm %PDF) → nhị phân, không hiển thị / chạy script
    const isPdf = String(contentType).toLowerCase().includes('application/pdf')
    const blob = new Blob([response.data], { type: isPdf ? 'application/pdf' : 'application/octet-stream' })
    const objectUrl = window.URL.createObjectURL(blob)
    if (preOpenedWindow && !preOpenedWindow.closed) {
      preOpenedWindow.location.href = objectUrl
    } else {
      window.open(objectUrl, '_blank', 'noopener,noreferrer')
    }
    setTimeout(() => window.URL.revokeObjectURL(objectUrl), 60_000)
  } catch (error) {
    if (preOpenedWindow && !preOpenedWindow.closed) preOpenedWindow.close()
    console.error('openIncidentConfirmationPdf failed:', error)
    messageApi?.error?.('Không mở được biên bản PDF')
  }
}
