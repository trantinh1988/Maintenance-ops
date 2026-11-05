import { useState } from 'react'
import { Button, Card, DatePicker, Empty, Input, Popconfirm, Select, Space, Typography, message } from 'antd'
import { CopyOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../../../utils/api'
import { formatHoliday } from '../otSettingsModel'

const { Text } = Typography

/** Ngày lễ (dùng chung bảng ngày lễ của Chấm công). Sửa cần quyền Chấm công (tạo). */
export default function HolidaysCard({ data, canEdit, year, onYearChange, onChanged }) {
  const [day, setDay] = useState(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState('')
  const items = data?.holidays?.items || []
  const thisYear = dayjs().year()
  const years = [thisYear - 1, thisYear, thisYear + 1].map((value) => ({ value, label: `Năm ${value}` }))

  const run = async (key, call, success) => {
    setBusy(key)
    try {
      const result = await call()
      if (success) message.success(typeof success === 'function' ? success(result) : success)
      onChanged()
      return true
    } catch (error) {
      const detail = error?.response?.data
      message.error(detail?.detail || detail?.date?.[0] || 'Không lưu được ngày lễ')
      return false
    } finally {
      setBusy('')
    }
  }

  const add = () => {
    if (!day) return
    run('add', () => api.post('/hr/holidays/', { date: day.format('YYYY-MM-DD'), name: name.trim() }), 'Đã thêm ngày lễ')
      .then((ok) => { if (ok) { setDay(null); setName('') } })
  }

  return (
    <Card className="glass ot-card ot-section" title={`Ngày lễ năm ${year}`}
      extra={<Select size="small" value={year} options={years} onChange={onYearChange} style={{ width: 110 }} />}>
      <div className="ot-section-desc">
        Làm vào ngày lễ thì cả ngày tính OT theo hệ số ngày lễ. Dùng chung với Chấm công.
        Ngày âm lịch (Tết, Giỗ Tổ) cần sửa lại mỗi năm.
      </div>
      {items.length ? (
        <div className="ot-holidays">
          {items.map((row) => (
            <div className="ot-holiday" key={row.id}>
              <span className="ot-holiday-date">{formatHoliday(row.date)}</span>
              <span className="ot-holiday-name">{row.name || '—'}</span>
              {canEdit ? (
                <Popconfirm title="Xóa ngày lễ này?" okText="Xóa" cancelText="Không"
                  onConfirm={() => run(`del${row.id}`, () => api.delete(`/hr/holidays/${row.id}/`), 'Đã xóa')}>
                  <Button size="small" type="text" danger icon={<DeleteOutlined />} loading={busy === `del${row.id}`}
                    aria-label="Xóa ngày lễ" />
                </Popconfirm>
              ) : null}
            </div>
          ))}
        </div>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`Chưa có ngày lễ năm ${year}`} />}
      {canEdit ? (
        <Space wrap size={8} className="ot-holiday-add">
          <DatePicker value={day} onChange={setDay} format="DD/MM/YYYY" placeholder="Ngày"
            disabledDate={(current) => current && current.year() !== year} />
          <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Tên ngày lễ" style={{ width: 200 }} maxLength={200} />
          <Button icon={<PlusOutlined />} loading={busy === 'add'} disabled={!day} onClick={add}>Thêm</Button>
          <Popconfirm title={`Sao chép ngày lễ năm ${year - 1} sang ${year}?`} description="Ngày đã có giữ nguyên. Ngày âm lịch cần sửa lại."
            okText="Sao chép" cancelText="Không"
            onConfirm={() => run('copy', () => api.post('/hr/holidays/copy-year/', { from_year: year - 1, to_year: year }),
              (response) => `Đã thêm ${response?.data?.count ?? 0} ngày`)}>
            <Button icon={<CopyOutlined />} loading={busy === 'copy'}>Sao chép từ năm {year - 1}</Button>
          </Popconfirm>
        </Space>
      ) : <Text type="secondary">Sửa ngày lễ cần quyền Chấm công.</Text>}
    </Card>
  )
}
