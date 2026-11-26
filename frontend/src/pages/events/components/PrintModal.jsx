import { useEffect, useMemo, useState } from 'react'
import { Alert, Checkbox, Modal, Radio, Select, message } from 'antd'
import { GROUP_OPTIONS } from '../eventModel'
import { PRINT_SIZES, printCards } from '../guestPrint'

/** In thiệp giấy: chọn khách (đang chọn / theo nhóm / đã xác nhận / tất cả), khổ, lề xén, nền. */
export default function PrintModal({ open, event, guests, selectedIds, onClose }) {
  const [scope, setScope] = useState('all')
  const [group, setGroup] = useState('vip')
  const [size, setSize] = useState('a5')
  const [bleed, setBleed] = useState(false)
  const [ink, setInk] = useState('theme')

  useEffect(() => { if (open) setScope(selectedIds.length ? 'selected' : 'all') }, [open, selectedIds.length])

  const list = useMemo(() => {
    if (scope === 'selected') return guests.filter((g) => selectedIds.includes(g.id))
    if (scope === 'group') return guests.filter((g) => g.group === group)
    if (scope === 'yes') return guests.filter((g) => g.rsvp === 'yes')
    return guests
  }, [scope, group, guests, selectedIds])

  const go = () => {
    if (!list.length) { message.info('Không có khách để in'); return }
    if (!printCards(event, list, { size, bleed, crops: true, ink })) {
      message.error('Trình duyệt chặn cửa sổ in. Cho phép cửa sổ bật lên rồi thử lại.')
      return
    }
    onClose()
  }

  return (
    <Modal open={open} onCancel={onClose} onOk={go} okText={`In ${list.length} thiệp`} cancelText="Đóng" title="In thiệp giấy" width={560} destroyOnHidden>
      <div className="ev-send">
        <div className="ev-field-label">Khách</div>
        <Radio.Group value={scope} onChange={(e) => setScope(e.target.value)} className="ev-send-modes">
          <Radio value="selected" disabled={!selectedIds.length}>Đang chọn ({selectedIds.length})</Radio>
          <Radio value="all">Tất cả ({guests.length})</Radio>
          <Radio value="yes">Đã xác nhận tham dự</Radio>
          <Radio value="group">Theo nhóm</Radio>
        </Radio.Group>
        {scope === 'group' ? <Select value={group} onChange={setGroup} options={GROUP_OPTIONS} style={{ width: 200 }} /> : null}
        <div className="ev-field-label">Khổ thiệp</div>
        <Radio.Group value={size} onChange={(e) => setSize(e.target.value)} optionType="button"
          options={Object.entries(PRINT_SIZES).map(([value, s]) => ({ value, label: s.label }))} />
        <div className="ev-field-label">Nền thiệp</div>
        <Radio.Group value={ink} onChange={(e) => setInk(e.target.value)} className="ev-send-modes">
          <Radio value="theme">Màu theo mẫu thiệp</Radio>
          <Radio value="white">Nền trắng (tiết kiệm mực, in giấy màu / giấy mỹ thuật)</Radio>
        </Radio.Group>
        <Checkbox checked={bleed} onChange={(e) => setBleed(e.target.checked)}>Gửi nhà in: thêm lề xén 3 mm + dấu cắt</Checkbox>
        <Alert type="info" showIcon message="Mỗi khách một trang, có QR riêng. Cửa sổ in mở ra: chọn máy in, hoặc «Lưu dưới dạng PDF» để gửi nhà in. Nên bật «Đồ họa nền» (Background graphics) khi in màu." />
      </div>
    </Modal>
  )
}
