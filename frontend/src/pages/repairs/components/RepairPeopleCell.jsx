import PeopleCell from '../../../components/people/PeopleCell'

/**
 * Ô «Phụ trách · nhân viên» của Sửa chữa: người chính = người phụ trách, chưa có thì người được giao đầu tiên
 * (cùng luật hàng đợi `toRepairStepItem`); dòng dưới = người cùng làm.
 */
export function RepairPeopleCell({ record, size = 28 }) {
  const names = Array.isArray(record?.assigned_to_names) ? record.assigned_to_names.filter(Boolean) : []
  const ids = Array.isArray(record?.assigned_to_ids) ? record.assigned_to_ids : []
  const leaderName = record?.leader_name || names[0] || null
  const leaderId = record?.leader_name ? record.leader : (names.length && ids.length === names.length ? ids[0] : null)
  return (
    <PeopleCell
      size={size}
      leaderId={leaderId}
      leaderName={leaderName}
      staff={names}
      staffPrefix="Cùng làm: "
      unassignedLabel="Chưa giao người"
    />
  )
}

export default RepairPeopleCell
