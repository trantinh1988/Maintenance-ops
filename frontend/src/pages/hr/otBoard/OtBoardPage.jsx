import { useState } from 'react'
import { DatePicker } from 'antd'
import dayjs from 'dayjs'
import { useSearchParams } from 'react-router-dom'
import { useModulePermission } from '../../../hooks/useModulePermission'
import OvertimeTab from '../tabs/attendance/OvertimeTab'

/**
 * Nhân sự → Bảng OT (tách khỏi tab Ngoài giờ của Chấm công 2026-11-07).
 * Giờ OT đã duyệt theo nhân viên, quy đổi công bù, xuất cho kế toán. Quyền module ot_board
 * (Xem = xem / xuất / đồng bộ, Sửa = chỉnh tay dòng OT); vai trò lưu trước đó lấy theo Chấm công.
 * URL ?year=&month= (đường dẫn cũ /hr/attendance?tab=overtime chuyển về đây).
 */
export default function OtBoardPage() {
  const [params, setParams] = useSearchParams()
  const initial = params.get('year') && params.get('month')
    ? dayjs(`${params.get('year')}-${String(params.get('month')).padStart(2, '0')}-01`)
    : dayjs()
  const [month, setMonth] = useState(initial.isValid() ? initial.startOf('month') : dayjs().startOf('month'))
  const board = useModulePermission('ot_board')
  const attendance = useModulePermission('hr_attendance')
  const canEdit = Boolean(board.canEdit || attendance.canEdit || attendance.canCreate)

  const pick = (value) => {
    const next = (value || dayjs()).startOf('month')
    setMonth(next)
    setParams({ year: String(next.year()), month: String(next.month() + 1) }, { replace: true })
  }

  return (
    <OvertimeTab
      year={month.year()}
      month={month.month() + 1}
      canEdit={canEdit}
      periodControl={(
        <DatePicker picker="month" format="MM/YYYY" allowClear={false} value={month} onChange={pick} style={{ width: 120 }} />
      )}
    />
  )
}
