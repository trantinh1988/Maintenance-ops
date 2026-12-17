import { useCallback, useEffect, useState } from 'react'
import { Button, Card, DatePicker, Empty, Form, Input, InputNumber, Modal, Popconfirm, Spin, Switch, Tag, message } from 'antd'
import dayjs from 'dayjs'
import api, { getApiErrorMessage } from '../../../utils/api'
import { fmtMoney, fmtNum } from './travelModel'
import BotSendCard from './BotSendCard'
import LabelsCard from './LabelsCard'

/** Một dòng cài đặt: tên + giải thích | ô nhập. */
function Row({ name, label, hint, unit, money, step = 1, isSwitch, disabled }) {
  return (
    <div className="ta-setting-row">
      <div>
        <div className="ta-setting-label">{label}</div>
        {hint && <div className="ta-muted">{hint}</div>}
      </div>
      {isSwitch ? (
        <Form.Item name={name} valuePropName="checked" noStyle><Switch disabled={disabled} /></Form.Item>
      ) : (
        <Form.Item name={name} noStyle rules={[{ required: true }]}>
          <InputNumber
            min={0}
            step={step}
            disabled={disabled}
            addonAfter={unit}
            style={{ width: 190 }}
            formatter={money ? (v) => (v == null || v === '' ? '' : Number(v).toLocaleString('vi-VN')) : undefined}
            parser={money ? (v) => String(v || '').replace(/\D/g, '') : undefined}
          />
        </Form.Item>
      )}
    </div>
  )
}

const SECTIONS = [
  {
    title: 'Phụ cấp công trình (xe máy)',
    rows: [
      { name: 'site_half_amount', label: 'Một buổi', hint: 'Làm sáng hoặc chiều ở công trình «Xe máy · TP.HCM» / «Xe máy · ngoài TP.HCM»', unit: 'đ', money: true },
      { name: 'site_full_amount', label: 'Cả ngày', hint: 'Làm cả sáng và chiều (2 buổi)', unit: 'đ', money: true },
    ],
  },
  {
    title: 'Phụ cấp cơm trưa',
    rows: [
      { name: 'lunch_min_km', label: 'Km từ công ty tối thiểu', hint: 'Có công trình cách công ty từ mức này trở lên', unit: 'km', step: 0.5 },
      { name: 'lunch_amount', label: 'Tiền cơm trưa', hint: 'Chỉ khi đi cả ngày / đủ 2 buổi', unit: 'đ', money: true },
    ],
  },
  {
    title: 'Tăng ca đêm (công trình xe máy)',
    rows: [
      { name: 'night_enabled', label: 'Tính phụ cấp tăng ca đêm', hint: 'Tăng ca ngày thường ở công trình «Xe máy · TP.HCM» / «Xe máy · ngoài TP.HCM», bắt đầu từ giờ hết ca chiều (tăng ca sáng sớm không tính). Ghi vào ngày tăng ca kết thúc (qua đêm = ngày hôm sau)', isSwitch: true },
      { name: 'night_min_hours', label: 'Mốc giờ tăng ca', hint: 'Tổng giờ OT đã duyệt cả đêm', unit: 'giờ', step: 0.5 },
      { name: 'night_half_amount', label: 'Dưới mốc giờ', unit: 'đ', money: true },
      { name: 'night_full_amount', label: 'Từ mốc giờ trở lên', unit: 'đ', money: true },
      { name: 'night_meal_amount', label: 'Tiền cơm tối', hint: 'Chỉ khi hôm sau nghỉ bù (B / BS / BC trên bảng chấm công)', unit: 'đ', money: true },
      { name: 'night_meal_min_km', label: 'Cơm tối: km từ công ty tối thiểu', hint: 'Có công trình tăng ca cách công ty từ mức này trở lên', unit: 'km', step: 0.5 },
      { name: 'night_meal_near_enabled', label: 'Cơm tối cả công trình dưới mốc km', hint: 'Bật = công trình gần cũng có cơm tối (vẫn cần nghỉ bù hôm sau)', isSwitch: true },
    ],
  },
  {
    title: 'Tiền xăng',
    rows: [
      { name: 'km_per_liter', label: 'Xe máy chạy được', hint: 'Tiền xăng = tổng km ÷ số này × giá xăng', unit: 'km / lít', step: 0.5 },
      { name: 'fuel_price', label: 'Giá xăng', hint: 'Nhập theo giá hiện tại; đổi giá thì lưu một bản mới', unit: 'đ / lít', money: true },
    ],
  },
  {
    title: 'Công tác tỉnh',
    rows: [
      { name: 'province_per_day', label: 'Mỗi ngày', hint: 'Không tính km, không có PC công trình', unit: 'đ', money: true },
      { name: 'province_sunday_rest', label: 'Chủ nhật nghỉ lại ở tỉnh vẫn tính', hint: 'Chủ nhật nằm giữa hai ngày công tác tỉnh (T7 và T2)', isSwitch: true },
    ],
  },
  {
    title: 'Chủ nhật',
    rows: [
      { name: 'sunday_city_normal', label: 'Đi công trình TP.HCM tính như ngày thường', hint: 'Vẫn có PC công trình, cơm trưa; tắt = chỉ tính km', isSwitch: true },
    ],
  },
]

function versionSummary(v) {
  return `Xăng ${fmtMoney(v.fuel_price)}/lít · ${fmtNum(v.km_per_liter)} km/lít · PC ${fmtMoney(v.site_half_amount)}/${fmtMoney(v.site_full_amount)} · cơm ${fmtMoney(v.lunch_amount)} · đêm ${fmtMoney(v.night_half_amount)}/${fmtMoney(v.night_full_amount)} · tỉnh ${fmtMoney(v.province_per_day)}`
}

export default function SettingsTab({ canEdit }) {
  const [form] = Form.useForm()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.get('/travel-allowance/rates/')
      setData(res.data)
      const base = res.data.versions?.[0] || res.data.example
      form.setFieldsValue({ ...base, effective_from: dayjs(res.data.today), note: '' })
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không tải được cài đặt'))
    } finally {
      setLoading(false)
    }
  }, [form])
  useEffect(() => { load() }, [load])

  const save = async () => {
    const values = await form.validateFields()
    if (data?.has_versions && values.effective_from.isBefore(dayjs(data.today), 'day')) {
      const ok = await new Promise((resolve) => Modal.confirm({
        title: 'Áp dụng lùi ngày?',
        content: `Mọi ngày công tác từ ${values.effective_from.format('DD/MM/YYYY')} (tới bản kế tiếp) sẽ tính lại theo mức này, kể cả phiếu tuần đã xem / đã xuất.`,
        okText: 'Lưu và tính lại',
        cancelText: 'Hủy',
        onOk: () => resolve(true),
        onCancel: () => resolve(false),
      }))
      if (!ok) return
    }
    setSaving(true)
    try {
      await api.post('/travel-allowance/rates/', { ...values, effective_from: values.effective_from.format('YYYY-MM-DD') })
      message.success('Đã lưu bản cài đặt')
      load()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không lưu được'))
    } finally {
      setSaving(false)
    }
  }

  const remove = async (day) => {
    try {
      await api.delete('/travel-allowance/rates/', { params: { effective_from: day } })
      message.success('Đã xóa bản')
      load()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không xóa được'))
    }
  }

  const today = data?.today
  return (
    <Spin spinning={loading}>
      <div className="ta-settings">
        <Card
          size="small"
          className="ta-settings-main"
          title="Cài đặt công tác phí"
          extra={(
            <span className="ta-inline">
              <b>Áp dụng từ</b>
              <Form form={form} component={false}>
                <Form.Item name="effective_from" noStyle rules={[{ required: true }]}>
                  <DatePicker
                    format="DD/MM/YYYY"
                    allowClear={false}
                    disabled={!canEdit}
                  />
                </Form.Item>
              </Form>
            </span>
          )}
        >
          <p className="ta-muted">Mức tiền đổi theo từng thời điểm: mỗi lần đổi lưu thành một bản mới. Mỗi ngày công tác dùng bản có ngày áp dụng gần nhất trước nó, nên bản áp dụng từ hôm nay không làm đổi số của các tuần đã qua.</p>
          <Form form={form} component={false}>
            {SECTIONS.map((sec) => (
              <div key={sec.title} className="ta-setting-section">
                <div className="ta-setting-section-title">{sec.title}</div>
                {sec.rows.map((r) => <Row key={r.name} {...r} disabled={!canEdit} />)}
              </div>
            ))}
            <div className="ta-setting-row">
              <div className="ta-setting-label">Ghi chú</div>
              <Form.Item name="note" noStyle><Input maxLength={255} disabled={!canEdit} style={{ width: 300 }} placeholder="Vd. giá xăng tăng" /></Form.Item>
            </div>
          </Form>
          {canEdit && (
            <div className="ta-settings-foot">
              <span className="ta-muted">{data?.has_versions ? 'Chọn được ngày đã qua (vd giá xăng nhập trễ) — các ngày từ đó tính lại; lưu trùng ngày = sửa bản đó.' : 'Bản đầu tiên chọn ngày tùy ý.'}</span>
              <Button type="primary" onClick={save} loading={saving}>Lưu bản mới</Button>
            </div>
          )}
        </Card>

        <Card size="small" className="ta-settings-history" title="Lịch sử thay đổi">
          {!data?.versions?.length ? (
            <Empty description="Chưa lưu bản nào — đang dùng mức mặc định (giá xăng 0đ)" />
          ) : data.versions.map((v) => {
            const isCurrent = v.effective_from === data.current_from
            const future = v.effective_from > today
            return (
              <div key={v.effective_from} className={`ta-version${isCurrent ? ' is-current' : ''}`}>
                <div className="ta-version-head">
                  <b>Từ {dayjs(v.effective_from).format('DD/MM/YYYY')}</b>
                  {isCurrent && <Tag color="green">Đang dùng</Tag>}
                  {future && <Tag color="orange">Sắp áp dụng</Tag>}
                </div>
                <div className="ta-muted">{versionSummary(v)}</div>
                {v.note && <div>{v.note}</div>}
                <div className="ta-muted">
                  {v.created_by_name || '—'}{v.created_at ? ` · lưu ${dayjs(v.created_at).format('DD/MM HH:mm')}` : ''}
                  {canEdit && data.versions.length > 1 && (
                    <Popconfirm title={future ? 'Xóa bản này?' : 'Xóa bản này? Các ngày của bản này sẽ tính lại theo bản trước đó.'} onConfirm={() => remove(v.effective_from)} okText="Xóa" cancelText="Hủy">
                      <Button type="link" size="small" danger>Xóa bản này</Button>
                    </Popconfirm>
                  )}
                </div>
              </div>
            )
          })}
        </Card>
        <LabelsCard />
        <BotSendCard />
      </div>
    </Spin>
  )
}
