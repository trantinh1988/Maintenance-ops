import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, DatePicker, Drawer, Empty, Input, Select, Space, Tag, Typography } from 'antd'
import { CloseOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useIsMobile } from '../../../../../hooks/useIsMobile'
import { toneTagColor } from '../../../../../constants/statusTones'
import { RETURN_OUTCOMES } from '../../constants'

const { Text } = Typography

const OUTCOME_OPTIONS = RETURN_OUTCOMES.map((o) => ({ value: o.value, label: o.label }))
const OUTCOME_BY_KEY = Object.fromEntries(RETURN_OUTCOMES.map((o) => [o.value, o]))

/**
 * Nhận trả một hoặc nhiều thiết bị.
 * items: [{ movement_id, asset_code, asset_name, borrower, borrower_name, expected_return_at, is_overdue }]
 * Không truyền items (nút "Nhận trả" trên thanh công cụ) → chọn người trả, lấy toàn bộ thiết bị người đó đang mượn.
 * Mỗi người trả được một phiếu trả và một tin Telegram xác nhận.
 */
const CheckinModal = ({ open, items: initialItems = [], loans = [], submitting = false, onCancel, onOk }) => {
  const isMobile = useIsMobile()
  const [items, setItems] = useState([])
  const [outcomes, setOutcomes] = useState({})
  const [notes, setNotes] = useState('')
  const [returnedAt, setReturnedAt] = useState(null)
  const [pickBorrower, setPickBorrower] = useState()

  useEffect(() => {
    if (!open) return
    setItems(initialItems)
    setOutcomes({})
    setNotes('')
    setReturnedAt(dayjs())
    setPickBorrower(undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const borrowerOptions = useMemo(() => {
    const map = new Map()
    loans.forEach((m) => {
      const row = map.get(m.borrower) || { value: m.borrower, name: m.borrower_name || '—', count: 0 }
      row.count += 1
      map.set(m.borrower, row)
    })
    return [...map.values()]
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
      .map((r) => ({ value: r.value, label: `${r.name} · ${r.count} thiết bị` }))
  }, [loans])

  const pickFromBorrower = (borrowerId) => {
    setPickBorrower(borrowerId)
    setItems(
      loans
        .filter((m) => m.borrower === borrowerId)
        .map((m) => ({
          movement_id: m.id,
          asset_code: m.asset_code,
          asset_name: m.asset_name,
          borrower: m.borrower,
          borrower_name: m.borrower_name,
          expected_return_at: m.expected_return_at,
          is_overdue: m.is_overdue,
        })),
    )
  }

  const borrowerCount = new Set(items.map((i) => i.borrower ?? i.borrower_name)).size
  const repairCount = items.filter((i) => outcomes[i.movement_id] === 'repair').length

  const submit = () => {
    onOk({
      movement_ids: items.map((i) => i.movement_id),
      items: items.map((i) => ({
        movement_id: i.movement_id,
        ...OUTCOME_BY_KEY[outcomes[i.movement_id] || 'good'].payload,
      })),
      handover_notes_in: notes,
      actual_return_at: returnedAt ? returnedAt.toISOString() : undefined,
    })
  }

  return (
    <Drawer
      rootClassName={`materials-drawer${isMobile ? ' materials-drawer--mobile' : ''}`}
      title={items.length > 1 ? `Nhận trả — ${items.length} thiết bị` : 'Nhận trả'}
      open={open}
      onClose={onCancel}
      width={isMobile ? '100%' : 'min(620px, 96vw)'}
      destroyOnClose
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={onCancel}>Đóng</Button>
          <Button type="primary" onClick={submit} loading={submitting} disabled={!items.length}>
            {items.length > 1 ? `Xác nhận nhận ${items.length} thiết bị` : 'Xác nhận nhận trả'}
          </Button>
        </Space>
      }
    >
      {!initialItems.length && (
        <div className="materials-field">
          <label className="materials-field-label">Người trả</label>
          <Select
            showSearch
            optionFilterProp="label"
            placeholder="Chọn người đang mượn"
            style={{ width: '100%' }}
            value={pickBorrower}
            onChange={pickFromBorrower}
            options={borrowerOptions}
            notFoundContent="Không ai đang mượn thiết bị"
          />
        </div>
      )}

      {items.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có thiết bị nào để nhận" />
      ) : (
        <div className="materials-return-list">
          {items.map((item) => {
            const outcome = OUTCOME_BY_KEY[outcomes[item.movement_id] || 'good']
            return (
              <div key={item.movement_id} className="materials-return-item">
                <div className="materials-return-item-main">
                  <div>
                    <span className="materials-asset-name">{item.asset_name}</span>{' '}
                    {item.asset_code && <span className="materials-asset-code">{item.asset_code}</span>}
                  </div>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {item.borrower_name || '—'}
                    {item.expected_return_at
                      ? ` · hạn ${dayjs(item.expected_return_at).format('DD/MM/YYYY')}`
                      : ''}
                  </Text>
                  {item.is_overdue && (
                    <Tag color="error" style={{ marginInlineStart: 6 }}>
                      Quá hạn
                    </Tag>
                  )}
                </div>
                <Select
                  size="small"
                  className="materials-return-outcome"
                  value={outcome.value}
                  onChange={(v) => setOutcomes((prev) => ({ ...prev, [item.movement_id]: v }))}
                  options={OUTCOME_OPTIONS}
                  popupMatchSelectWidth={false}
                  labelRender={({ label }) => (
                    <Tag color={toneTagColor(outcome.tone)} style={{ marginInlineEnd: 0 }}>
                      {label}
                    </Tag>
                  )}
                />
                {items.length > 1 && (
                  <Button
                    type="text"
                    size="small"
                    icon={<CloseOutlined />}
                    aria-label="Bỏ khỏi lần nhận này"
                    onClick={() => setItems((prev) => prev.filter((x) => x.movement_id !== item.movement_id))}
                  />
                )}
              </div>
            )
          })}
        </div>
      )}

      <div className="materials-field">
        <label className="materials-field-label">Thời điểm nhận</label>
        <DatePicker
          showTime
          format="DD/MM/YYYY HH:mm"
          style={{ width: '100%' }}
          value={returnedAt}
          onChange={setReturnedAt}
          disabledDate={(d) => d && d.isAfter(dayjs(), 'day')}
          inputReadOnly={isMobile}
        />
      </div>
      <div className="materials-field">
        <label className="materials-field-label">Ghi chú nhận trả</label>
        <Input.TextArea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>

      {items.length > 0 && (
        <Alert
          type="info"
          showIcon
          message={
            borrowerCount > 1
              ? `${borrowerCount} người trả — mỗi người nhận một phiếu trả và tin Telegram xác nhận riêng.`
              : 'Người trả nhận tin Telegram xác nhận kèm danh sách thiết bị còn đang mượn.'
          }
          description={repairCount ? `Sẽ lập ${repairCount} phiếu sửa chữa cho thiết bị hư hỏng.` : undefined}
        />
      )}
    </Drawer>
  )
}

export default CheckinModal
