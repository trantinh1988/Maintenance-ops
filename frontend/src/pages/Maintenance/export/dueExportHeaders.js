import { DUE_COLUMNS } from './maintenanceReportData'

/** Headers dùng chung cho In / Excel / PDF tab Tới hạn (tương thích context cũ). */
export const DUE_EXPORT_HEADERS = DUE_COLUMNS.map((col) => col.label)
