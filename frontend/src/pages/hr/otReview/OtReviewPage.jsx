import { useState } from 'react'
import { DatePicker } from 'antd'
import dayjs from 'dayjs'
import { useSearchParams } from 'react-router-dom'
import OvertimeReviewPanel from '../tabs/attendance/OvertimeReviewPanel'

/**
 * Nhân sự → Duyệt OT (đặc tả OT 13.3 #6): phiếu xin OT chờ duyệt, giờ OT cần quản lý xem lại, duyệt hàng loạt,
 * hủy phiếu. Quyền module ot_review (Xem · Duyệt); vai trò lưu trước đó lấy theo quyền Chấm công.
 * URL ?year=&month=&filter=flagged|awaiting|pending|all
 */
export default function OtReviewPage() {
  const [params, setParams] = useSearchParams()
  const initial = params.get('year') && params.get('month')
    ? dayjs(`${params.get('year')}-${String(params.get('month')).padStart(2, '0')}-01`)
    : dayjs()
  const [month, setMonth] = useState(initial.isValid() ? initial : dayjs())
  const pick = (value) => {
    const next = value || dayjs()
    setMonth(next)
    setParams({ year: String(next.year()), month: String(next.month() + 1) }, { replace: true })
  }
  return (
    <div className="ot-review-page">
      <OvertimeReviewPanel
        year={month.year()}
        month={month.month() + 1}
        selectable
        initialMode={params.get('filter') || 'flagged'}
        periodControl={<DatePicker picker="month" format="MM/YYYY" allowClear={false} value={month} onChange={pick} />}
      />
    </div>
  )
}
