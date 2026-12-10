/**
 * Hộp «Sửa ca & Tăng ca hôm nay» của thẻ Đội kỹ thuật hôm nay (chủ app chốt 2026-12-10, phương án A).
 * Mở khi bấm «Sửa ca / Tăng ca» trên thanh việc, hoặc khi thả mép thanh sau khi kéo (giá trị đã quy đổi sẵn —
 * hộp này chính là bước xác nhận). Dòng gộp nhiều người = đổi cho cả nhóm.
 * API: GET / POST /api/work-schedule/board/day-edit/ (backend services/timeline_edit.py).
 */
import { useEffect, useMemo, useState } from 'react'
import { Alert, Modal, Segmented, Select, Skeleton, Switch, TimePicker, Typography, message } from 'antd'
import dayjs from 'dayjs'
import api from '../../../utils/api'
import { askStaffingRemovalReason } from '../../../components/staffingReason/askStaffingRemovalReason'
import { staffingReasonHeaders } from '../../../components/staffingReason/staffingRemovalModel'
import { recordIdsOf, SHIFT_CHOICES, shiftOptionLabel } from '../timelineEditModel'

const { Text } = Typography

const KEEP = 'keep'
const OFF = 'off'

const toDay = (hhmm) => (hhmm ? dayjs(`2000-01-01 ${hhmm}`) : null)

/**
 * props: job, userIds, names {id: tên}, preset { shift?, ot?: {start,end}|null, note? } (từ kéo thả),
 *        onClose(), onSaved()
 */
export default function TimelineEditModal({ open, job, userIds = [], names = {}, preset = null, onClose, onSaved }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [recordId, setRecordId] = useState(null)
  const [shift, setShift] = useState(KEEP)
  const [otOn, setOtOn] = useState(false)
  const [otRange, setOtRange] = useState([null, null])
  const [saving, setSaving] = useState(false)

  const kind = job?.source
  const ids = useMemo(() => recordIdsOf(job), [job])

  useEffect(() => {
    if (!open || !kind || !ids.length) return
    let alive = true
    setData(null)
    setError(null)
    api.get('/work-schedule/board/day-edit/', { params: { kind, ids: ids.join(',') } })
      .then((res) => {
        if (!alive) return
        const payload = res.data
        setData(payload)
        const has = (rec) => userIds.some((uid) => rec.shifts?.[uid] || rec.ot?.[uid])
        setRecordId((payload.records.find(has) || payload.records[0])?.id ?? null)
      })
      .catch((err) => alive && setError(err?.response?.data?.detail || 'Không tải được lịch của việc'))
    return () => { alive = false }
  }, [open, kind, ids, userIds])

  const record = data?.records?.find((r) => r.id === recordId) || null

  // Giá trị hiện tại của nhóm trên phiếu đang chọn → giá trị ban đầu của hộp (kéo thả thì lấy giá trị đã quy đổi)
  const current = useMemo(() => {
    if (!record) return null
    const shifts = userIds.map((uid) => record.shifts?.[uid] || null)
    const ots = userIds.map((uid) => record.ot?.[uid] || null)
    const same = (arr, key) => arr.every((v) => key(v) === key(arr[0]))
    return {
      shift: same(shifts, (v) => v) ? (shifts[0] || OFF) : KEEP,
      ot: same(ots, (v) => (v ? `${v.start}-${v.end}` : '')) ? ots[0] : undefined,
      locked: ots.some((v) => v?.locked),
    }
  }, [record, userIds])

  useEffect(() => {
    if (!current) return
    const presetShift = preset && 'shift' in preset ? (preset.shift || OFF) : undefined
    setShift(presetShift ?? current.shift)
    const ot = preset && 'ot' in preset ? preset.ot : current.ot
    setOtOn(Boolean(ot))
    setOtRange([toDay(ot?.start), toDay(ot?.end)])
  }, [current, preset])

  const mixedShift = current?.shift === KEEP
  const canEdit = Boolean(record?.can_edit)
  const otEnabled = Boolean(data?.ot_enabled)

  const buildPeople = () => {
    const otValue = otOn && otRange[0] && otRange[1]
      ? { start: otRange[0].format('HH:mm'), end: otRange[1].format('HH:mm') }
      : null
    return userIds.map((uid) => {
      const item = { user_id: uid }
      const curShift = record.shifts?.[uid] || null
      if (shift !== KEEP) {
        const next = shift === OFF ? null : shift
        if (next !== curShift) item.shift = next
      }
      if (otEnabled) {
        const cur = record.ot?.[uid]
        const same = otValue
          ? cur && cur.start === otValue.start && cur.end === otValue.end
          : !cur || cur.from_ticket
        if (!same && !cur?.locked) item.ot = otValue
      }
      return item
    }).filter((item) => 'shift' in item || 'ot' in item)
  }

  const save = async () => {
    if (!record) return
    if (otOn && (!otRange[0] || !otRange[1])) {
      message.warning('Chọn đủ giờ bắt đầu và giờ xong Tăng ca.')
      return
    }
    const people = buildPeople()
    if (!people.length) {
      onClose()
      return
    }
    // Rút người khỏi lưới hôm nay → hỏi nguyên nhân (gửi kèm tin Telegram), như khi lưu lưới trên trang nguồn
    let headers = {}
    const dropped = people.filter((p) => 'shift' in p && p.shift === null)
    const removed = otOn && otEnabled ? [] : dropped
    if (dropped.length && !removed.length) {
      // Bỏ ca nhưng vẫn làm Tăng ca: không phải rút người — ghi rõ nguyên nhân cho tin Telegram
      headers = staffingReasonHeaders('Chuyển sang chỉ làm Tăng ca ngoài giờ')
    }
    if (removed.length) {
      const today = data.today
      const reason = await askStaffingRemovalReason({
        removed: removed.map((p) => ({ userId: p.user_id, dates: [today], all: false })),
        nameOf: (uid) => names[uid],
      })
      if (reason == null) return
      headers = staffingReasonHeaders(reason)
    }
    setSaving(true)
    try {
      const res = await api.post('/work-schedule/board/day-edit/', { kind, record_id: record.id, people }, { headers })
      const adjusted = res.data?.adjusted || []
      if (adjusted.length) {
        message.warning(`Ca được chỉnh theo khung giờ của việc: ${adjusted.map((a) => `${names[a.user_id] || a.user_id} → ${shiftOptionLabel(a.saved)}`).join(', ')}`)
      } else {
        message.success('Đã lưu ca & Tăng ca hôm nay')
      }
      onSaved?.()
      onClose()
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không lưu được')
    } finally {
      setSaving(false)
    }
  }

  const who = userIds.map((uid) => names[uid] || `#${uid}`)
  const place = job?.site_name || job?.title
  const shiftOptions = [
    ...(mixedShift ? [{ value: KEEP, label: 'Giữ nguyên' }] : []),
    ...SHIFT_CHOICES,
    { value: OFF, label: 'Không làm giờ HC' },
  ]

  return (
    <Modal
      open={open}
      title="Sửa ca & Tăng ca hôm nay"
      okText="Lưu"
      cancelText="Hủy"
      onOk={save}
      onCancel={onClose}
      confirmLoading={saving}
      okButtonProps={{ disabled: !canEdit }}
      destroyOnHidden
      width={460}
    >
      <div className="dash-tle">
        <div className="dash-tle-head">
          <Text strong>{place}</Text>
          <Text type="secondary"> · {job?.source_label}</Text>
        </div>
        <div className="dash-tle-who">
          {who.length > 1 ? <>Đổi cho {who.length} người: <b>{who.join(', ')}</b></> : <b>{who[0]}</b>}
        </div>
        {error && <Alert type="warning" showIcon message={error} />}
        {!error && !data && <Skeleton active paragraph={{ rows: 3 }} title={false} />}
        {data && (
          <>
            {data.records.length > 1 && (
              <div className="dash-tle-field">
                <div className="dash-tle-label">{kind === 'project' ? 'Công việc' : 'Phiếu (hệ thống / đợt)'}</div>
                <Select
                  value={recordId}
                  onChange={setRecordId}
                  style={{ width: '100%' }}
                  options={data.records.map((r) => ({ value: r.id, label: r.title }))}
                />
              </div>
            )}
            {record && !canEdit && (
              <Alert type="info" showIcon message="Bạn chỉ xem được — cần quyền Sửa lưới phân công của việc này." />
            )}
            {record && !record.has_grid && (
              <Alert type="info" showIcon message="Việc chưa có lưới phân công — chỉ sửa được Tăng ca." />
            )}
            <div className="dash-tle-field">
              <div className="dash-tle-label">Ca trên lưới hôm nay</div>
              <Segmented
                block
                value={shift}
                onChange={setShift}
                disabled={!canEdit || !record?.has_grid}
                options={shiftOptions}
              />
              {shift === OFF && (
                <Text type="secondary" className="dash-tle-hint">
                  Bỏ khỏi lưới hôm nay{otOn ? ' — chỉ làm Tăng ca' : ''}.
                </Text>
              )}
            </div>
            <div className="dash-tle-field">
              <div className="dash-tle-label">
                <Switch size="small" checked={otOn} onChange={setOtOn} disabled={!canEdit || !otEnabled || current?.locked} />
                {' '}Tăng ca (ngoài giờ)
              </div>
              {!otEnabled && <Text type="secondary" className="dash-tle-hint">Ghi nhận OT chưa bật (Nhân sự → Cài đặt OT).</Text>}
              {current?.locked && <Text type="secondary" className="dash-tle-hint">Phiếu OT hôm nay đã bắt đầu — không sửa giờ ở đây được.</Text>}
              {current?.ot === undefined && !preset?.ot && (
                <Text type="secondary" className="dash-tle-hint">Giờ Tăng ca của từng người đang khác nhau — lưu sẽ đặt chung một giờ.</Text>
              )}
              {otOn && (
                <TimePicker.RangePicker
                  format="HH:mm"
                  minuteStep={15}
                  order={false}
                  value={otRange}
                  onChange={(v) => setOtRange(v || [null, null])}
                  disabled={!canEdit || current?.locked}
                  placeholder={['Từ', 'Đến']}
                  style={{ width: '100%' }}
                />
              )}
            </div>
            {preset?.note && <Alert type="warning" showIcon message={preset.note} />}
          </>
        )}
      </div>
    </Modal>
  )
}
