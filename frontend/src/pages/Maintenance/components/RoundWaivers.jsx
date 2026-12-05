import { useCallback, useEffect, useState } from 'react'
import { Button, Input, Modal, Radio, Space, Tag, message } from 'antd'
import { CheckOutlined, CloseOutlined, StopOutlined } from '@ant-design/icons'
import api, { getApiErrorMessage } from '../../../utils/api'
import { formatDate } from '../../maintenanceOverview/overviewModel'

/**
 * Bỏ / gộp đợt bảo trì trễ (lộ trình D2) — API /maintenance-round-waivers/ (services/round_waivers.py).
 * Người có quyền Sửa Kế hoạch đề xuất (bắt buộc lý do); người khác có quyền Xóa Kế hoạch duyệt.
 * Đợt đã duyệt không còn tính quá hạn.
 */
const REASON_MIN = 10

export function useRoundWaivers() {
  const [state, setState] = useState({ results: [], can_propose: false, can_approve: false, ready: false })
  const [loading, setLoading] = useState(false)
  const reload = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.get('/maintenance-round-waivers/', { params: { status: 'pending' } })
      setState(res.data || {})
    } catch {
      setState((s) => ({ ...s, results: [] }))
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    reload()
  }, [reload])
  return { ...state, loading, reload }
}

/**
 * Hộp đề xuất bỏ / gộp đợt cho một dòng Quá hạn hoặc Nợ đợt (`row.state === 'owed'`: HĐ đã hết hạn).
 * Đợt nợ: HĐ đã gia hạn → «Gộp vào đợt 1 HĐ mới» hoặc Bỏ; HĐ chưa gia hạn không còn đợt sau → chỉ Bỏ.
 */
export function ProposeWaiverModal({ row, open, onClose, onDone }) {
  const owed = row?.state === 'owed'
  const canMerge = !owed || !!row?.renewed
  const [kind, setKind] = useState('merge')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (open) {
      setKind(canMerge ? 'merge' : 'skip')
      setReason('')
    }
  }, [open, canMerge])
  const tooShort = reason.trim().length < REASON_MIN
  const submit = async () => {
    setSaving(true)
    try {
      await api.post('/maintenance-round-waivers/', {
        schedule_id: row.schedule_id,
        dot: row.dot,
        kind,
        reason: reason.trim(),
      })
      message.success('Đã gửi đề xuất — chờ người duyệt')
      onDone?.()
      onClose()
    } catch (e) {
      message.error(getApiErrorMessage(e, 'Không gửi được đề xuất'))
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal
      open={open}
      title={row ? `Đề xuất bỏ / gộp Đợt ${row.dot} · ${row.building_name}` : ''}
      okText="Gửi đề xuất"
      cancelText="Hủy"
      onOk={submit}
      onCancel={onClose}
      okButtonProps={{ disabled: tooShort, loading: saving }}
      destroyOnClose
    >
      {row && (
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <div className="mnt-round-rule" style={{ margin: 0 }}>
            {owed ? (
              <>
                {row.system_type_name} · HĐ {formatDate(row.start_date_hd)} – {formatDate(row.end_date_hd)} đã hết hạn, đợt
                này đến hạn {formatDate(row.due_date)} chưa làm. Sau khi được duyệt, đợt không còn tính nợ.
                {canMerge
                  ? ' «Gộp» = làm chung với đợt 1 của HĐ gia hạn.'
                  : ' HĐ chưa gia hạn nên không có đợt sau để gộp — chỉ bỏ được (vd. khách đồng ý, trừ khi quyết toán).'}
              </>
            ) : (
              <>
                {row.system_type_name} · đến hạn {formatDate(row.due_date)}. Sau khi được duyệt, đợt này không còn tính
                quá hạn — đợt kế tiếp thành đợt cần theo dõi. Kế hoạch và việc đã có không bị sửa.
              </>
            )}
          </div>
          <Radio.Group value={kind} onChange={(e) => setKind(e.target.value)}>
            {canMerge && <Radio value="merge">{owed ? 'Gộp vào đợt 1 HĐ mới' : 'Gộp vào đợt sau'}</Radio>}
            <Radio value="skip">Bỏ đợt này</Radio>
          </Radio.Group>
          <Input.TextArea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Lý do (bắt buộc) — vd. khách đề nghị làm gộp đợt 2 và 3 vào tháng 12"
            maxLength={1000}
            showCount
          />
        </Space>
      )}
    </Modal>
  )
}

/** Danh sách đề xuất đang chờ duyệt (đặt trên bảng Quá hạn). Không có đề xuất nào thì không hiện. */
export function PendingWaivers({ waivers, onChanged }) {
  const [busy, setBusy] = useState(null)
  const list = waivers?.results || []
  if (!list.length) return null

  const review = (w, approve) => {
    let note = ''
    Modal.confirm({
      title: approve ? `Duyệt ${w.kind_label.toLowerCase()} Đợt ${w.dot}?` : `Từ chối đề xuất Đợt ${w.dot}?`,
      content: approve ? (
        <div>
          {w.building_name} · {w.system_type_name}. Đợt này sẽ không còn tính quá hạn.
          <Input.TextArea rows={2} style={{ marginTop: 8 }} placeholder="Ghi chú (không bắt buộc)" onChange={(e) => { note = e.target.value }} />
        </div>
      ) : (
        <Input.TextArea rows={2} placeholder="Lý do từ chối (bắt buộc)" onChange={(e) => { note = e.target.value }} />
      ),
      okText: approve ? 'Duyệt' : 'Từ chối',
      okButtonProps: approve ? {} : { danger: true },
      cancelText: 'Đóng',
      onOk: async () => {
        if (!approve && !note.trim()) {
          message.warning('Ghi lý do từ chối')
          throw new Error('note')
        }
        setBusy(w.id)
        try {
          await api.post(`/maintenance-round-waivers/${w.id}/review/`, { approve, note })
          message.success(approve ? 'Đã duyệt' : 'Đã từ chối')
          onChanged?.(approve)
        } catch (e) {
          message.error(getApiErrorMessage(e, 'Không lưu được'))
        } finally {
          setBusy(null)
        }
      },
    })
  }

  const cancel = async (w) => {
    setBusy(w.id)
    try {
      await api.delete(`/maintenance-round-waivers/${w.id}/`)
      message.success('Đã hủy đề xuất')
      onChanged?.(false)
    } catch (e) {
      message.error(getApiErrorMessage(e, 'Không hủy được'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="mnt-waivers">
      <div className="mnt-waivers-head">
        Đề xuất bỏ / gộp đợt chờ duyệt <Tag color="warning">{list.length}</Tag>
      </div>
      {list.map((w) => (
        <div key={w.id} className="mnt-waiver-row">
          <div className="mnt-waiver-main">
            <strong>
              {w.building_name} · {w.system_type_name} · Đợt {w.dot}
            </strong>
            <span>
              <Tag>{w.kind_label}</Tag>
              {w.reason}
            </span>
            <span className="mnt-muted">
              {w.requested_by_name || '—'} · {formatDate(w.requested_at)}
            </span>
          </div>
          <Space size={6} wrap>
            {w.can_review && (
              <>
                <Button size="small" type="primary" icon={<CheckOutlined />} loading={busy === w.id} onClick={() => review(w, true)}>
                  Duyệt
                </Button>
                <Button size="small" danger icon={<CloseOutlined />} disabled={busy === w.id} onClick={() => review(w, false)}>
                  Từ chối
                </Button>
              </>
            )}
            {!w.can_review && waivers.can_approve && <span className="mnt-muted">Người đề xuất không tự duyệt</span>}
            {w.can_cancel && (
              <Button size="small" icon={<StopOutlined />} disabled={busy === w.id} onClick={() => cancel(w)}>
                Hủy đề xuất
              </Button>
            )}
          </Space>
        </div>
      ))}
    </div>
  )
}
