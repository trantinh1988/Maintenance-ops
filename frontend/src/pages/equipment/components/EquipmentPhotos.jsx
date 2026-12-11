import { useRef, useState } from 'react'
import { Dropdown, Image, Popconfirm, Spin, Typography, message } from 'antd'
import { CloseOutlined, DownOutlined, PlusOutlined } from '@ant-design/icons'
import api from '../../../utils/api'
import { useMobilePhotoPreview } from '../../../components/photoPreview/MobilePhotoPreview'
import { useRepairPhotos } from '../../repairs/hooks/useRepairPhotos'
import {
  EQUIPMENT_PHOTO_BASE,
  EQUIPMENT_PHOTO_KINDS,
  MAX_EQUIPMENT_PHOTOS,
  equipmentPhotoKindLabel,
} from '../equipmentPhotos'
import { EquipmentPhotoViewer, EquipmentThumb } from './EquipmentPhotoParts'

const { Text } = Typography
const HIDDEN = { display: 'none' }
const TILE = 84

/** Hook ảnh của một thiết bị (dùng lại hook ảnh phiếu: `group` = nhãn ảnh). Thiết bị chưa lưu → ảnh chờ. */
export const useEquipmentPhotos = (equipmentId) => useRepairPhotos(equipmentId || null, EQUIPMENT_PHOTO_BASE)

/**
 * Lưới ảnh thiết bị (tối đa 5): ảnh nhỏ + nhãn (Tổng thể / Tem nhãn / Vị trí lắp đặt / Khác).
 * `photos` = useEquipmentPhotos(); `canUpload` = quyền Sửa Thiết bị; `onChanged` = sau khi thêm / xóa / đổi nhãn.
 * Ô «Thêm ảnh» hỏi nhãn trước rồi mở chọn ảnh (điện thoại chọn được Chụp ảnh hoặc Thư viện).
 */
export default function EquipmentPhotos({ equipmentId, photos, canUpload = false, onChanged }) {
  const input = useRef(null)
  const kindRef = useRef('overview')
  const [viewer, setViewer] = useState(null) // index
  const [preview, setPreview] = useState(null) // ảnh chờ (src)

  const total = photos.rows.length + photos.pending.length
  const remaining = Math.max(0, MAX_EQUIPMENT_PHOTOS - total)

  const pick = (kind) => {
    kindRef.current = kind
    input.current?.click()
  }

  const onFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter((f) => f?.type?.startsWith('image/'))
    if (!files.length) return
    if (files.length > remaining) {
      message.warning(`Mỗi thiết bị tối đa ${MAX_EQUIPMENT_PHOTOS} ảnh — chỉ thêm ${remaining} ảnh đầu.`)
    }
    const take = files.slice(0, remaining)
    if (!take.length) return
    await photos.add(kindRef.current, take)
    if (equipmentId) onChanged?.()
  }

  const remove = async (photo) => {
    await photos.remove(photo)
    onChanged?.()
  }

  const changeKind = async (photo, kind) => {
    if (kind === photo.kind) return
    try {
      await api.patch(`${EQUIPMENT_PHOTO_BASE}/${equipmentId}/photos/${photo.id}/`, { kind })
      await photos.reload()
      onChanged?.()
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không đổi được nhãn ảnh')
    }
  }

  const kindMenu = (onPick, current) => ({
    items: EQUIPMENT_PHOTO_KINDS.map((k) => ({ key: k.value, label: k.label, disabled: k.value === current })),
    onClick: ({ key, domEvent }) => { domEvent?.stopPropagation?.(); onPick(key) },
  })

  if (!canUpload && !photos.loading && !total) {
    return <Text type="secondary" className="eq-photos__empty">Chưa có ảnh</Text>
  }

  return (
    <Spin spinning={photos.loading || photos.busy} size="small">
      <div className="eq-photos">
        {photos.rows.map((p, i) => (
          <div key={p.id} className="eq-photo">
            <div className="eq-photo__img">
              <EquipmentThumb
                equipmentId={equipmentId}
                photoId={p.id}
                size={TILE}
                title={[p.uploaded_by_name, p.created_at ? new Date(p.created_at).toLocaleDateString('vi-VN') : null]
                  .filter(Boolean).join(' · ')}
                onClick={() => setViewer(i)}
              />
              {canUpload && p.can_delete && (
                <Popconfirm title="Xóa ảnh này?" okText="Xóa" okButtonProps={{ danger: true }} cancelText="Không" onConfirm={() => remove(p)}>
                  <button type="button" className="eq-photo__del" aria-label="Xóa ảnh"><CloseOutlined /></button>
                </Popconfirm>
              )}
            </div>
            {canUpload ? (
              <Dropdown trigger={['click']} menu={kindMenu((k) => changeKind(p, k), p.kind)}>
                <button type="button" className="eq-photo__kind is-editable">
                  {equipmentPhotoKindLabel(p.kind)} <DownOutlined />
                </button>
              </Dropdown>
            ) : (
              <span className="eq-photo__kind">{equipmentPhotoKindLabel(p.kind)}</span>
            )}
          </div>
        ))}
        {photos.pending.map((p) => (
          <div key={p.key} className="eq-photo is-pending">
            <div className="eq-photo__img">
              <button
                type="button"
                className="eq-thumb is-button"
                style={{ width: TILE, height: TILE }}
                title="Sẽ tải lên khi lưu thiết bị"
                onClick={() => setPreview(p.preview)}
              >
                <img src={p.preview} alt="" />
              </button>
              <button type="button" className="eq-photo__del" aria-label="Bỏ ảnh" onClick={() => photos.removePending(p.key)}>
                <CloseOutlined />
              </button>
            </div>
            <span className="eq-photo__kind">{equipmentPhotoKindLabel(p.group)}</span>
          </div>
        ))}
        {canUpload && remaining > 0 && (
          <div className="eq-photo">
            <Dropdown trigger={['click']} menu={kindMenu(pick)}>
              <button type="button" className="eq-photo__add" style={{ width: TILE, height: TILE }}>
                <PlusOutlined />
                <span>Thêm ảnh</span>
              </button>
            </Dropdown>
            <span className="eq-photo__kind is-muted">{total}/{MAX_EQUIPMENT_PHOTOS} ảnh</span>
          </div>
        )}
        {canUpload && remaining === 0 && (
          <Text type="secondary" className="eq-photos__full">Đủ {MAX_EQUIPMENT_PHOTOS} ảnh — xóa bớt để thêm ảnh khác.</Text>
        )}
      </div>
      {canUpload && (
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple
          style={HIDDEN}
          tabIndex={-1}
          onChange={(e) => { onFiles(e.target.files); e.target.value = '' }}
        />
      )}
      {viewer !== null && (
        <EquipmentPhotoViewer
          equipmentId={equipmentId}
          photos={photos.rows}
          index={viewer}
          onClose={() => setViewer(null)}
        />
      )}
      {preview && (
        <EquipmentLocalPreview src={preview} onClose={() => setPreview(null)} />
      )}
    </Spin>
  )
}

function EquipmentLocalPreview({ src, onClose }) {
  const mobilePreview = useMobilePhotoPreview()
  return (
    <Image
      style={HIDDEN}
      src={src}
      preview={{ visible: true, src, onVisibleChange: (v) => { if (!v) onClose() }, ...mobilePreview }}
    />
  )
}
