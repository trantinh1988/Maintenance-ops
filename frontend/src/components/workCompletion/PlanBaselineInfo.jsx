import { useCallback, useEffect, useState } from 'react'
import { Button, Input, InputNumber, Modal, Select, Space, Typography, message } from 'antd'
import { FieldTimeOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../utils/api'
import StatusTag from '../ui/StatusTag'
import { PLAN_KINDS, formatDays, planStatusLine, planTone } from './planModel'
import './completeWork.css'

const { Text } = Typography

const errorText = (err, fallback) => err?.response?.data?.detail || fallback

/**
 * Dòng «Kế hoạch gốc» trong chi tiết việc (services/work_plan.py): hạn gốc, gia hạn, kết quả
 * (sớm / đúng hạn / trễ), lý do trễ. Nút Gia hạn / Lý do trễ cho người có quyền Sửa module nguồn.
 * Việc chưa có kế hoạch gốc (bắt đầu trước ngày áp dụng, chưa bắt đầu) → không hiện gì.
 */
export default function PlanBaselineInfo({ kind, id, refreshKey }) {
  const [state, setState] = useState(null)
  const [extendOpen, setExtendOpen] = useState(false)
  const [delayOpen, setDelayOpen] = useState(false)
  const [newDays, setNewDays] = useState(null)
  const [reason, setReason] = useState('')
  const [delay, setDelay] = useState('')
  const [delayNote, setDelayNote] = useState('')
  const [saving, setSaving] = useState(false)

  const load = useCallback(() => {
    if (!PLAN_KINDS.includes(kind) || !id) {
      setState(null)
      return undefined
    }
    let alive = true
    api.get('/work-plan/info/', { params: { kind, ids: id } })
      .then(({ data }) => {
        if (!alive) return
        const record = data?.records?.[id] || data?.records?.[String(id)] || null
        setState(record ? { record, canEdit: data.can_edit, reasons: data.reasons || [] } : null)
      })
      .catch(() => alive && setState(null))
    return () => { alive = false }
  }, [kind, id])

  useEffect(() => load(), [load, refreshKey])

  if (!state) return null
  const { record, canEdit, reasons } = state
  const outcome = record.outcome || {}
  const late = ['late', 'overdue'].includes(outcome.status)

  const saveExtend = async () => {
    setSaving(true)
    try {
      await api.post(`/work-plan/${kind}/${id}/extend/`, { planned_days: newDays, reason })
      message.success('Đã gia hạn kế hoạch')
      setExtendOpen(false)
      load()
    } catch (err) {
      message.error(errorText(err, 'Không gia hạn được'))
    } finally {
      setSaving(false)
    }
  }

  const saveDelay = async () => {
    setSaving(true)
    try {
      await api.post(`/work-plan/${kind}/${id}/delay/`, { reason: delay, note: delayNote })
      message.success('Đã lưu lý do trễ')
      setDelayOpen(false)
      load()
    } catch (err) {
      message.error(errorText(err, 'Không lưu được'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="cw-info cw-plan">
      <FieldTimeOutlined />
      {kind === 'incident' ? (
        <Text>
          Hạn xử lý{' '}
          <Text strong>{dayjs(record.planned_end).format('DD/MM HH:mm')}</Text>
        </Text>
      ) : (
        <Text>
          Dự kiến <Text strong>{formatDays(outcome.planned_days)} ngày</Text>
          <Text type="secondary">
            {' '}({dayjs(record.planned_start || record.planned_end).format('DD/MM')} → {dayjs(record.planned_end).format('DD/MM/YYYY')})
          </Text>
        </Text>
      )}
      {outcome.actual_start && kind !== 'incident' ? (
        <Text type="secondary">· bắt đầu thực tế {dayjs(outcome.actual_start).format('DD/MM')}</Text>
      ) : null}
      {outcome.actual_days ? (
        <Text type="secondary">· thực tế {formatDays(outcome.actual_days)} ngày (xong {dayjs(outcome.actual_end).format('DD/MM')})</Text>
      ) : null}
      {(record.extensions || []).length ? (
        <Text type="secondary" title={(record.extensions || []).map((e) => `${dayjs(e.at).format('DD/MM')} ${e.by_name}: ${e.reason}`).join('\n')}>
          · gia hạn {record.extensions.length} lần
        </Text>
      ) : null}
      {outcome.status && outcome.status !== 'open' ? (
        <StatusTag tone={planTone(outcome)}>{planStatusLine(outcome)}</StatusTag>
      ) : null}
      {record.delay_reason ? (
        <Text type="secondary">· Lý do trễ: {record.delay_reason_label}{record.delay_note ? ` (${record.delay_note})` : ''}</Text>
      ) : null}
      {canEdit ? (
        <Space size={4}>
          <Button
            size="small"
            type="link"
            onClick={() => { setNewDays((outcome.planned_days || 1) + 1); setReason(''); setExtendOpen(true) }}
          >
            {kind === 'incident' ? 'Gia hạn' : 'Gia hạn số ngày'}
          </Button>
          {late || record.delay_reason ? (
            <Button
              size="small"
              type="link"
              onClick={() => { setDelay(record.delay_reason || ''); setDelayNote(record.delay_note || ''); setDelayOpen(true) }}
            >
              Lý do trễ
            </Button>
          ) : null}
        </Space>
      ) : null}

      <Modal
        title={kind === 'incident' ? 'Gia hạn xử lý' : 'Gia hạn số ngày thực hiện'}
        open={extendOpen}
        onCancel={() => setExtendOpen(false)}
        onOk={saveExtend}
        okText="Gia hạn"
        cancelText="Hủy"
        okButtonProps={{ loading: saving, disabled: !newDays || newDays <= (outcome.planned_days || 0) || !reason.trim() }}
        destroyOnClose
      >
        <p>
          Hiện dự kiến <b>{formatDays(outcome.planned_days)} ngày</b>. Số ngày dự kiến được chốt khi việc bắt đầu và dùng để chấm
          Tiến độ KPI; sửa ngày trên phiếu không tự đổi số này — muốn đổi thì gia hạn kèm lý do.
        </p>
        <Space direction="vertical" style={{ width: '100%' }}>
          <InputNumber
            style={{ width: 200 }}
            min={(outcome.planned_days || 0) + 0.5}
            max={366}
            step={0.5}
            precision={1}
            value={newDays}
            onChange={setNewDays}
            addonAfter="ngày"
          />
          <Input.TextArea rows={2} maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Lý do gia hạn (bắt buộc)" />
        </Space>
      </Modal>

      <Modal
        title="Lý do trễ"
        open={delayOpen}
        onCancel={() => setDelayOpen(false)}
        onOk={saveDelay}
        okText="Lưu"
        cancelText="Hủy"
        okButtonProps={{ loading: saving }}
        destroyOnClose
      >
        <p>Trễ do lý do khách quan (không phải «Do đội») thì không bị trừ điểm Tiến độ của đội.</p>
        <Space direction="vertical" style={{ width: '100%' }}>
          <Select
            style={{ width: '100%' }}
            value={delay}
            onChange={setDelay}
            options={[{ value: '', label: '— Chưa chọn —' }, ...reasons]}
          />
          <Input maxLength={255} value={delayNote} onChange={(e) => setDelayNote(e.target.value)} placeholder="Ghi chú (không bắt buộc)" />
        </Space>
      </Modal>
    </div>
  )
}
