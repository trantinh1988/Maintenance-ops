import { StatusTag } from '../../../components/ui'
import { repairChargeFlag } from '../utils'

/** Nhãn «Thu phí» trên dòng / thẻ phiếu — cùng nhãn với Hàng đợi (`repairChargeFlag`). */
export default function RepairChargeTag({ record, ...rest }) {
  const flag = repairChargeFlag(record)
  if (!flag) return null
  return <StatusTag tone={flag.tone} {...rest}>{flag.text}</StatusTag>
}
