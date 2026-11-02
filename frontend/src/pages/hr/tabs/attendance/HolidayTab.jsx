import { useState, useEffect, useCallback } from 'react'
import {
  Table, Button, DatePicker, Space, Tooltip, message, Typography, Modal, Input, Form, Empty, Drawer,
} from 'antd'
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getApiErrorMessage } from '../../../../utils/api'
import useIsMobile from '../../../../hooks/useIsMobile'
import { PageToolbar, ReloadButton, RowActions } from '../../../../components/ui'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import { WEEKDAY_VI } from './constants'
import { getDaysInMonth } from './helpers'
import '../../../Maintenance/maintenance.css'

const { Text } = Typography

/**
 * Ngày nghỉ lễ / nghỉ bù của tháng. Ngày lễ không có ô công (bảng chấm công hiện H).
 * Xóa ngày lễ ở tháng đã khởi tạo → backend tạo lại ô N cho ngày đó.
 */
const HolidayTab = ({ year, month, canEdit = true, onChanged }) => {
  const isMobile = useIsMobile()
  const [holidays, setHolidays] = useState([])
  const [loading, setLoading] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form] = Form.useForm()

  const daysInMonth = getDaysInMonth(year, month)
  const holidayByDay = new Map(holidays.map((h) => [h.day ?? dayjs(h.date).date(), h]))
  const monthStart = dayjs(`${year}-${String(month).padStart(2, '0')}-01`)

  const fetch = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.get('/hr/holidays/', { params: { year, month } })
      setHolidays(res.data?.results || res.data || [])
    } catch {
      message.error('Không tải được danh sách ngày nghỉ lễ')
    } finally {
      setLoading(false)
    }
  }, [year, month])

  useEffect(() => { fetch() }, [fetch])

  const closeForm = () => {
    setModalOpen(false)
    form.resetFields()
  }

  const openCreate = (day = 1) => {
    form.setFieldsValue({ date: monthStart.date(day), name: '', note: '' })
    setModalOpen(true)
  }

  const handleCreate = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      await api.post('/hr/holidays/', {
        date: values.date.format('YYYY-MM-DD'),
        name: values.name || '',
        note: values.note || '',
      })
      message.success('Đã thêm ngày nghỉ lễ — ô chấm công ngày đó được bỏ')
      closeForm()
      fetch()
      onChanged?.()
    } catch (err) {
      if (err?.errorFields) return
      message.error(getApiErrorMessage(err, 'Không thể tạo ngày nghỉ lễ'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id) => {
    try {
      await api.delete(`/hr/holidays/${id}/`)
      message.success('Đã xóa ngày nghỉ lễ — ngày đó chấm công lại bình thường')
      fetch()
      onChanged?.()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không thể xóa'))
    }
  }

  const deleteAction = (r) => ({
    key: 'delete',
    label: 'Xóa',
    icon: <DeleteOutlined />,
    danger: true,
    confirm: 'Xóa ngày nghỉ lễ này?',
    description: 'Ngày này sẽ có ô chấm công trở lại (N).',
    onClick: () => handleDelete(r.id),
    hidden: !canEdit,
  })

  const columns = [
    {
      title: 'Ngày',
      key: 'date',
      width: 180,
      render: (_, r) => {
        const d = dayjs(r.date)
        return (
          <Space size={6}>
            <b>{d.format('DD/MM/YYYY')}</b>
            <Text type="secondary">{WEEKDAY_VI[d.day()]}</Text>
          </Space>
        )
      },
    },
    { title: 'Tên ngày lễ', dataIndex: 'name', render: (v) => v || <Text type="secondary">Nghỉ lễ</Text> },
    { title: 'Ghi chú', dataIndex: 'note', ellipsis: true, render: (v) => v || <Text type="secondary">—</Text> },
    { title: '', key: 'actions', width: 60, align: 'center', render: (_, r) => <RowActions actions={[deleteAction(r)]} /> },
  ]

  // Lưới ngày trong tháng — bấm ngày thường để thêm ngày lễ
  const dayCells = Array.from({ length: daysInMonth }, (_, i) => {
    const d = i + 1
    const wd = monthStart.date(d).day()
    const isSun = wd === 0
    const holiday = holidayByDay.get(d)
    const clickable = canEdit && !isSun && !holiday
    return (
      <Tooltip
        key={d}
        title={isSun ? 'Chủ nhật — đã là ngày nghỉ' : holiday ? (holiday.name || 'Nghỉ lễ') : canEdit ? 'Bấm để thêm ngày nghỉ lễ' : null}
      >
        <button
          type="button"
          className={`hr-day${isSun ? ' is-sunday' : ''}${holiday ? ' is-holiday' : ''}${wd === 6 ? ' is-saturday' : ''}`}
          disabled={!clickable}
          onClick={() => clickable && openCreate(d)}
        >
          <b>{d}</b>
          <span>{holiday ? 'H' : WEEKDAY_VI[wd]}</span>
        </button>
      </Tooltip>
    )
  })

  const formBody = (
    <Form form={form} layout="vertical" style={{ marginTop: 8 }}>
      <Form.Item name="date" label="Ngày" rules={[{ required: true, message: 'Chọn ngày' }]}>
        <DatePicker
          style={{ width: '100%' }}
          format="DD/MM/YYYY"
          disabledDate={(current) => (
            current && (current.year() !== year || current.month() + 1 !== month || current.day() === 0)
          )}
        />
      </Form.Item>
      <Form.Item name="name" label="Tên ngày lễ">
        <Input placeholder="VD: Quốc khánh, Giỗ Tổ Hùng Vương…" maxLength={200} />
      </Form.Item>
      <Form.Item name="note" label="Ghi chú">
        <Input.TextArea rows={2} placeholder="Tùy chọn" maxLength={500} />
      </Form.Item>
    </Form>
  )

  return (
    <>
      <PageToolbar
        left={(
          <>
            {canEdit && (
              <Button type="primary" icon={<PlusOutlined />} onClick={() => openCreate(1)}>
                {isMobile ? null : 'Thêm ngày nghỉ lễ'}
              </Button>
            )}
            {!isMobile && <Text type="secondary">{holidays.length} ngày lễ trong tháng {month}/{year}</Text>}
          </>
        )}
        right={<ReloadButton onClick={fetch} loading={loading} />}
      />

      <div className="hr-day-grid">{dayCells}</div>

      {isMobile ? (
        holidays.length === 0 ? (
          <Empty description="Chưa có ngày nghỉ lễ trong tháng này" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        ) : (
          <div className="mnt-m-card-list">
            {holidays.map((r) => {
              const d = dayjs(r.date)
              return (
                <MaintenanceMobileCard key={r.id} actions={<RowActions actions={[deleteAction(r)]} />}>
                  <div className="mnt-m-card-header">
                    <span className="mnt-m-card-title">{d.format('DD/MM/YYYY')}</span>
                    <Text type="secondary">{WEEKDAY_VI[d.day()]}</Text>
                  </div>
                  <div className="mnt-m-card-subtitle">{r.name || 'Nghỉ lễ'}</div>
                  {r.note ? <div className="mnt-m-card-meta"><span>{r.note}</span></div> : null}
                </MaintenanceMobileCard>
              )
            })}
          </div>
        )
      ) : (
        <Table
          rowKey="id"
          dataSource={holidays}
          columns={columns}
          loading={loading}
          size="small"
          pagination={false}
          locale={{ emptyText: <Empty description="Chưa có ngày nghỉ lễ trong tháng này" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
        />
      )}

      {isMobile ? (
        <Drawer
          title="Thêm ngày nghỉ lễ"
          open={modalOpen}
          onClose={closeForm}
          className="mnt-form-drawer"
          width="100%"
          destroyOnClose
          footer={(
            <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
              <Button onClick={closeForm}>Hủy</Button>
              <Button type="primary" loading={saving} onClick={handleCreate}>Tạo</Button>
            </Space>
          )}
        >
          {formBody}
        </Drawer>
      ) : (
        <Modal
          title="Thêm ngày nghỉ lễ"
          open={modalOpen}
          onOk={handleCreate}
          onCancel={closeForm}
          confirmLoading={saving}
          okText="Tạo"
          cancelText="Hủy"
          destroyOnClose
        >
          {formBody}
        </Modal>
      )}
    </>
  )
}

export default HolidayTab
