import { Alert, Button, Empty, Modal, Space } from 'antd'
import { Link, useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import StatusTag from '../../../../components/ui/StatusTag'
import { jobOtLinks, OT_APPROVAL_TAG, OT_TICKET_TONE, otMemberTag, otMinutesText } from '../boardModel'

const hhmm = (iso) => (iso ? dayjs(iso).format('HH:mm') : '—')

/**
 * Việc do phiếu OT quản lý (Cài đặt OT → Bật & phạm vi, từ ngày bắt đầu): Lịch công tác chỉ XEM phiếu OT của việc
 * trong ngày — không nhập giờ kiểu cũ (Bảng OT bỏ qua giờ đó). Muốn có OT: lập ô 🌙 Tăng ca trên lưới phân công
 * của phiếu (OT có kế hoạch) hoặc Yêu cầu / Xin tăng ca trong chi tiết việc ở Bảng công việc.
 */
export default function OtTicketsModal({ target, managedFrom, onClose }) {
  const navigate = useNavigate()
  const open = Boolean(target)
  const job = target?.job
  const dateStr = target?.day?.date
  const tickets = job?.ot_sessions || []
  const links = job ? jobOtLinks(job, dateStr, dayjs().format('YYYY-MM-DD')) : {}
  const go = (path) => {
    onClose?.()
    navigate(path)
  }

  return (
    <Modal
      title={dateStr ? `Phiếu OT — ${dayjs(dateStr).format('DD/MM/YYYY')}` : 'Phiếu OT'}
      open={open}
      onCancel={onClose}
      destroyOnClose
      width={560}
      footer={(
        <div className="wsb-ot-footer">
          <Space wrap>
            {links.canPlan && links.grid ? (
              <Button type="primary" onClick={() => go(links.grid)}>Lập ô Tăng ca trên lưới</Button>
            ) : null}
            {links.canPlan && links.task ? (
              <Button onClick={() => go(links.task)}>Yêu cầu tăng ca</Button>
            ) : null}
          </Space>
          <Button onClick={onClose}>Đóng</Button>
        </div>
      )}
    >
      {job ? (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message={`${job.source_label}: ${job.title || job.site_name || ''}`}
          description={(
            <>
              Từ {managedFrom ? dayjs(managedFrom).format('DD/MM/YYYY') : 'ngày bật phiếu OT'}, giờ OT chỉ lấy từ
              {' '}<b>phiếu OT</b> (bấm Bắt đầu / Xong việc kèm ảnh, người duyệt duyệt) — không ghi giờ trên Lịch công tác.
              {links.canPlan
                ? ' Cần làm ngoài giờ: lập ô 🌙 Tăng ca trên lưới phân công của phiếu, hoặc Yêu cầu tăng ca trong chi tiết việc.'
                : ' Ngày đã qua: thiếu giờ thì người duyệt dùng «Ghi giờ» của phiếu ở trang '}
              {links.canPlan ? null : <Link to="/hr/ot-review" onClick={onClose}>Duyệt OT</Link>}
            </>
          )}
        />
      ) : null}

      {tickets.length ? (
        <div className="wsb-ot-tickets">
          {tickets.map((t) => (
            <div key={t.session_id} className="wsb-ot-ticket">
              <div className="wsb-ot-ticket__head">
                <StatusTag tone={OT_TICKET_TONE[t.status] || 'neutral'}>{t.status_label}</StatusTag>
                {OT_APPROVAL_TAG[t.approval] ? (
                  <StatusTag tone={OT_APPROVAL_TAG[t.approval].tone}>{OT_APPROVAL_TAG[t.approval].text}</StatusTag>
                ) : null}
                <span>Phụ trách: <b>{t.lead_name || '—'}</b></span>
                <span className="cov-muted">{hhmm(t.started_at)} → {hhmm(t.ended_at)}</span>
              </div>
              <table className="wsb-ot-ticket__people">
                <tbody>
                  {(t.members || []).map((m) => (
                    <tr key={m.user_id}>
                      <td>{m.name}</td>
                      <td className="cov-muted">{hhmm(m.started_at)} → {hhmm(m.ended_at)}</td>
                      <td>{otMinutesText(m.ot_minutes)}</td>
                      <td>
                        {(() => {
                          const tag = otMemberTag(t, m)
                          return tag ? <StatusTag tone={tag.tone}>{tag.text}</StatusTag> : null
                        })()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      ) : (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có phiếu OT cho việc này trong ngày" />
      )}
    </Modal>
  )
}
