import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Checkbox, Input, Modal, Select, Space, Spin, Typography, message } from 'antd'
import dayjs from 'dayjs'
import api from '../../utils/api'
import DateTimeField from '../ui/DateTimeField'
import {
  KIND_LABEL,
  SHIFT_LABEL,
  earlyChanges,
  enteredTime,
  fmtDateTime,
  fmtDay,
  groupByDate,
  initialChecked,
  rowKey,
  selectedRows,
} from './completionModel'
import './completeWork.css'

const { Text } = Typography

const errorText = (err, fallback) => {
  const data = err?.response?.data
  if (typeof data?.detail === 'string') return data.detail
  if (data && typeof data === 'object') {
    const first = Object.values(data)[0]
    if (Array.isArray(first)) return String(first[0])
    if (typeof first === 'string') return first
  }
  return fallback
}

/**
 * Hộp «Xác nhận hoàn thành» dùng chung cho Bảo trì, Sự cố, Sửa chữa, Hạng mục nhỏ, Bảng công việc.
 *
 * options: { kind, id, title, submit(completedAtIso | null) → Promise, onDone() }
 *   submit = API chuyển trạng thái cũ của trang (giữ đồng bộ kho, kế hoạch, chuông…), nhận giờ «Hoàn thành lúc»
 *   người dùng nhập (null = máy chủ áp luật mặc định).
 */
export default function CompleteWorkModal({ options, onClose }) {
  const open = Boolean(options)
  const { kind, id, title } = options || {}
  const [preview, setPreview] = useState(null)
  const [loading, setLoading] = useState(false)
  const [value, setValue] = useState(null)
  const [touched, setTouched] = useState(false)
  const [checked, setChecked] = useState({})
  const [note, setNote] = useState('')
  const [delayReason, setDelayReason] = useState('')
  const [saving, setSaving] = useState(false)
  const reqId = useRef(0)

  const load = async (completedAt) => {
    const current = ++reqId.current
    setLoading(true)
    try {
      const { data } = await api.get(`/work-completion/${kind}/${id}/`, {
        params: completedAt ? { completed_at: completedAt } : {},
      })
      if (current !== reqId.current) return
      setPreview(data)
      setChecked((prev) => initialChecked(data, prev))
      if (!completedAt) setValue(dayjs(data.default_completed_at))
    } catch (err) {
      if (current === reqId.current) message.error(errorText(err, 'Không tải được thông tin xác nhận'))
    } finally {
      if (current === reqId.current) setLoading(false)
    }
  }

  useEffect(() => {
    if (!open) return
    setPreview(null)
    setValue(null)
    setTouched(false)
    setChecked({})
    setNote('')
    setDelayReason('')
    load(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, kind, id])

  useEffect(() => {
    if (!open || !touched || !value) return undefined
    const timer = setTimeout(() => load(dayjs(value).format('YYYY-MM-DDTHH:mm:ss')), 300)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, touched])

  const changeValue = (next) => {
    setTouched(true)
    setValue(next)
  }

  const now = preview?.now ? dayjs(preview.now) : dayjs()
  const planned = preview?.planned_end ? dayjs(preview.planned_end) : null
  const pastPlan = planned && now.isAfter(planned)
  const isDefault = !enteredTime(value, preview?.default_completed_at)
  const extendGroups = useMemo(() => groupByDate(preview?.extend), [preview])
  const early = useMemo(() => earlyChanges(preview), [preview])
  const extendDates = extendGroups.map((g) => g.date)
  // Kế hoạch gốc (services/work_plan.py): xong sau hạn gốc → hỏi lý do trễ
  const plan = preview?.plan || null
  const effectiveEnd = value || (preview?.default_completed_at ? dayjs(preview.default_completed_at) : null)
  const lateVsBaseline = Boolean(
    plan?.planned_end && effectiveEnd && dayjs(effectiveEnd).isAfter(dayjs(plan.planned_end), 'day'),
  )
  const nobodyExtended = extendGroups.length > 0
    && !(preview?.extend || []).some((row) => checked[rowKey(row)])

  const doSubmit = async () => {
    setSaving(true)
    try {
      await options.submit(enteredTime(value, preview?.default_completed_at))
    } catch (err) {
      message.error(errorText(err, 'Không xác nhận hoàn thành được'))
      setSaving(false)
      return
    }
    const rows = selectedRows(preview, checked)
    if (rows.length || note.trim()) {
      try {
        await api.post(`/work-completion/${kind}/${id}/finalize/`, { rows, note: note.trim() })
      } catch (err) {
        message.warning(`Đã hoàn thành, nhưng chưa ghi được người làm phần kéo dài / ghi chú: ${errorText(err, 'lỗi máy chủ')}`)
      }
    }
    if (lateVsBaseline && delayReason && preview?.plan_can_edit) {
      try {
        await api.post(`/work-plan/${kind}/${id}/delay/`, { reason: delayReason })
      } catch (err) {
        message.warning(`Đã hoàn thành, nhưng chưa ghi được lý do trễ: ${errorText(err, 'lỗi máy chủ')}`)
      }
    }
    setSaving(false)
    message.success('Đã xác nhận hoàn thành')
    options.onDone?.()
    onClose()
  }

  const confirm = () => {
    if (!preview?.can_confirm || preview?.error) return
    if (nobodyExtended) {
      Modal.confirm({
        title: `Không ai làm ngày ${extendDates.map(fmtDay).join(', ')}?`,
        content: 'Giờ kết thúc vẫn được ghi, nhưng các ngày kéo dài sẽ trống trên lưới phân công (không tính cho ai).',
        okText: 'Vẫn ghi',
        cancelText: 'Quay lại',
        onOk: doSubmit,
      })
      return
    }
    doSubmit()
  }

  const toggle = (row, on) => setChecked((prev) => ({ ...prev, [rowKey(row)]: on }))

  return (
    <Modal
      open={open}
      title={`Xác nhận hoàn thành${kind ? ` · ${KIND_LABEL[kind] || ''}` : ''}`}
      onCancel={saving ? undefined : onClose}
      maskClosable={!saving}
      destroyOnClose
      width={560}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={saving}>Hủy</Button>,
        <Button
          key="ok"
          type="primary"
          loading={saving}
          disabled={!preview || !preview.can_confirm || Boolean(preview.error) || loading}
          onClick={confirm}
        >
          Xác nhận hoàn thành
        </Button>,
      ]}
    >
      <Spin spinning={loading && !preview}>
        <div className="cw-body">
          {title ? <Text strong className="cw-title">{title}</Text> : null}
          {preview && !preview.can_confirm ? (
            <Alert
              type="error"
              showIcon
              message="Bạn không có quyền xác nhận hoàn thành việc này"
              description="Chỉ người phụ trách hoặc người có quyền Sửa của trang này được xác nhận."
            />
          ) : null}
          {preview && preview.can_confirm && !preview.is_self && preview.leader_name ? (
            <Alert
              type="info"
              showIcon
              message={`Bạn đang xác nhận thay ${preview.leader_name}`}
              description="Hãy nhập đúng giờ hoàn thành thực tế. Hệ thống ghi lại người xác nhận thay và thời điểm xác nhận."
            />
          ) : null}

          {preview ? (
            <div className="cw-plan">
              <Text type="secondary">Kế hoạch:</Text>{' '}
              <Text>{fmtDateTime(preview.start)} → {fmtDateTime(preview.planned_end)}</Text>
              {preview.leader_name ? (
                <>
                  {' · '}<Text type="secondary">Phụ trách:</Text> <Text>{preview.leader_name}</Text>
                </>
              ) : null}
            </div>
          ) : null}

          <div className="cw-field">
            <Text strong>Hoàn thành lúc</Text>
            <DateTimeField
              value={value}
              onChange={changeValue}
              showTime={{ format: 'HH:mm' }}
              format="HH:mm DD/MM/YYYY"
              allowClear={false}
              style={{ width: '100%' }}
              disabledDate={(d) => d && d.isAfter(dayjs(), 'day')}
              status={preview?.error ? 'error' : undefined}
            />
            <Space size={4} wrap className="cw-quick">
              {planned ? (
                <Button size="small" onClick={() => changeValue(planned)} disabled={!pastPlan}>
                  Giờ kế hoạch {planned.format('HH:mm DD/MM')}
                </Button>
              ) : null}
              <Button size="small" onClick={() => changeValue(dayjs().second(0))}>Bây giờ</Button>
            </Space>
            {preview?.error ? <Text type="danger">{preview.error}</Text> : null}
            {preview && !preview.error && pastPlan && isDefault ? (
              <Text type="secondary" className="cw-hint">
                Đã qua giờ kết thúc kế hoạch: mặc định ghi đúng giờ kế hoạch, lưới phân công giữ nguyên.
                Xong sớm hơn hoặc làm muộn hơn thì chọn giờ thực tế.
              </Text>
            ) : null}
          </div>

          {preview?.late_vs_plan && (extendGroups.length || preview.widen?.length) ? (
            <div className="cw-extend">
              <Alert
                type="warning"
                showIcon
                message={`Việc kéo dài sau kế hoạch (đến ${fmtDateTime(preview.completed_at)})`}
                description="Chọn người đã làm phần kéo dài. Chỉ người được tích mới được tính trên Lịch công tác, KPI và Bảng công việc."
              />
              {(preview.widen || []).length ? (
                <div className="cw-group">
                  <Text type="secondary">Đổi ca ngày {fmtDay(preview.widen[0].date)} (làm thêm buổi chiều)</Text>
                  {preview.widen.map((row) => (
                    <Checkbox
                      key={rowKey(row)}
                      checked={Boolean(checked[rowKey(row)])}
                      onChange={(e) => toggle(row, e.target.checked)}
                    >
                      {row.name}: ca {SHIFT_LABEL[row.from]} → {SHIFT_LABEL[row.shift]}
                      {row.busy?.length ? <Text type="warning" className="cw-busy"> · Trùng: {row.busy.join('; ')}</Text> : null}
                    </Checkbox>
                  ))}
                </div>
              ) : null}
              {extendGroups.map((group) => (
                <div key={group.date} className="cw-group">
                  <Text type="secondary">
                    Ai làm ngày {dayjs(group.date).format('DD/MM')}
                    {dayjs(group.date).day() === 0 ? ' (Chủ nhật)' : ''}?
                  </Text>
                  {group.items.map((row) => (
                    <Checkbox
                      key={rowKey(row)}
                      checked={Boolean(checked[rowKey(row)])}
                      onChange={(e) => toggle(row, e.target.checked)}
                    >
                      {row.name} · ca {SHIFT_LABEL[row.shift]}
                      {row.busy?.length ? <Text type="warning" className="cw-busy"> · Trùng: {row.busy.join('; ')}</Text> : null}
                    </Checkbox>
                  ))}
                </div>
              ))}
              {preview.ot_warning ? <Alert type="warning" showIcon message={preview.ot_warning} /> : null}
            </div>
          ) : null}

          {early.length ? (
            <Alert
              type="info"
              showIcon
              message="Xong sớm hơn kế hoạch"
              description={`Lưới phân công sẽ: ${early.join('; ')}.`}
            />
          ) : null}

          {lateVsBaseline ? (
            <div className="cw-field">
              <Alert
                type="warning"
                showIcon
                message={`Trễ so kế hoạch gốc (hạn ${dayjs(plan.planned_end).format('DD/MM/YYYY')})`}
                description={preview?.plan_can_edit
                  ? 'Chọn lý do. Lý do khách quan (không phải «Do đội») thì không trừ điểm Tiến độ của đội.'
                  : 'Người có quyền Sửa có thể ghi lý do trễ sau trong chi tiết việc.'}
              />
              {preview?.plan_can_edit ? (
                <Select
                  style={{ width: '100%', marginTop: 8 }}
                  value={delayReason}
                  onChange={setDelayReason}
                  options={[{ value: '', label: '— Lý do trễ (không bắt buộc) —' }, ...(preview?.delay_reasons || [])]}
                />
              ) : null}
            </div>
          ) : null}

          <div className="cw-field">
            <Text strong>Ghi chú xác nhận <Text type="secondary">(không bắt buộc)</Text></Text>
            <Input.TextArea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              autoSize={{ minRows: 2, maxRows: 4 }}
              placeholder={preview && !preview.is_self && preview.leader_name
                ? `vd. Đã gọi điện xác nhận với ${preview.leader_name}`
                : 'vd. Xong lúc 11:00, quên bấm xác nhận'}
            />
          </div>
        </div>
      </Spin>
    </Modal>
  )
}
