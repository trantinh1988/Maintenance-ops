import { exportStyledDetailExcel } from '../../utils/listReportKit'
import { formatPersonDaysNumber } from './staffingUtils'

/**
 * Xuất Excel chi tiết phân công (BT / SC / HMN).
 * Sheet "Chi tiết" + optional sheet "Ngày công".
 */
export async function exportAssignmentDetailExcel({
  title,
  filenamePrefix,
  sections = [],
  footnote = null,
  dailyRows = null,
} = {}) {
  const normalizedDaily =
    dailyRows == null
      ? null
      : (dailyRows || []).map((r) => ({
          ...r,
          weight:
            r.weight != null && r.weight !== ''
              ? formatPersonDaysNumber(r.weight)
              : r.weight,
          personDays:
            r.personDays != null && r.personDays !== ''
              ? formatPersonDaysNumber(r.personDays)
              : r.personDays,
        }))

  return exportStyledDetailExcel({
    title,
    filenamePrefix,
    sections,
    footnote,
    dailyRows: normalizedDaily,
  })
}
