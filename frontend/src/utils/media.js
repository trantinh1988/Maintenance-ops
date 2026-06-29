import api from './api'

export const REPAIR_IMAGE_FIELDS = [
  'before_image',
  'before_image_2',
  'before_image_3',
  'after_image',
  'after_image_2',
  'after_image_3',
]

export const getRepairImageApiPath = (repairId, field) =>
  `/repairs/${repairId}/image/${field}/`

/**
 * Chuẩn hóa URL media (fallback khi chưa load blob qua API).
 */
export const normalizeMediaUrl = (img, urlF) => {
  const src = (urlF || img || '').toString().trim().replace(/\\/g, '/')
  if (!src) return null
  if (src.startsWith('http://') || src.startsWith('https://')) {
    try {
      return new URL(src).pathname
    } catch {
      return src
    }
  }
  if (src.startsWith('/media/')) return src
  if (src.startsWith('media/')) return `/${src}`
  if (src.startsWith('/')) return src
  return `/media/${src}`
}

export const fetchAuthenticatedBlobUrl = async (apiPath) => {
  const response = await api.get(apiPath, {
    responseType: 'blob',
    skipConcurrencyQueue: true,
  })
  return URL.createObjectURL(response.data)
}

export const revokeBlobUrls = (blobMap = {}) => {
  Object.values(blobMap).forEach((url) => {
    if (url?.startsWith?.('blob:')) URL.revokeObjectURL(url)
  })
}

export const loadRepairImageBlobUrls = async (repair) => {
  if (!repair?.id) return {}
  const urls = {}
  await Promise.all(
    REPAIR_IMAGE_FIELDS.map(async (field) => {
      if (!repair[field]) return
      try {
        urls[field] = await fetchAuthenticatedBlobUrl(getRepairImageApiPath(repair.id, field))
      } catch (err) {
        console.warn(`Failed to load repair image ${field}:`, err)
      }
    }),
  )
  return urls
}

export const fetchRepairImageAsDataUrl = async (repairId, field) => {
  try {
    const response = await api.get(getRepairImageApiPath(repairId, field), {
      responseType: 'blob',
      skipConcurrencyQueue: true,
    })
    return await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(reader.result)
      reader.onerror = reject
      reader.readAsDataURL(response.data)
    })
  } catch {
    return null
  }
}
