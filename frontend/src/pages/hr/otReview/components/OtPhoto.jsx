import { useEffect, useState } from 'react'
import { Image, Spin, message } from 'antd'
import api from '../../../../utils/api'
import { useMobilePhotoPreview } from '../../../../components/photoPreview/MobilePhotoPreview'

/** Ảnh Bắt đầu / Kết thúc OT (đã in giờ máy chủ). Tải qua API Duyệt OT, bấm để xem lớn. */
export default function OtPhoto({ photoId, label, time }) {
  const [thumb, setThumb] = useState('')
  const [full, setFull] = useState('')
  const [open, setOpen] = useState(false)
  const mobilePreview = useMobilePhotoPreview()

  useEffect(() => {
    setThumb('')
    setFull('')
    if (!photoId) return undefined
    let alive = true
    let url = ''
    api.get(`/hr/overtime-review/photos/${photoId}/`, { params: { variant: 'thumb' }, responseType: 'blob' })
      .then((response) => {
        url = URL.createObjectURL(response.data)
        if (alive) setThumb(url)
        else URL.revokeObjectURL(url)
      })
      .catch(() => {})
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [photoId])

  useEffect(() => () => {
    if (full) URL.revokeObjectURL(full)
  }, [full])

  const show = async () => {
    if (!full) {
      try {
        const response = await api.get(`/hr/overtime-review/photos/${photoId}/`, { responseType: 'blob' })
        setFull(URL.createObjectURL(response.data))
      } catch {
        message.error('Không mở được ảnh')
        return
      }
    }
    setOpen(true)
  }

  return (
    <figure className={`otr-photo${photoId ? '' : ' is-empty'}`}>
      {photoId ? (
        <button type="button" onClick={show} aria-label={`Xem ảnh ${label}`}>
          {thumb ? <img src={thumb} alt={label} /> : <Spin size="small" />}
        </button>
      ) : (
        <div className="otr-photo__none">Chưa có ảnh</div>
      )}
      <figcaption>{label}{time ? ` · ${time}` : ''}</figcaption>
      {full ? <Image src={full} style={{ display: 'none' }} preview={{ visible: open, onVisibleChange: setOpen, ...mobilePreview }} /> : null}
    </figure>
  )
}
