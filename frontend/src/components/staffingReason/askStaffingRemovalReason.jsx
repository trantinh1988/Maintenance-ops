/**
 * Hộp hỏi «Nguyên nhân rút người khỏi lưới» trước khi lưu lưới phân công (xem staffingRemovalModel.js).
 *
 * confirmStaffingRemoval({ loadBefore, afterDays, nameOf }):
 *   - loadBefore(): Promise<days> = lưới đang lưu trên máy chủ (đọc lỗi → lưu bình thường, không hỏi)
 *   - afterDays: payload days sắp gửi
 *   → {} (không ai bị rút) · { 'X-Staffing-Reason': … } · null (người dùng bấm Quay lại = không lưu)
 */
import { useState } from 'react'
import { Input, Modal, Space, Tag, Typography, message } from 'antd'
import {
  STAFFING_REASON_MAX,
  STAFFING_REASON_PRESETS,
  cleanReason,
  formatRemovedDates,
  removedPeople,
  staffingReasonHeaders,
} from './staffingRemovalModel'

const { Text } = Typography

function ReasonForm({ removed, nameOf, holder }) {
  const [value, setValue] = useState('')
  const update = (text) => {
    setValue(text)
    holder.value = text
  }
  return (
    <div>
      <div style={{ marginBottom: 8 }}>
        {removed.map((item) => (
          <div key={item.userId}>
            <Text strong>{nameOf(item.userId)}</Text>
            <Text type="secondary">
              {item.all ? ' — rút khỏi việc' : ' — bỏ ngày'} {formatRemovedDates(item.dates)}
            </Text>
          </div>
        ))}
      </div>
      <Space size={[4, 6]} wrap style={{ marginBottom: 8 }}>
        {STAFFING_REASON_PRESETS.map((preset) => (
          <Tag.CheckableTag key={preset} checked={value === preset} onChange={() => update(preset)}>
            {preset}
          </Tag.CheckableTag>
        ))}
      </Space>
      <Input.TextArea
        autoFocus
        rows={2}
        maxLength={STAFFING_REASON_MAX}
        placeholder="Nhập nguyên nhân — gửi kèm tin Telegram cho người bị rút"
        value={value}
        onChange={(e) => update(e.target.value)}
      />
    </div>
  )
}

export function askStaffingRemovalReason({ removed, nameOf }) {
  const holder = { value: '' }
  const name = (uid) => (nameOf && nameOf(uid)) || `Nhân viên #${uid}`
  return new Promise((resolve) => {
    Modal.confirm({
      title: `Nguyên nhân rút ${removed.length} người khỏi lưới phân công`,
      icon: null,
      width: 480,
      content: <ReasonForm removed={removed} nameOf={name} holder={holder} />,
      okText: 'Lưu',
      cancelText: 'Quay lại',
      onOk: () => {
        const text = cleanReason(holder.value)
        if (!text) {
          message.warning('Nhập nguyên nhân rút người khỏi lưới.')
          return Promise.reject(new Error('reason required'))
        }
        resolve(text)
        return undefined
      },
      onCancel: () => resolve(null),
    })
  })
}

export async function confirmStaffingRemoval({ loadBefore, afterDays, nameOf }) {
  let before = []
  try {
    before = (await loadBefore()) || []
  } catch {
    return {}
  }
  const removed = removedPeople(before, afterDays)
  if (!removed.length) return {}
  const reason = await askStaffingRemovalReason({ removed, nameOf })
  if (reason == null) return null
  return staffingReasonHeaders(reason)
}
