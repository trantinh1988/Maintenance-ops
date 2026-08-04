import { useCallback, useRef, useState } from 'react'
import { message } from 'antd'
import { loadRepairImageBlobUrls, revokeBlobUrls } from '../../../utils/media'
import { AFTER_IMAGE_FIELDS, BEFORE_IMAGE_FIELDS } from '../utils'

export function useRepairImages() {
  const [beforeImageFiles, setBeforeImageFiles] = useState([])
  const [afterImageFiles, setAfterImageFiles] = useState([])
  const [beforeImageDeleted, setBeforeImageDeleted] = useState(false)
  const [afterImageDeleted, setAfterImageDeleted] = useState(false)
  const [beforeImageRemovedSlots, setBeforeImageRemovedSlots] = useState([])
  const [afterImageRemovedSlots, setAfterImageRemovedSlots] = useState([])
  const [serverImageBlobUrls, setServerImageBlobUrls] = useState({})
  const [repairImagesLoading, setRepairImagesLoading] = useState(false)
  const beforeImageFilesRef = useRef([])
  const afterImageFilesRef = useRef([])

  const clearImages = useCallback(() => {
    setRepairImagesLoading(false)
    setServerImageBlobUrls((prev) => {
      revokeBlobUrls(prev)
      return {}
    })
    setBeforeImageFiles((prev) => {
      prev.forEach((f) => {
        if (f?.preview?.startsWith?.('blob:')) URL.revokeObjectURL(f.preview)
      })
      return []
    })
    setAfterImageFiles((prev) => {
      prev.forEach((f) => {
        if (f?.preview?.startsWith?.('blob:')) URL.revokeObjectURL(f.preview)
      })
      return []
    })
    beforeImageFilesRef.current = []
    afterImageFilesRef.current = []
    setBeforeImageDeleted(false)
    setAfterImageDeleted(false)
    setBeforeImageRemovedSlots([])
    setAfterImageRemovedSlots([])
  }, [])

  const loadServerImages = useCallback(async (repair) => {
    setRepairImagesLoading(true)
    try {
      const blobUrls = await loadRepairImageBlobUrls(repair)
      setServerImageBlobUrls(blobUrls)
    } finally {
      setRepairImagesLoading(false)
    }
  }, [])

  const handleBeforeImageInputChange = (e) => {
    const files = e.target.files
    if (!files?.length) return
    const removed = beforeImageRemovedSlots || []
    const serverCount = BEFORE_IMAGE_FIELDS.filter(
      ([field, slotIdx]) => serverImageBlobUrls[field] && !removed[slotIdx],
    ).length
    let added = 0
    for (let i = 0; i < files.length; i++) {
      if (serverCount + beforeImageFilesRef.current.length >= 3) break
      const file = files[i]
      if (!file?.type?.startsWith('image/')) continue
      const preview = URL.createObjectURL(file)
      beforeImageFilesRef.current = [...beforeImageFilesRef.current, { file, preview }].slice(0, 3)
      setBeforeImageFiles([...beforeImageFilesRef.current])
      setBeforeImageDeleted(false)
      added++
    }
    if (added > 0) message.success(`Đã thêm ${added} ảnh trước sửa chữa`)
    e.target.value = ''
  }

  const handleAfterImageInputChange = (e) => {
    const files = e.target.files
    if (!files?.length) return
    const removed = afterImageRemovedSlots || []
    const serverCount = AFTER_IMAGE_FIELDS.filter(
      ([field, slotIdx]) => serverImageBlobUrls[field] && !removed[slotIdx],
    ).length
    let added = 0
    for (let i = 0; i < files.length; i++) {
      if (serverCount + afterImageFilesRef.current.length >= 3) break
      const file = files[i]
      if (!file?.type?.startsWith('image/')) continue
      const preview = URL.createObjectURL(file)
      afterImageFilesRef.current = [...afterImageFilesRef.current, { file, preview }].slice(0, 3)
      setAfterImageFiles([...afterImageFilesRef.current])
      setAfterImageDeleted(false)
      added++
    }
    if (added > 0) message.success(`Đã thêm ${added} ảnh sau sửa chữa`)
    e.target.value = ''
  }

  const appendImagesToFormData = (formData, selectedRepair) => {
    const beforeFilesToSend = beforeImageFilesRef.current || []
    const afterFilesToSend = afterImageFilesRef.current || []

    const beforeKeys = ['before_image', 'before_image_2', 'before_image_3']
    const beforeDeleteKeys = ['delete_before_image', 'delete_before_image_2', 'delete_before_image_3']
    if (beforeImageDeleted) {
      beforeDeleteKeys.forEach((k) => formData.append(k, 'true'))
    } else {
      const beforeRemoved = Array.isArray(beforeImageRemovedSlots) ? beforeImageRemovedSlots : []
      ;[0, 1, 2].forEach((i) => {
        if (beforeRemoved[i]) formData.append(beforeDeleteKeys[i], 'true')
      })
      const isBeforeSlotOccupied = (slotIdx) => {
        const field = BEFORE_IMAGE_FIELDS[slotIdx]?.[0]
        if (!field || beforeRemoved[slotIdx]) return false
        return Boolean(serverImageBlobUrls[field] || selectedRepair?.[field])
      }
      const beforeAvailSlots = [0, 1, 2].filter((i) => !isBeforeSlotOccupied(i))
      beforeFilesToSend.forEach((f, i) => {
        const slot = beforeAvailSlots[i]
        if (slot !== undefined && f?.file instanceof File) {
          formData.append(beforeKeys[slot], f.file)
        }
      })
    }

    const afterKeys = ['after_image', 'after_image_2', 'after_image_3']
    const afterDeleteKeys = ['delete_after_image', 'delete_after_image_2', 'delete_after_image_3']
    if (afterImageDeleted) {
      afterDeleteKeys.forEach((k) => formData.append(k, 'true'))
    } else {
      const afterRemoved = Array.isArray(afterImageRemovedSlots) ? afterImageRemovedSlots : []
      ;[0, 1, 2].forEach((i) => {
        if (afterRemoved[i]) formData.append(afterDeleteKeys[i], 'true')
      })
      const isAfterSlotOccupied = (slotIdx) => {
        const field = AFTER_IMAGE_FIELDS[slotIdx]?.[0]
        if (!field || afterRemoved[slotIdx]) return false
        return Boolean(serverImageBlobUrls[field] || selectedRepair?.[field])
      }
      const afterAvailSlots = [0, 1, 2].filter((i) => !isAfterSlotOccupied(i))
      afterFilesToSend.forEach((f, i) => {
        const slot = afterAvailSlots[i]
        if (slot !== undefined && f?.file instanceof File) {
          formData.append(afterKeys[slot], f.file)
        }
      })
    }

    return { beforeFilesToSend, afterFilesToSend }
  }

  const revokeLocalPreviews = (beforeFiles, afterFiles) => {
    ;(beforeFiles || []).forEach((f) => {
      if (f?.preview?.startsWith?.('blob:')) URL.revokeObjectURL(f.preview)
    })
    ;(afterFiles || []).forEach((f) => {
      if (f?.preview?.startsWith?.('blob:')) URL.revokeObjectURL(f.preview)
    })
  }

  const clearLocalImageFiles = () => {
    beforeImageFilesRef.current = []
    afterImageFilesRef.current = []
    setBeforeImageFiles([])
    setAfterImageFiles([])
    setBeforeImageDeleted(false)
    setAfterImageDeleted(false)
    setBeforeImageRemovedSlots([])
    setAfterImageRemovedSlots([])
  }

  const hasPendingImageChanges = () => {
    const beforeFiles = beforeImageFilesRef.current || []
    const afterFiles = afterImageFilesRef.current || []
    if (beforeFiles.length > 0 || afterFiles.length > 0) return true
    if (beforeImageDeleted || afterImageDeleted) return true
    if ((beforeImageRemovedSlots || []).some(Boolean)) return true
    if ((afterImageRemovedSlots || []).some(Boolean)) return true
    return false
  }

  return {
    beforeImageFiles,
    afterImageFiles,
    beforeImageDeleted,
    afterImageDeleted,
    beforeImageRemovedSlots,
    afterImageRemovedSlots,
    serverImageBlobUrls,
    repairImagesLoading,
    setBeforeImageDeleted,
    setAfterImageDeleted,
    setBeforeImageRemovedSlots,
    setAfterImageRemovedSlots,
    setBeforeImageFiles,
    setAfterImageFiles,
    beforeImageFilesRef,
    afterImageFilesRef,
    clearImages,
    loadServerImages,
    handleBeforeImageInputChange,
    handleAfterImageInputChange,
    appendImagesToFormData,
    revokeLocalPreviews,
    clearLocalImageFiles,
    hasPendingImageChanges,
  }
}
