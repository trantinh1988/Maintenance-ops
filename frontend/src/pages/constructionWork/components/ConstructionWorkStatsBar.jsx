import { CONSTRUCTION_STATUS_STATS } from '../../../utils/constructionWorkDisplayUtils'
import DispatchStatusBar from '../../../components/workDispatch/DispatchStatusBar'

const ConstructionWorkStatsBar = ({
  statusCounts = {},
  activeStatus = null,
  onStatusClick,
}) => {
  const items = CONSTRUCTION_STATUS_STATS.map(({ key, label, color, bg }) => ({
    key,
    label,
    color,
    bg,
    borderColor: `${color}33`,
    value: statusCounts[key] || 0,
  }))

  return (
    <DispatchStatusBar
      items={items}
      activeKey={activeStatus}
      onItemClick={onStatusClick}
    />
  )
}

export default ConstructionWorkStatsBar
