import { useCallback, useEffect, useRef, useState } from 'react'
import { message } from 'antd'
import api from '../../../utils/api'

/**
 * Ảnh của phiếu Sửa chữa (và Sự cố — `basePath` '/incidents') = ảnh hiện trường (WorkPhoto) chung với Bảng công việc / Telegram.
 * GET/POST /repairs/:id/photos/, DELETE /repairs/:id/photos/:pid/ — lưu ngay, không chờ nút Lưu của phiếu.
 * Ảnh thêm khi phiếu chưa tạo (`pending`) được đẩy lên bằng `flushPending(id)` ngay sau khi tạo.
 * Mỗi dòng: { id, group: before|during|after, phase, uploaded_by_name, taken_at, can_delete, legacy?, field? }
 */
// `basePath` = gốc API của phiếu: '/repairs' (mặc định) hoặc '/incidents' (Sự cố, cùng API photos/)
export function photoUrl(repairId, photo, variant = 'thumb', basePath = '/repairs') {
  if (photo.legacy) return `${basePath}/${repairId}/image/${photo.field}/`
  return `${basePath}/${repairId}/photos/${photo.id}/file/${variant === 'thumb' ? '?variant=thumb' : ''}`
}

export async function fetchRepairPhotoBlob(repairId, photo, variant = 'thumb', basePath = '/repairs') {
  const res = await api.get(photoUrl(repairId, photo, variant, basePath), { responseType: 'blob' })
  return URL.createObjectURL(res.data)
}

export async function fetchRepairPhotos(repairId, basePath = '/repairs') {
  if (!repairId) return []
  const { data } = await api.get(`${basePath}/${repairId}/photos/`)
  return Array.isArray(data) ? data : []
}

const errorText = (err, fallback) => err?.response?.data?.detail || fallback

export function useRepairPhotos(repairId, basePath = '/repairs') {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState([]) // [{ key, file, preview, group }]
  const pendingRef = useRef([])

  const reload = useCallback(async () => {
    if (!repairId) { setRows([]); return }
    setLoading(true)
    try {
      setRows(await fetchRepairPhotos(repairId, basePath))
    } catch {
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [repairId, basePath])

  useEffect(() => { reload() }, [reload])

  const setPendingList = (next) => {
    pendingRef.current = next
    setPending(next)
  }

  useEffect(() => () => pendingRef.current.forEach((p) => URL.revokeObjectURL(p.preview)), [])

  const uploadOne = async (id, file, group) => {
    const body = new FormData()
    body.append('phase', group)
    body.append('file', file)
    await api.post(`${basePath}/${id}/photos/`, body)
  }

  const add = async (group, files) => {
    const images = Array.from(files || []).filter((f) => f?.type?.startsWith('image/'))
    if (!images.length) return
    if (!repairId) {
      setPendingList([
        ...pendingRef.current,
        ...images.map((file) => ({ key: `${Date.now()}-${Math.random()}`, file, group, preview: URL.createObjectURL(file) })),
      ])
      return
    }
    setBusy(true)
    let ok = 0
    try {
      for (const file of images) {
        try {
          await uploadOne(repairId, file, group)
          ok += 1
        } catch (err) {
          message.error(errorText(err, `Không tải được ảnh ${file.name}`))
          break
        }
      }
      if (ok) message.success(`Đã thêm ${ok} ảnh`)
      await reload()
    } finally {
      setBusy(false)
    }
  }

  const removePending = (key) => {
    const hit = pendingRef.current.find((p) => p.key === key)
    if (hit) URL.revokeObjectURL(hit.preview)
    setPendingList(pendingRef.current.filter((p) => p.key !== key))
  }

  const remove = async (photo) => {
    setBusy(true)
    try {
      await api.delete(`${basePath}/${repairId}/photos/${photo.id}/`)
      message.success('Đã xóa ảnh')
      await reload()
    } catch (err) {
      message.error(errorText(err, 'Không xóa được ảnh'))
    } finally {
      setBusy(false)
    }
  }

  /** Sau khi tạo phiếu: đẩy ảnh đang chờ lên phiếu mới. */
  const flushPending = async (id) => {
    const queue = pendingRef.current
    if (!id || !queue.length) return
    let failed = 0
    for (const item of queue) {
      try {
        await uploadOne(id, item.file, item.group)
      } catch {
        failed += 1
      }
    }
    queue.forEach((p) => URL.revokeObjectURL(p.preview))
    setPendingList([])
    if (failed) message.warning(`${failed} ảnh chưa tải lên được — thêm lại trong phiếu`)
    // Hook có thể vẫn giữ id cũ (null) ở lần render này → tải lại theo id mới
    try {
      setRows(await fetchRepairPhotos(id, basePath))
    } catch {
      /* giữ danh sách cũ */
    }
  }

  /** Bỏ ảnh đang chờ (đóng form tạo mới mà chưa lưu). */
  const clearPending = () => {
    pendingRef.current.forEach((p) => URL.revokeObjectURL(p.preview))
    setPendingList([])
  }

  return { rows, loading, busy, pending, add, remove, removePending, clearPending, flushPending, reload }
}
