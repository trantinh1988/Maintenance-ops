// Xuất Excel danh sách khách mời (gửi nhà hàng, xếp bàn): phản hồi, người đi cùng, món ăn, check-in, link riêng.
import { exportStyledListExcel } from '../../utils/listReportKit'
import { GROUP_LABEL, RSVP_META, fmtDateTime, guestName } from './eventModel'

const FOOD = { normal: 'Bình thường', veg: 'Ăn chay' }
const SENT = { telegram: 'Telegram', zalo: 'Zalo', manual: 'Gửi tay' }

export async function exportGuestsExcel(event, guests) {
  const rows = guests.map((g, i) => {
    const a = g.rsvp_answers || {}
    return {
      stt: i + 1,
      name: guestName(g),
      role: [g.title, g.company].filter(Boolean).join(' · '),
      group: GROUP_LABEL[g.group] || g.group,
      table: g.table_no,
      phone: g.phone,
      sent: g.sent_at ? `${SENT[g.sent_channel] || ''} ${fmtDateTime(g.sent_at)}`.trim() : '',
      viewed: g.first_viewed_at ? fmtDateTime(g.first_viewed_at) : '',
      rsvp: (RSVP_META[g.rsvp] || RSVP_META.pending).label,
      people: g.rsvp === 'yes' ? 1 + Number(a.plus || 0) : '',
      food: a.food ? FOOD[a.food] || a.food : '',
      size: a.size || '',
      pickup: a.pickup || '',
      note: g.rsvp_note,
      checkin: g.checkin_at ? fmtDateTime(g.checkin_at) : '',
      url: g.url,
    }
  })
  const yes = guests.filter((g) => g.rsvp === 'yes')
  const people = yes.reduce((n, g) => n + 1 + Number(g.rsvp_answers?.plus || 0), 0)
  return exportStyledListExcel({
    title: `Danh sách khách mời — ${event.title}`,
    filenamePrefix: 'KhachMoi',
    metaItems: [
      { label: 'Thời gian', value: fmtDateTime(event.start_at) || '—' },
      { label: 'Địa điểm', value: [event.venue, event.address].filter(Boolean).join(', ') || '—' },
      { label: 'Tham dự', value: `${yes.length} khách · ${people} người` },
    ],
    columns: [
      { key: 'stt', label: 'STT', align: 'center' },
      { key: 'name', label: 'Khách mời' },
      { key: 'role', label: 'Chức vụ · Công ty' },
      { key: 'group', label: 'Nhóm' },
      { key: 'table', label: 'Bàn', align: 'center' },
      { key: 'phone', label: 'Điện thoại' },
      { key: 'sent', label: 'Đã gửi thiệp' },
      { key: 'viewed', label: 'Đã xem thiệp' },
      { key: 'rsvp', label: 'Phản hồi' },
      { key: 'people', label: 'Số người', align: 'center' },
      { key: 'food', label: 'Món ăn' },
      { key: 'size', label: 'Size áo' },
      { key: 'pickup', label: 'Điểm đón' },
      { key: 'note', label: 'Lời nhắn' },
      { key: 'checkin', label: 'Check-in' },
      { key: 'url', label: 'Link thiệp riêng' },
    ],
    rows,
    sumLabel: `Tổng ${rows.length} khách · ${yes.length} tham dự · ${people} người`,
  })
}
