import { useEffect, useMemo, useState } from 'react'
import { Alert, Checkbox, Modal, Progress, Radio, Select, message } from 'antd'
import { GROUP_OPTIONS } from '../eventModel'
import { PRINT_SIZES, printCards } from '../guestPrint'
import { IMAGE_QUALITIES, exportCardImages } from '../guestImage'
import { loadEventBackground } from '../eventBackground'

/**
 * In thiệp giấy hoặc xuất ảnh JPG: chọn khách (đang chọn / theo nhóm / đã xác nhận / tất cả), khổ, lề xén, nền.
 * `initialFormat` = 'print' | 'image'; `onlyGuest` = xuất riêng một khách (thao tác trên dòng).
 */
export default function PrintModal({ open, event, guests, selectedIds, onClose, initialFormat = 'print', onlyGuest = null }) {
  const [format, setFormat] = useState('print')
  const [quality, setQuality] = useState('zalo')
  const [busy, setBusy] = useState(null) // { done, total }
  const [scope, setScope] = useState('all')
  const [background, setBackground] = useState(null) // undefined = đang tải
  const [group, setGroup] = useState('vip')
  const [size, setSize] = useState('a5')
  const [bleed, setBleed] = useState(false)
  const [ink, setInk] = useState('theme')

  // Ảnh nền riêng tải sẵn khi mở hộp: cửa sổ in phải mở ngay trong cú bấm (trình duyệt chặn cửa sổ mở muộn)
  useEffect(() => {
    if (!open || !event?.has_background) { setBackground(null); return undefined }
    let alive = true
    setBackground(undefined)
    loadEventBackground(event).then((src) => { if (alive) setBackground(src) })
    return () => { alive = false }
  }, [open, event])

  useEffect(() => {
    if (!open) return
    setScope(selectedIds.length ? 'selected' : 'all')
    setFormat(initialFormat)
  }, [open, selectedIds.length, initialFormat])

  const list = useMemo(() => {
    if (onlyGuest) return [onlyGuest]
    if (scope === 'selected') return guests.filter((g) => selectedIds.includes(g.id))
    if (scope === 'group') return guests.filter((g) => g.group === group)
    if (scope === 'yes') return guests.filter((g) => g.rsvp === 'yes')
    return guests
  }, [scope, group, guests, selectedIds, onlyGuest])

  const image = format === 'image'

  const go = async () => {
    if (!list.length) { message.info('Không có khách để in'); return }
    if (image) {
      setBusy({ done: 0, total: list.length })
      try {
        const how = await exportCardImages(event, list, { size, bleed: quality === 'print' && bleed, crops: true, ink, quality }, (done, total) => setBusy({ done, total }))
        if (how === 'zip') message.success(`Đã tải ${list.length} ảnh thiệp (file .zip)`)
        else if (how === 'downloaded') message.success('Đã tải ảnh thiệp')
        onClose()
      } catch (err) {
        message.error(err?.message || 'Không tạo được ảnh thiệp')
      } finally {
        setBusy(null)
      }
      return
    }
    if (!printCards(event, list, { size, bleed, crops: true, ink, background: background || null })) {
      message.error('Trình duyệt chặn cửa sổ in. Cho phép cửa sổ bật lên rồi thử lại.')
      return
    }
    onClose()
  }

  return (
    <Modal open={open} onCancel={busy ? undefined : onClose} onOk={go} closable={!busy}
      confirmLoading={Boolean(busy) || (!image && ink === 'theme' && background === undefined)}
      okText={image ? (list.length > 1 ? `Tải ${list.length} ảnh (.zip)` : 'Tải ảnh JPG') : `In ${list.length} thiệp`}
      cancelText="Đóng" cancelButtonProps={{ disabled: Boolean(busy) }}
      title={onlyGuest ? 'Ảnh thiệp của khách' : 'In thiệp / Xuất ảnh'} width={560} destroyOnHidden>
      <div className="ev-send">
        {onlyGuest ? null : (
          <>
            <div className="ev-field-label">Định dạng</div>
            <Radio.Group value={format} onChange={(e) => setFormat(e.target.value)} optionType="button"
              options={[{ value: 'print', label: 'In / Lưu PDF' }, { value: 'image', label: 'Ảnh JPG' }]} />
            <div className="ev-field-label">Khách</div>
            <Radio.Group value={scope} onChange={(e) => setScope(e.target.value)} className="ev-send-modes">
              <Radio value="selected" disabled={!selectedIds.length}>Đang chọn ({selectedIds.length})</Radio>
              <Radio value="all">Tất cả ({guests.length})</Radio>
              <Radio value="yes">Đã xác nhận tham dự</Radio>
              <Radio value="group">Theo nhóm</Radio>
            </Radio.Group>
            {scope === 'group' ? <Select value={group} onChange={setGroup} options={GROUP_OPTIONS} style={{ width: 200 }} /> : null}
          </>
        )}
        {image ? (
          <>
            <div className="ev-field-label">Độ nét</div>
            <Radio.Group value={quality} onChange={(e) => setQuality(e.target.value)} optionType="button"
              options={Object.entries(IMAGE_QUALITIES).map(([value, q]) => ({ value, label: q.label }))} />
          </>
        ) : null}
        <div className="ev-field-label">Khổ thiệp</div>
        <Radio.Group value={size} onChange={(e) => setSize(e.target.value)} optionType="button"
          options={Object.entries(PRINT_SIZES).map(([value, s]) => ({ value, label: s.label }))} />
        <div className="ev-field-label">Nền thiệp</div>
        <Radio.Group value={ink} onChange={(e) => setInk(e.target.value)} className="ev-send-modes">
          <Radio value="theme">{event?.has_background ? 'Giống thiệp online (ảnh nền riêng + màu mẫu)' : 'Màu theo mẫu thiệp'}</Radio>
          <Radio value="white">Nền trắng (tiết kiệm mực, in giấy màu / giấy mỹ thuật)</Radio>
        </Radio.Group>
        {image && quality === 'zalo' ? null : <Checkbox checked={bleed} onChange={(e) => setBleed(e.target.checked)}>Gửi nhà in: thêm lề xén 3 mm + dấu cắt</Checkbox>}
        {busy && busy.total > 1 ? <Progress percent={Math.round((busy.done / busy.total) * 100)} format={() => `${busy.done}/${busy.total}`} /> : null}
        {image ? (
          <Alert type="info" showIcon message={list.length > 1
            ? 'Mỗi khách một ảnh JPG có QR riêng, gói chung một file .zip. Ảnh vẽ ngay trên máy, không gửi lên máy chủ.'
            : 'Ảnh JPG có QR riêng của khách. Trên điện thoại sẽ mở bảng Chia sẻ để gửi thẳng vào Zalo / Messenger.'} />
        ) : (
          <Alert type="info" showIcon message="Mỗi khách một trang, có QR riêng. Cửa sổ in mở ra: chọn máy in, hoặc «Lưu dưới dạng PDF» để gửi nhà in. Nên bật «Đồ họa nền» (Background graphics) khi in màu." />
        )}
      </div>
    </Modal>
  )
}
