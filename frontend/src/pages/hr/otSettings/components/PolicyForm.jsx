import { useEffect, useState } from 'react'
import {
  Alert, Button, Card, Checkbox, Col, DatePicker, Form, Input, InputNumber, Popconfirm, Row, Select, Space, Switch,
  TimePicker, Typography, message,
} from 'antd'
import { SaveOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../../../utils/api'
import { StatusTag } from '../../../../components/ui'
import WindowsField from './WindowsField'
import {
  HOUR_OPTIONS, ROUNDING_OPTIONS, defaultEffective, disablePastDays, formToPolicy, formatDay, policyToForm,
} from '../otSettingsModel'

const { Text } = Typography

const Minutes = ({ name, label, extra, max = 1440, unit = 'phút' }) => (
  <Form.Item name={name} label={label} extra={extra} rules={[{ required: true, message: 'Nhập số' }]}>
    <InputNumber min={0} max={max} style={{ width: '100%' }} addonAfter={unit} />
  </Form.Item>
)

const Toggle = ({ name, label, extra }) => (
  <Form.Item name={name} label={label} extra={extra} valuePropName="checked">
    <Switch />
  </Form.Item>
)

/**
 * Thông số vận hành (đặc tả 11.1–11.6) — lưu một lần thành một phiên bản «Áp dụng từ ngày».
 * editing = bản tương lai đang sửa (null = bản hiện hành).
 */
export default function PolicyForm({ data, canEdit, editing, onEdit, onCancelEdit, onSaved }) {
  const [form] = Form.useForm()
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const source = editing || data?.policy?.current
  const options = data?.options || {}

  useEffect(() => {
    if (!source) return
    form.resetFields()
    form.setFieldsValue({
      ...policyToForm(source),
      effective_from: editing ? dayjs(editing.effective_from) : defaultEffective(),
      note: '',
    })
    setDirty(false)
  }, [source, editing, form])

  const save = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      const response = await api.post('/hr/ot-settings/policy/', {
        ...formToPolicy(values),
        effective_from: values.effective_from.format('YYYY-MM-DD'),
        note: values.note || '',
      })
      setDirty(false)
      message.success(`Đã lưu, áp dụng từ ${values.effective_from.format('DD/MM/YYYY')}`)
      onSaved(getResponseObject(response))
    } catch (error) {
      if (!error?.errorFields) message.error(error?.response?.data?.detail || 'Không lưu được Cài đặt OT')
    } finally {
      setSaving(false)
    }
  }

  const deleteUpcoming = async (effectiveFrom) => {
    try {
      const response = await api.delete('/hr/ot-settings/policy/', { params: { effective_from: effectiveFrom } })
      message.success('Đã xóa bản chưa áp dụng')
      onSaved(getResponseObject(response))
    } catch (error) {
      message.error(error?.response?.data?.detail || 'Không xóa được')
    }
  }

  const upcoming = data?.policy?.upcoming || []
  const current = data?.policy?.current

  return (
    <Form form={form} layout="vertical" disabled={!canEdit} onValuesChange={() => setDirty(true)}>
      <Card className="glass ot-card" title="Thông số đang áp dụng"
        extra={current?.saved ? <StatusTag tone="info">Từ {formatDay(current.effective_from)}</StatusTag>
          : <StatusTag tone="neutral">Mặc định (chưa lưu lần nào)</StatusTag>}>
        {editing ? (
          <Alert type="warning" showIcon style={{ marginBottom: 12 }}
            message={`Đang sửa bản áp dụng từ ${formatDay(editing.effective_from)}`}
            action={<Button size="small" onClick={onCancelEdit}>Quay về bản hiện hành</Button>} />
        ) : null}
        {upcoming.length ? (
          <div className="ot-upcoming">
            <Text type="secondary">Bản đã lên lịch:</Text>
            {upcoming.map((row) => (
              <Space key={row.effective_from} size={4}>
                <StatusTag tone="warning">Từ {formatDay(row.effective_from)}</StatusTag>
                {canEdit ? (
                  <>
                    <Button size="small" type="link" onClick={() => onEdit(row)}>Sửa</Button>
                    <Popconfirm title="Xóa bản chưa áp dụng này?" okText="Xóa" cancelText="Không"
                      onConfirm={() => deleteUpcoming(row.effective_from)}>
                      <Button size="small" type="link" danger>Xóa</Button>
                    </Popconfirm>
                  </>
                ) : null}
              </Space>
            ))}
          </div>
        ) : null}
        <Text type="secondary">
          Mỗi lần lưu tạo một bản có ngày áp dụng. Phiếu OT tính theo bản hiệu lực ở ngày bắt đầu phiếu — phiếu cũ không bị tính lại.
        </Text>
      </Card>

      <Row gutter={[16, 16]} className="ot-grid">
        <Col xs={24} xl={12}>
          <Card className="glass ot-card" title="Khung giờ làm việc">
            <WindowsField name="weekday_hours" label="Giờ hành chính Thứ 2 – Thứ 6" disabled={!canEdit} />
            <WindowsField name="saturday_hours" label="Giờ hành chính Thứ 7" disabled={!canEdit}
              emptyText="Không có khung giờ = Thứ 7 nghỉ cả ngày" />
            <Form.Item name="weekly_off_days" label="Ngày nghỉ hằng tuần (cả ngày tính OT)">
              <Checkbox.Group options={options.weekdays || []} />
            </Form.Item>
            <Row gutter={12}>
              <Col xs={24} sm={12}>
                <Form.Item name="lunch" label="Nghỉ trưa (không tính OT)" rules={[{ required: true, message: 'Chọn giờ' }]}>
                  <TimePicker.RangePicker format="HH:mm" minuteStep={5} allowClear={false} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Toggle name="deduct_lunch_off_days" label="Trừ nghỉ trưa vào ngày nghỉ / lễ" />
              </Col>
              <Col xs={12}>
                <Form.Item name="night_start" label="Giờ đêm từ" extra="Ghi riêng để tính phụ cấp đêm"
                  rules={[{ required: true, message: 'Chọn giờ' }]}>
                  <TimePicker format="HH:mm" minuteStep={15} allowClear={false} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col xs={12}>
                <Form.Item name="night_end" label="đến (sáng hôm sau)" rules={[{ required: true, message: 'Chọn giờ' }]}>
                  <TimePicker format="HH:mm" minuteStep={15} allowClear={false} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
            </Row>
            <Text type="secondary" className="ot-hint">
              Đây là nguồn giờ hành chính duy nhất: Lịch công tác và Chấm công đọc lại khi bản này có hiệu lực.
            </Text>
          </Card>
        </Col>

        <Col xs={24} xl={12}>
          <Card className="glass ot-card" title="Nhắc việc">
            <Row gutter={12}>
              <Col xs={24} sm={12}><Minutes name="remind_planned_minutes" label="Nhắc OT có kế hoạch trước" /></Col>
              <Col xs={24} sm={12}>
                <Form.Item name="unknown_time_prompt" label="Giờ hỏi ô «Chưa rõ giờ»" extra="Để trống = giờ kết thúc hành chính">
                  <TimePicker format="HH:mm" minuteStep={15} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}><Minutes name="b2_remind_minutes" label="Nhắc «Cần ở lại?» trước giờ kết thúc" /></Col>
              <Col xs={24} sm={12}><Minutes name="missing_end_photo_minutes" label="Nhắc thiếu ảnh Xong việc sau giờ dự kiến" /></Col>
              <Col xs={24} sm={12}>
                <Form.Item name="end_photo_deadline" label="Hạn chót ảnh Xong việc (sáng hôm sau)"
                  rules={[{ required: true, message: 'Chọn giờ' }]}>
                  <TimePicker format="HH:mm" minuteStep={15} allowClear={false} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item name="quick_hours" label="Nút giờ nhanh trên lưới" rules={[{ required: true, message: 'Chọn giờ' }]}>
                  <Select mode="multiple" options={HOUR_OPTIONS} maxCount={8} />
                </Form.Item>
              </Col>
              <Col xs={24}>
                <Form.Item name="b2_kinds" label="Loại việc nhận nhắc «Cần ở lại?»">
                  <Checkbox.Group options={options.kinds || []} />
                </Form.Item>
              </Col>
            </Row>
          </Card>
        </Col>

        <Col xs={24} xl={12}>
          <Card className="glass ot-card" title="Tính giờ">
            <Row gutter={12}>
              <Col xs={24} sm={12}><Minutes name="b2_threshold_minutes" label="Ngưỡng tối thiểu khi làm lố giờ (B2)"
                extra="Dưới ngưỡng thì hủy phiếu" /></Col>
              <Col xs={24} sm={12}><Minutes name="callout_minimum_minutes" label="Mức tối thiểu mỗi lần gọi ra (B1, B3)"
                extra="120 phút = 2 giờ" /></Col>
              <Col xs={24} sm={12}><Minutes name="callout_merge_minutes" label="Khoảng gộp các lần gọi liên tiếp" /></Col>
              <Col xs={24} sm={12}><Minutes name="planned_tolerance_minutes" label="Dung sai so với giờ dự kiến"
                extra="Vượt thì gắn cờ" /></Col>
              <Col xs={24} sm={12}>
                <Form.Item name="rounding_minutes" label="Làm tròn giờ OT (xuống)">
                  <Select options={ROUNDING_OPTIONS} />
                </Form.Item>
              </Col>
            </Row>
          </Card>
        </Col>

        <Col xs={24} xl={12}>
          <Card className="glass ot-card" title="Duyệt và xác nhận">
            <Row gutter={12}>
              <Col xs={24} sm={12}><Minutes name="pending_start_after_minutes" label="Chờ duyệt B2 quá thì vẫn cho bắt đầu" /></Col>
              <Col xs={24} sm={12}><Minutes name="staff_auto_agree_hours" label="Nhân viên không xác nhận = đồng ý sau" unit="giờ" max={720} /></Col>
              <Col xs={24} sm={12}><Minutes name="review_remind_hours" label="Phiếu Duyệt sau chưa duyệt: nhắc lại sau" unit="giờ" max={720} /></Col>
              <Col xs={24} sm={12}><Minutes name="escalate_hours" label="Chuyển cấp trên sau" unit="giờ" max={720} /></Col>
              <Col xs={24}>
                <Form.Item name="escalate_user_ids" label="Người nhận khi chuyển cấp trên">
                  <Select mode="multiple" allowClear showSearch optionFilterProp="label" placeholder="Chọn người nhận"
                    options={(options.escalate_candidates || []).map((user) => ({ value: user.id, label: user.name }))} />
                </Form.Item>
              </Col>
            </Row>
          </Card>
        </Col>

        <Col xs={24} xl={12}>
          <Card className="glass ot-card" title="Kiểm soát">
            <Row gutter={12}>
              <Col xs={24} sm={12}>
                <Toggle name="gps_required" label="Lấy GPS khi chụp ảnh (lệch chỉ gắn cờ)"
                  extra="Công trình chưa có tọa độ — bật cần nhập tọa độ cho từng công trình." />
              </Col>
              <Col xs={24} sm={12}><Minutes name="gps_radius_m" label="Bán kính GPS hợp lệ" unit="m" max={100000} /></Col>
              <Col xs={24}>
                <Toggle name="allow_gallery" label="Cho chọn ảnh OT từ thư viện" extra="Tắt = chỉ chụp mới (web mở camera, Telegram từ chối ảnh chuyển tiếp / dạng File)." />
              </Col>
            </Row>
          </Card>
        </Col>
      </Row>

      {canEdit ? (
        <Card className="glass ot-card ot-save">
          <Space wrap align="end" size={12}>
            <Form.Item name="effective_from" label="Áp dụng từ ngày" rules={[{ required: true, message: 'Chọn ngày' }]} style={{ marginBottom: 0 }}>
              <DatePicker format="DD/MM/YYYY" disabledDate={disablePastDays} allowClear={false} />
            </Form.Item>
            <Form.Item name="note" label="Ghi chú lần sửa" style={{ marginBottom: 0, minWidth: 240 }}>
              <Input placeholder="Vd: Áp dụng giờ mùa hè" maxLength={255} />
            </Form.Item>
            <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty} onClick={save}>
              Lưu thông số
            </Button>
            {dirty ? <StatusTag tone="warning">Chưa lưu</StatusTag> : null}
          </Space>
        </Card>
      ) : null}
    </Form>
  )
}
