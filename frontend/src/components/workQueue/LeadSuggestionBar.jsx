import SuggestionBar from './SuggestionBar'
import useLeadSuggestion from './useLeadSuggestion'

const shortName = (name) => String(name || '').trim().split(/\s+/).slice(-2).join(' ')

/** Lý do ngắn cho người xếp sau: ưu tiên lý do quen việc (sau lý do «hôm nay …» đầu tiên), không thì lịch hôm nay */
const shortReason = (candidate) => {
  const [today, ...rest] = candidate.reasons || []
  const familiar = rest.find((r) => r.startsWith('đã '))
  return familiar ? `${today}, ${familiar}` : today
}

/**
 * Thanh «Gợi ý giao việc» trên Sự cố / Sửa chữa: phiếu chưa có người phụ trách cần giao trước nhất +
 * người nên giao (hôm nay còn trống, quen công trình…). «Giao cho …» mở form phân công có sẵn với người
 * phụ trách điền sẵn — không tự giao.
 *   onAssign(ticketId, leaderId | null), onOpen(ticketId)
 */
export default function LeadSuggestionBar({ kind, enabled, refreshKey, onAssign, onOpen }) {
  const { suggestion, dismiss } = useLeadSuggestion(kind, { enabled, refreshKey })
  if (!suggestion) return null
  const { ticket, candidates, unassigned } = suggestion
  const [top, ...others] = candidates
  const noun = kind === 'incident' ? 'sự cố' : 'phiếu'
  const where = [ticket.site, ticket.system].filter(Boolean).join(' · ')
  const more = unassigned > 1 ? ` (còn ${unassigned - 1} ${noun} chưa giao)` : ''
  const why = top.reasons.slice(0, 3).join(', ')
  return (
    <SuggestionBar
      visible
      title="Gợi ý giao việc:"
      text={(
        <>
          <a onClick={() => onOpen?.(ticket.id)} role="button" tabIndex={0}>{ticket.code}</a>
          {where ? ` · ${where}` : ''} chưa có người phụ trách{more}. Nên giao <strong>{top.full_name}</strong> — {why}.
          {others.length ? (
            <span className="wqp-suggest-alt">
              {' Hoặc giao: '}
              {others.map((c, i) => (
                <span key={c.user_id}>
                  {i ? ' · ' : ''}
                  <a role="button" tabIndex={0} title={`Giao cho ${c.full_name}`} onClick={() => onAssign?.(ticket.id, c.user_id)}>
                    {shortName(c.full_name)}
                  </a>
                  {` (${shortReason(c)})`}
                </span>
              ))}
            </span>
          ) : null}
        </>
      )}
      actions={[
        { key: 'assign', type: 'primary', label: `Giao cho ${shortName(top.full_name)}`, onClick: () => onAssign?.(ticket.id, top.user_id) },
        { key: 'other', label: 'Chọn người khác', onClick: () => onAssign?.(ticket.id, null) },
        { key: 'later', label: 'Để sau', onClick: () => dismiss(ticket.id) },
      ]}
    />
  )
}
