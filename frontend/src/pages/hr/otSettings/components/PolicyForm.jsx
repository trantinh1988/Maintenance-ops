import { useEffect, useState } from 'react'
import {
  Alert, Button, Card, Checkbox, DatePicker, Form, Input, InputNumber, Popconfirm, Select, Space, Switch,
  TimePicker, Typography, message,
} from 'antd'
import { SaveOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../../../utils/api'
import { StatusTag } from '../../../../components/ui'
import WindowsField from './WindowsField'
import { SettingRow, SettingSection } from './SettingRow'
import {
  HOUR_OPTIONS, OT_SOURCES, ROUNDING_OPTIONS, defaultEffective, disablePastDays, formToPolicy, formatDay, policyToForm,
} from '../otSettingsModel'

const { Text } = Typography

const Amount = ({ name, max = 1440, unit = 'phút' }) => (
  <Form.Item name={name} rules={[{ required: true, message: 'Nhập số' }]} className="ot-field">
    <InputNumber min={0} max={max} addonAfter={unit} className="ot-input-number" />
  </Form.Item>
)

const Toggle = ({ name }) => (
  <Form.Item name={name} valuePropName="checked" className="ot-field">
    <Switch checkedChildren="Bật" unCheckedChildren="Tắt" />
  </Form.Item>
)

const Clock = ({ name, required = true, step = 15 }) => (
  <Form.Item name={name} className="ot-field" rules={required ? [{ required: true, message: 'Chọn giờ' }] : undefined}>
    <TimePicker format="HH:mm" minuteStep={step} allowClear={!required} className="ot-input-time" />
  </Form.Item>
)

/** Tên các loại OT dùng trong trang — cùng nhãn ot_source_label ở Duyệt OT / Bảng công việc. */
const sourceTag = (code) => <StatusTag tone="neutral">{OT_SOURCES[code].label}</StatusTag>

/**
 * Tab «Quy định tính OT» (đặc tả 11.1–11.6) — lưu một lần thành một phiên bản «Áp dụng từ ngày».
 * Nhóm theo luồng làm việc: giờ hành chính → từng loại OT → cách tính giờ → ảnh → duyệt.
 * editing = bản tương lai đang sửa (null = bản hiện hành).
 */
export default function PolicyForm({ data, canEdit, editing, onEdit, onCancelEdit, onSaved, onDirtyChange }) {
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

  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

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
      if (!error?.errorFields) message.error(error?.response?.data?.detail || 'Không lưu được Quy định tính OT')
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
      <Card className="glass ot-card ot-section">
        <div className="ot-version">
          <div className="ot-version-main">
            <Text strong>Bản đang áp dụng</Text>
            {current?.saved ? <StatusTag tone="info">Từ {formatDay(current.effective_from)}</StatusTag>
              : <StatusTag tone="neutral">Mặc định (chưa lưu lần nào)</StatusTag>}
            {upcoming.map((row) => (
              <Space key={row.effective_from} size={2}>
                <StatusTag tone="warning">Đã lên lịch từ {formatDay(row.effective_from)}</StatusTag>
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
          <Text type="secondary" className="ot-version-help">
            Mỗi lần lưu tạo một bản có «Áp dụng từ ngày». Phiếu OT tính theo bản có hiệu lực ở ngày bắt đầu phiếu
            — phiếu cũ không bị tính lại.
          </Text>
        </div>
        {editing ? (
          <Alert type="warning" showIcon style={{ marginTop: 12 }}
            message={`Đang sửa bản áp dụng từ ${formatDay(editing.effective_from)}`}
            action={<Button size="small" onClick={onCancelEdit}>Quay về bản hiện hành</Button>} />
        ) : null}
        <div className="ot-glossary">
          <Text type="secondary">Các loại OT nhắc tới bên dưới:</Text>
          {Object.entries(OT_SOURCES).map(([code, item]) => (
            <div className="ot-glossary-item" key={code}>
              {sourceTag(code)}
              <span>{item.desc}</span>
            </div>
          ))}
        </div>
      </Card>

      <SettingSection title="1. Giờ hành chính & ngày nghỉ"
        desc="Nguồn giờ hành chính duy nhất của hệ thống — Lịch công tác, Chấm công, Bảng OT đọc từ đây. Làm ngoài các khung giờ này mới tính OT.">
        <SettingRow title="Giờ hành chính Thứ 2 – Thứ 6" help="Có thể chia nhiều khung, vd. sáng 07:30–11:30 và chiều 13:00–17:00.">
          <WindowsField name="weekday_hours" disabled={!canEdit} />
        </SettingRow>
        <SettingRow title="Giờ hành chính Thứ 7" help="Để trống = Thứ 7 nghỉ cả ngày, làm Thứ 7 tính OT ngày nghỉ.">
          <WindowsField name="saturday_hours" disabled={!canEdit} emptyText="Không có khung giờ — Thứ 7 nghỉ" />
        </SettingRow>
        <SettingRow title="Ngày nghỉ hằng tuần" help="Làm vào những ngày này thì cả ngày tính OT, theo hệ số ngày nghỉ.">
          <Form.Item name="weekly_off_days" className="ot-field">
            <Checkbox.Group options={options.weekdays || []} />
          </Form.Item>
        </SettingRow>
        <SettingRow title="Giờ nghỉ trưa" help="Không tính vào giờ OT.">
          <Form.Item name="lunch" rules={[{ required: true, message: 'Chọn giờ' }]} className="ot-field">
            <TimePicker.RangePicker format="HH:mm" minuteStep={5} allowClear={false} className="ot-input-range" />
          </Form.Item>
        </SettingRow>
        <SettingRow title="Trừ giờ nghỉ trưa cả vào ngày nghỉ / ngày lễ"
          help="Tắt = làm xuyên trưa ngày nghỉ / ngày lễ vẫn tính đủ giờ.">
          <Toggle name="deduct_lunch_off_days" />
        </SettingRow>
        <SettingRow title="Khung giờ đêm"
          help="Phút OT trong khung này ghi riêng để cộng phụ cấp làm đêm (tab Hệ số lương). Giờ kết thúc thuộc sáng hôm sau.">
          <Space size={8} wrap align="start">
            <Clock name="night_start" />
            <span className="ot-sep">đến</span>
            <Clock name="night_end" />
          </Space>
        </SettingRow>
      </SettingSection>

      <SettingSection title={<>2. OT có kế hoạch {sourceTag('A')}</>}
        desc="Ô Tăng ca lập trước trên lưới phân công (Bảo trì, Sự cố, Sửa chữa, Hạng mục nhỏ, Dự án).">
        <SettingRow title="Giờ bắt đầu chọn nhanh" help="Các nút giờ hiện sẵn khi mở ô Tăng ca trên lưới (tối đa 8).">
          <Form.Item name="quick_hours" rules={[{ required: true, message: 'Chọn giờ' }]} className="ot-field">
            <Select mode="multiple" options={HOUR_OPTIONS} maxCount={8} />
          </Form.Item>
        </SettingRow>
        <SettingRow title="Nhắc trước giờ bắt đầu"
          help="Bot Telegram nhắc người phụ trách và người có ô Tăng ca (cả phiếu yêu cầu / xin tăng ca đã duyệt), kèm nút 📍 Bắt đầu. Chưa bắt đầu thì 10 phút trước giờ bắt đầu nhắc lại người phụ trách lần 2.">
          <Amount name="remind_planned_minutes" />
        </SettingRow>
        <SettingRow title="Giờ hỏi chốt ô «Chưa rõ giờ»"
          help="Ô Tăng ca chưa có giờ bắt đầu: bot hỏi người phụ trách vào giờ này. Để trống = lúc hết giờ hành chính.">
          <Clock name="unknown_time_prompt" required={false} />
        </SettingRow>
      </SettingSection>

      <SettingSection title={<>3. Ở lại sau giờ hành chính {sourceTag('B2')}</>}
        desc="Việc đang làm dở cuối ngày: bot hỏi người phụ trách có cần ở lại không.">
        <SettingRow title="Loại việc được hỏi «Cần ở lại?»">
          <Form.Item name="b2_kinds" className="ot-field">
            <Checkbox.Group options={options.kinds || []} />
          </Form.Item>
        </SettingRow>
        <SettingRow title="Hỏi «Cần ở lại?» trước giờ tan làm"
          help="Gửi cho người phụ trách việc Đang làm có cập nhật / ảnh / ghi chú hôm nay mà chưa có phiếu OT.">
          <Amount name="b2_remind_minutes" />
        </SettingRow>
        <SettingRow title="Thời gian ở lại tối thiểu" help="Ở lại ít hơn mức này thì phiếu tự hủy, không tính OT.">
          <Amount name="b2_threshold_minutes" />
        </SettingRow>
      </SettingSection>

      <SettingSection title="4. Cách tính giờ OT">
        <SettingRow title={<>Giờ tính tối thiểu mỗi lần gọi ra {sourceTag('B1')} {sourceTag('B3')}</>}
          help="Làm ít hơn vẫn được tính đủ mức này (120 phút = 2 giờ). Phần bù hiện ở cột «Giờ bù tối thiểu» của Bảng OT.">
          <Amount name="callout_minimum_minutes" />
        </SettingRow>
        <SettingRow title="Gộp các lần gọi ra gần nhau"
          help="Các lần gọi ra cách nhau ít hơn khoảng này tính chung một cụm — chỉ bù tối thiểu một lần cho cả cụm.">
          <Amount name="callout_merge_minutes" />
        </SettingRow>
        <SettingRow title="Phiếu duyệt trước không có giờ dự kiến xong"
          help="Làm quá số phút này thì gắn cờ «Quản lý xem lại» thay vì tự vào Bảng OT (0 = không gắn).">
          <Amount name="open_end_flag_minutes" />
        </SettingRow>
        <SettingRow title="Độ lệch cho phép so với giờ dự kiến"
          help="Được bắt đầu sớm hơn giờ dự kiến tối đa chừng này. Bắt đầu / kết thúc lệch quá mức này thì gắn cờ để quản lý xem lại.">
          <Amount name="planned_tolerance_minutes" />
        </SettingRow>
        <SettingRow title="Làm tròn giờ OT" help="Làm tròn xuống theo bước đã chọn, sau khi đã cộng giờ bù tối thiểu.">
          <Form.Item name="rounding_minutes" className="ot-field">
            <Select options={ROUNDING_OPTIONS} className="ot-input-select" />
          </Form.Item>
        </SettingRow>
      </SettingSection>

      <SettingSection title="Nghỉ giữa ca khi làm OT"
        desc="Trừ thời gian nghỉ (ăn tối, ăn khuya…) khỏi giờ OT. Áp cho từng lượt OT; 0 phút = không trừ. Nghỉ trưa ngày nghỉ / lễ vẫn theo mục 1.">
        <SettingRow title="Ngày thường (gồm làm đêm): phút nghỉ"
          help="Ví dụ làm 21:00 → 06:00, nghỉ 30 phút thì giờ OT = 8,5 giờ.">
          <Amount name="weekday_break_minutes" />
        </SettingRow>
        <SettingRow title="Ngày thường: chỉ trừ khi lượt OT dài từ" help="Lượt ngắn hơn mức này không trừ nghỉ.">
          <Amount name="weekday_break_after_minutes" />
        </SettingRow>
        <SettingRow title="Ngày nghỉ / ngày lễ: phút nghỉ giữa ca" help="Trừ thêm ngoài giờ nghỉ trưa (nếu đã bật trừ nghỉ trưa).">
          <Amount name="offday_break_minutes" />
        </SettingRow>
        <SettingRow title="Ngày nghỉ / ngày lễ: chỉ trừ khi làm từ" help="Tính trên phần giờ của ngày nghỉ / lễ trong lượt.">
          <Amount name="offday_break_after_minutes" />
        </SettingRow>
      </SettingSection>

      <SettingSection title="5. Ảnh hiện trường & kết thúc phiếu"
        desc="Bắt đầu và Xong việc đều cần ảnh chụp tại công trình.">
        <SettingRow title="Nhắc gửi ảnh Xong việc"
          help="Quá giờ dự kiến xong chừng này mà chưa có ảnh Xong việc thì bot nhắc người phụ trách.">
          <Amount name="missing_end_photo_minutes" />
        </SettingRow>
        <SettingRow title="Hạn chót gửi ảnh Xong việc (sáng hôm sau)"
          help="Quá hạn: phiếu tự đóng với 0 phút, gắn cờ «Thiếu ảnh Xong việc» — quản lý chỉnh giờ rồi mới duyệt.">
          <Clock name="end_photo_deadline" />
        </SettingRow>
        <SettingRow title="Cho chọn ảnh có sẵn trong máy"
          help="Tắt = bắt buộc chụp mới: web mở camera, Telegram từ chối ảnh chuyển tiếp hoặc gửi dạng File.">
          <Toggle name="allow_gallery" />
        </SettingRow>
        <SettingRow title="Ghi vị trí GPS khi chụp ảnh"
          help="CHƯA ÁP DỤNG — ảnh Telegram không kèm vị trí, cần tọa độ công trình; bật ô này hiện chưa có tác dụng.">
          <Toggle name="gps_required" />
        </SettingRow>
        <SettingRow title="Bán kính hợp lệ quanh công trình" help="Chụp trong bán kính này coi là đúng vị trí.">
          <Amount name="gps_radius_m" unit="m" max={100000} />
        </SettingRow>
      </SettingSection>

      <SettingSection title="6. Duyệt & xác nhận giờ"
        desc="Người duyệt = người có quyền Duyệt OT và nằm trong danh sách Người duyệt OT (tab Bật & phạm vi). Không ai tự duyệt OT của mình.">
        <SettingRow title="Phiếu chờ duyệt: vẫn cho bắt đầu sau"
          help="Quản lý chưa trả lời trong khoảng này (tính từ lúc tạo phiếu) thì người làm vẫn bắt đầu được, duyệt sau.">
          <Amount name="pending_start_after_minutes" />
        </SettingRow>
        <SettingRow title="Tự đồng ý giờ OT sau"
          help="Nhân viên không bấm Đúng / Sai trong khoảng này thì coi như đồng ý. Người chưa liên kết Telegram không tự đồng ý — chuyển Quản lý xem lại.">
          <Amount name="staff_auto_agree_hours" unit="giờ" max={720} />
        </SettingRow>
        <SettingRow title="Nhắc người duyệt sau"
          help="Phiếu đã xong mà chưa được duyệt quá khoảng này thì bot nhắc lại người duyệt.">
          <Amount name="review_remind_hours" unit="giờ" max={720} />
        </SettingRow>
        <SettingRow title="Chuyển cấp trên sau" help="Vẫn chưa duyệt quá khoảng này thì gửi cho «Người nhận khi chuyển cấp trên» (tab Bật & phạm vi).">
          <Amount name="escalate_hours" unit="giờ" max={720} />
        </SettingRow>
      </SettingSection>

      {canEdit ? (
        <div className="ot-savebar">
          <Form.Item name="effective_from" label="Áp dụng từ ngày" rules={[{ required: true, message: 'Chọn ngày' }]} className="ot-field">
            <DatePicker format="DD/MM/YYYY" disabledDate={disablePastDays} allowClear={false} />
          </Form.Item>
          <Form.Item name="note" label="Ghi chú lần sửa" className="ot-field ot-savebar-note">
            <Input placeholder="Vd: Áp dụng giờ mùa hè" maxLength={255} />
          </Form.Item>
          <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty} onClick={save}>
            Lưu quy định
          </Button>
          {dirty ? <StatusTag tone="warning">Chưa lưu</StatusTag> : null}
        </div>
      ) : null}
    </Form>
  )
}
