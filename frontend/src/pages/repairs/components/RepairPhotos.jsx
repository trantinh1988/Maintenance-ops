import { useEffect, useRef, useState } from 'react'
import { Image, Popconfirm, Spin, Tooltip } from 'antd'
import { CameraOutlined, CloseOutlined, PictureOutlined, PlusOutlined, WarningOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import useIsMobile from '../../../hooks/useIsMobile'
import { useMobilePhotoPreview } from '../../../components/photoPreview/MobilePhotoPreview'
import { fetchRepairPhotoBlob } from '../hooks/useRepairPhotos'
import './repairPhotos.css'

/**
 * Ảnh phiếu Sửa chữa theo giai đoạn (WorkPhoto chung với Bảng công việc / Telegram).
 * Mỗi nhóm: tiêu đề + số ảnh, lưới ảnh vuông, ô «+ Thêm» cuối lưới (mobile thêm ô «Chụp» mở camera).
 * Dùng cả cho Sự cố: `basePath='/incidents'`, `labels` = nhãn nhóm riêng.
 * `photos` = useRepairPhotos(); `groups` = nhóm hiện ở khối này; `canUpload` = có quyền Sửa + phiếu chưa khóa.
 */
export const PHOTO_GROUP_LABEL = {
  before: 'Ảnh trước sửa',
  during: 'Ảnh đang sửa',
  after: 'Ảnh sau sửa / bàn giao',
}

const HIDDEN = { display: 'none' }

function Thumb({ repairId, basePath, photo, onPreview, onDelete, src: localSrc }) {
  const [src, setSrc] = useState(localSrc || null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (localSrc) return undefined
    let alive = true
    let url = null
    setFailed(false)
    fetchRepairPhotoBlob(repairId, photo, 'thumb', basePath)
      .then((u) => { url = u; if (alive) setSrc(u); else URL.revokeObjectURL(u) })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false; if (url) URL.revokeObjectURL(url) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repairId, basePath, photo.id, localSrc])

  const tip = failed
    ? 'Không tải được ảnh (file không còn trên máy chủ)'
    : localSrc
      ? 'Sẽ tải lên khi lưu phiếu'
      : [photo.uploaded_by_name, photo.taken_at ? dayjs(photo.taken_at).format('HH:mm DD/MM') : null, photo.legacy ? 'bản cũ' : null]
        .filter(Boolean).join(' · ')
  return (
    <div className={`repair-photo${localSrc ? ' is-pending' : ''}`}>
      <Tooltip title={tip}>
        <button
          type="button"
          className="repair-photo-btn"
          disabled={failed}
          onClick={() => onPreview?.(photo)}
        >
          {failed ? <WarningOutlined /> : src ? <img src={src} alt="" /> : <Spin size="small" />}
        </button>
      </Tooltip>
      {onDelete && (
        <Popconfirm title="Xóa ảnh này?" okText="Xóa" okButtonProps={{ danger: true }} cancelText="Không" onConfirm={onDelete}>
          <button type="button" className="repair-photo-del" aria-label="Xóa ảnh"><CloseOutlined /></button>
        </Popconfirm>
      )}
    </div>
  )
}

function AddTile({ icon, label, onClick }) {
  return (
    <button type="button" className="repair-photo-add" onClick={onClick}>
      {icon}
      <span>{label}</span>
    </button>
  )
}

export default function RepairPhotos({
  repairId, photos, groups, canUpload, compact = false, basePath = '/repairs', labels = PHOTO_GROUP_LABEL,
}) {
  const isMobile = useIsMobile()
  const mobilePreview = useMobilePhotoPreview()
  const inputs = useRef({})
  const cameras = useRef({})
  const [preview, setPreview] = useState(null) // { src }

  const openPreview = async (photo) => {
    if (photo?.preview) {
      setPreview({ src: photo.preview })
      return
    }
    try {
      setPreview({ src: await fetchRepairPhotoBlob(repairId, photo, 'full', basePath) })
    } catch {
      /* ignore */
    }
  }
  const closePreview = () => {
    if (preview?.src?.startsWith('blob:') && !photos.pending.some((p) => p.preview === preview.src)) {
      URL.revokeObjectURL(preview.src)
    }
    setPreview(null)
  }

  const visible = groups.filter((g) => canUpload || photos.rows.some((p) => p.group === g))
  if (!visible.length) return null

  return (
    <Spin spinning={photos.loading || photos.busy} size="small">
      <div className={`repair-photos${compact ? ' is-compact' : ''}${visible.length > 1 ? ' is-multi' : ''}`}>
        {visible.map((group) => {
          const rows = photos.rows.filter((p) => p.group === group)
          const pending = photos.pending.filter((p) => p.group === group)
          const total = rows.length + pending.length
          return (
            <div key={group} className="repair-photo-group">
              <div className="repair-photo-head">
                <span className="repair-photo-label">{labels[group] || PHOTO_GROUP_LABEL[group]}</span>
                {total ? <span className="repair-photo-count">{total}</span> : null}
              </div>
              <div className="repair-photo-grid">
                {rows.map((p) => (
                  <Thumb
                    key={p.id}
                    repairId={repairId}
                    basePath={basePath}
                    photo={p}
                    onPreview={openPreview}
                    onDelete={canUpload && p.can_delete ? () => photos.remove(p) : null}
                  />
                ))}
                {pending.map((p) => (
                  <Thumb
                    key={p.key}
                    photo={p}
                    src={p.preview}
                    onPreview={openPreview}
                    onDelete={() => photos.removePending(p.key)}
                  />
                ))}
                {canUpload && isMobile && (
                  <AddTile icon={<CameraOutlined />} label="Chụp" onClick={() => cameras.current[group]?.click()} />
                )}
                {canUpload && (
                  <AddTile
                    icon={isMobile ? <PictureOutlined /> : <PlusOutlined />}
                    label={isMobile ? 'Thư viện' : 'Thêm ảnh'}
                    onClick={() => inputs.current[group]?.click()}
                  />
                )}
                {!canUpload && !total && <span className="repair-photo-empty">Chưa có ảnh</span>}
              </div>
              {canUpload && (
                <>
                  <input
                    ref={(el) => { inputs.current[group] = el }}
                    type="file" accept="image/*" multiple style={HIDDEN} tabIndex={-1}
                    onChange={(e) => { photos.add(group, e.target.files); e.target.value = '' }}
                  />
                  <input
                    ref={(el) => { cameras.current[group] = el }}
                    type="file" accept="image/*" capture="environment" style={HIDDEN} tabIndex={-1}
                    onChange={(e) => { photos.add(group, e.target.files); e.target.value = '' }}
                  />
                </>
              )}
            </div>
          )
        })}
      </div>
      {preview && (
        <Image
          style={HIDDEN}
          src={preview.src}
          preview={{ visible: true, src: preview.src, onVisibleChange: (v) => { if (!v) closePreview() }, ...mobilePreview }}
        />
      )}
    </Spin>
  )
}
