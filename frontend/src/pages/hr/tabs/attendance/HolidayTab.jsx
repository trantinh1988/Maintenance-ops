import { useState, useEffect, useCallback } from 'react'
import {
  Table, Button, DatePicker, Space, Tag, Tooltip, Popconfirm, message,
  Typography, Modal, Input, Form, Empty, Drawer,
} from 'antd'
import {
  PlusOutlined, SyncOutlined, DeleteOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../../../utils/api'
import useIsMobile from '../../../../hooks/useIsMobile'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import { WEEKDAY_VI } from './constants'
import { getDaysInMonth } from './helpers'
import '../../../Maintenance/maintenance.css'

const { Text } = Typography

const HolidayTab = ({ year, month, onMonthChange }) => {
  const isMobile = useIsMobile()
  const [holidays, setHolidays] = useState([])
  const [loading, setLoading]   = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [saving, setSaving]     = useState(false)
  const [form] = Form.useForm()

  const daysInMonth = getDaysInMonth(year, month)
  const holidayDaySet = new Set(holidays.map(h => h.day ?? dayjs(h.date).date()))

  const fetch = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.get('/hr/holidays/', { params: { year, month } })
      setHolidays(res.data?.results || res.data || [])
    } catch { message.error('Không tải được danh sách ngày nghỉ lễ') }
    finally { setLoading(false) }
  }, [year, month])

  useEffect(() => { fetch() }, [fetch])

  const closeForm = () => {
    setModalOpen(false)
    form.resetFields()
  }

  const openCreate = (day) => {
    const d = dayjs(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`)
    form.setFieldsValue({ date: d, name: '', note: '' })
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
      message.success('Đã thêm ngày nghỉ lễ — ô chấm công sẽ hiển thị H và không chỉnh sửa được')
      closeForm()
      fetch()
    } catch (err) {
      if (err?.errorFields) return
      const detail = err?.response?.data?.date?.[0]
        || err?.response?.data?.detail
        || err?.response?.data?.non_field_errors?.[0]
        || 'Không thể tạo ngày nghỉ lễ'
      message.error(detail)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id) => {
    try {
      await api.delete(`/hr/holidays/${id}/`)
      message.success('Đã xóa ngày nghỉ lễ')
      fetch()
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không thể xóa')
    }
  }

  const columns = [
    {
      title: 'Ngày',
      key: 'date',
      width: 160,
      render: (_, r) => {
        const d = dayjs(r.date)
        return (
          <Space>
            <Tag color="magenta" style={{ margin: 0, fontWeight: 700 }}>H</Tag>
            <span style={{ fontWeight: 600 }}>{d.format('DD/MM/YYYY')}</span>
            <Text type="secondary">({WEEKDAY_VI[d.day()]})</Text>
          </Space>
        )
      },
    },
    {
      title: 'Tên ngày lễ',
      dataIndex: 'name',
      render: (v) => v || <Text type="secondary">—</Text>,
    },
    {
      title: 'Ghi chú',
      dataIndex: 'note',
      ellipsis: true,
      render: (v) => v || <Text type="secondary">—</Text>,
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 100,
      align: 'center',
      render: (_, r) => (
        <Popconfirm
          title="Xóa ngày nghỉ lễ này?"
          description="Ngày này sẽ trở lại có thể chấm công bình thường."
          onConfirm={() => handleDelete(r.id)}
          okText="Xóa"
          cancelText="Hủy"
          okButtonProps={{ danger: true }}
        >
          <Button type="link" danger size="small" icon={<DeleteOutlined />}>Xóa</Button>
        </Popconfirm>
      ),
    },
  ]

  // Lưới chọn ngày trong tháng
  const dayCells = Array.from({ length: daysInMonth }, (_, i) => {
    const d = i + 1
    const wd = dayjs(`${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`).day()
    const isSun = wd === 0
    const isHol = holidayDaySet.has(d)
    const holiday = holidays.find(h => (h.day ?? dayjs(h.date).date()) === d)

    return (
      <Tooltip
        key={d}
        title={
          isSun ? 'Chủ Nhật — đã là ngày nghỉ'
            : isHol ? `${holiday?.name || 'Nghỉ lễ'} — click để xem trong bảng`
              : 'Click để thêm ngày nghỉ lễ'
        }
      >
        <button
          type="button"
          disabled={isSun}
          onClick={() => {
            if (isSun) return
            if (isHol) return
            openCreate(d)
          }}
          style={{
            width: isMobile ? 44 : 52,
            height: isMobile ? 48 : 56,
            borderRadius: 8,
            border: `1px solid ${isHol ? '#ffadd2' : isSun ? '#ffccc7' : '#e8e8e8'}`,
            background: isHol ? '#fff0f6' : isSun ? '#fff8f8' : '#fff',
            cursor: isSun || isHol ? 'default' : 'pointer',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
            opacity: isSun ? 0.55 : 1,
            padding: 0,
          }}
        >
          <span style={{
            fontSize: 14,
            fontWeight: 700,
            color: isHol ? '#c41d7f' : isSun ? '#ff4d4f' : '#333',
            lineHeight: 1,
          }}>
            {d}
          </span>
          <span style={{
            fontSize: 10,
            color: isHol ? '#eb2f96' : isSun ? '#ffccc7' : wd === 6 ? '#1677ff' : '#999',
          }}>
            {isHol ? 'H' : WEEKDAY_VI[wd]}
          </span>
        </button>
      </Tooltip>
    )
  })

  const formBody = (
    <Form form={form} layout="vertical" style={{ marginTop: 8 }}>
      <Form.Item
        name="date"
        label="Ngày"
        rules={[{ required: true, message: 'Chọn ngày' }]}
      >
        <DatePicker
          style={{ width: '100%' }}
          format="DD/MM/YYYY"
          disabledDate={(current) => {
            if (!current) return false
            return current.year() !== year
              || current.month() + 1 !== month
              || current.day() === 0
          }}
        />
      </Form.Item>
      <Form.Item name="name" label="Tên ngày lễ">
        <Input placeholder="VD: Quốc khánh, Giỗ Tổ Hùng Vương..." maxLength={200} />
      </Form.Item>
      <Form.Item name="note" label="Ghi chú">
        <Input.TextArea rows={2} placeholder="Tuỳ chọn" maxLength={500} />
      </Form.Item>
    </Form>
  )

  const openAddBlank = () => {
    form.setFieldsValue({ date: dayjs(`${year}-${month}-01`), name: '', note: '' })
    setModalOpen(true)
  }

  return (
    <>
      {isMobile ? (
        <div className="mnt-m-toolbar">
          <div className="mnt-m-toolbar-row">
            <DatePicker
              picker="month"
              value={dayjs(`${year}-${month}-01`)}
              format="MM/YYYY"
              onChange={v => v && onMonthChange(v.year(), v.month() + 1)}
              allowClear={false}
              style={{ width: 110 }}
              size="small"
            />
            <div className="mnt-m-toolbar-actions" style={{ marginLeft: 'auto' }}>
              <Tooltip title="Thêm">
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={openAddBlank}
                  className="mnt-m-btn-icon mnt-m-btn-add"
                  aria-label="Thêm"
                />
              </Tooltip>
              <Tooltip title="Làm mới">
                <Button
                  icon={<SyncOutlined />}
                  onClick={fetch}
                  loading={loading}
                  className="mnt-m-btn-icon mnt-m-btn-reload"
                  aria-label="Làm mới"
                />
              </Tooltip>
            </div>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <Tag color="magenta"><b>H</b> = Ngày nghỉ lễ (hiển thị mờ, không chỉnh sửa trên bảng chấm công)</Tag>
          <div style={{ flex: 1 }} />
          <DatePicker
            picker="month"
            value={dayjs(`${year}-${month}-01`)}
            format="MM/YYYY"
            onChange={v => v && onMonthChange(v.year(), v.month() + 1)}
            allowClear={false}
            style={{ width: 120 }}
          />
          <Button type="primary" icon={<PlusOutlined />} onClick={openAddBlank}>
            Thêm ngày nghỉ lễ
          </Button>
          <Button icon={<SyncOutlined />} onClick={fetch} loading={loading}>Làm mới</Button>
        </div>
      )}

      <div style={{ marginBottom: 16 }}>
        <Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>
          Chọn ngày trong tháng {String(month).padStart(2, '0')}/{year} để tạo ngày nghỉ lễ:
        </Text>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {dayCells}
        </div>
      </div>

      {isMobile ? (
        holidays.length === 0 ? (
          <Empty description="Chưa có ngày nghỉ lễ trong tháng này" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        ) : (
          <div className="mnt-m-card-list">
            {holidays.map((r) => {
              const d = dayjs(r.date)
              return (
                <MaintenanceMobileCard
                  key={r.id}
                  borderColor="#eb2f96"
                  actions={
                    <Popconfirm
                      title="Xóa ngày nghỉ lễ này?"
                      description="Ngày này sẽ trở lại có thể chấm công bình thường."
                      onConfirm={() => handleDelete(r.id)}
                      okText="Xóa"
                      cancelText="Hủy"
                      okButtonProps={{ danger: true }}
                    >
                      <Button type="text" size="small" danger icon={<DeleteOutlined />}>
                        Xóa
                      </Button>
                    </Popconfirm>
                  }
                >
                  <div className="mnt-m-card-header">
                    <span className="mnt-m-card-title">
                      <Tag color="magenta" style={{ margin: 0, fontWeight: 700 }}>H</Tag>{' '}
                      {d.format('DD/MM/YYYY')}
                    </span>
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
          locale={{ emptyText: <Empty description="Chưa có ngày nghỉ lễ trong tháng này" /> }}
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
          footer={
            <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
              <Button onClick={closeForm}>Hủy</Button>
              <Button type="primary" loading={saving} onClick={handleCreate}>Tạo</Button>
            </Space>
          }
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
