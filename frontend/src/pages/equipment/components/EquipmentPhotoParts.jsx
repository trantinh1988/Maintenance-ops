import { useEffect, useRef, useState } from 'react'
import { Image, Spin } from 'antd'
import { PictureOutlined, WarningOutlined } from '@ant-design/icons'
import { useMobilePhotoPreview } from '../../../components/photoPreview/MobilePhotoPreview'
import { equipmentFullSrc, equipmentThumbSrc } from '../equipmentPhotos'

/**
 * Ảnh nhỏ của một ảnh thiết bị — chỉ tải khi ô hiện trên màn hình (danh sách dài không tải hết một lúc).
 * `size` = cạnh ô vuông (px).
 */
export function EquipmentThumb({ equipmentId, photoId, size = 40, onClick, title, className = '' }) {
  const ref = useRef(null)
  const [visible, setVisible] = useState(false)
  const [src, setSrc] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el || visible) return undefined
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return undefined
    }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setVisible(true)
        io.disconnect()
      }
    }, { rootMargin: '200px' })
    io.observe(el)
    return () => io.disconnect()
  }, [visible])

  useEffect(() => {
    if (!visible || !equipmentId || !photoId) return undefined
    let alive = true
    setFailed(false)
    equipmentThumbSrc(equipmentId, photoId)
      .then((u) => { if (alive) setSrc(u) })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [visible, equipmentId, photoId])

  const content = failed ? <WarningOutlined /> : src ? <img src={src} alt="" /> : <Spin size="small" />
  const style = { width: size, height: size }
  if (onClick) {
    return (
      <button
        ref={ref}
        type="button"
        className={`eq-thumb is-button ${className}`}
        style={style}
        title={title}
        onClick={(e) => { e.stopPropagation(); onClick() }}
      >
        {content}
      </button>
    )
  }
  return <span ref={ref} className={`eq-thumb ${className}`} style={style} title={title}>{content}</span>
}

/** Ô trống cùng cỡ (thiết bị chưa có ảnh) — giữ thẳng hàng cột Thiết bị. */
export function EquipmentThumbEmpty({ size = 40 }) {
  return (
    <span className="eq-thumb is-empty" style={{ width: size, height: size }} aria-hidden>
      <PictureOutlined />
    </span>
  )
}

/**
 * Xem ảnh lớn của thiết bị, vuốt / bấm mũi tên qua các ảnh. `photos` = [{ id }], `index` = ảnh mở đầu.
 * Tải ảnh lớn khi mở (tối đa 5 ảnh), thu hồi blob khi đóng.
 */
export function EquipmentPhotoViewer({ equipmentId, photos, index, onClose }) {
  const mobilePreview = useMobilePhotoPreview()
  const [items, setItems] = useState(null)
  const [current, setCurrent] = useState(index || 0)

  useEffect(() => {
    let alive = true
    const urls = []
    Promise.all(
      photos.map((p) => equipmentFullSrc(equipmentId, p.id).then((u) => { urls.push(u); return u }).catch(() => null)),
    ).then((list) => {
      if (alive) setItems(list.filter(Boolean))
    })
    return () => {
      alive = false
      urls.forEach((u) => URL.revokeObjectURL(u))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [equipmentId])

  useEffect(() => {
    if (items && !items.length) onClose?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items])

  if (!items?.length) return null
  return (
    <Image.PreviewGroup
      items={items}
      preview={{
        visible: true,
        current: Math.min(current, items.length - 1),
        onChange: setCurrent,
        onVisibleChange: (v) => { if (!v) onClose?.() },
        ...mobilePreview,
      }}
    />
  )
}
