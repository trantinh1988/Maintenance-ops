import { Button, Switch, Tooltip } from 'antd'
import { CalendarOutlined } from '@ant-design/icons'

const GanttToolbarActions = ({
  showStaffing,
  onShowStaffingChange,
  onScrollToToday,
  todayInRange,
}) => (
  <div className="gantt-toolbar-actions">
    <Tooltip title="Hiện số nhân sự trên thanh Gantt (chế độ phân công theo ngày)">
      <label className="gantt-staffing-toggle">
        <Switch
          size="small"
          checked={showStaffing}
          onChange={onShowStaffingChange}
          aria-label="Hiện nhân sự trên Gantt"
        />
        <span className="gantt-staffing-toggle-label">NS</span>
      </label>
    </Tooltip>
    <Tooltip
      title={
        todayInRange
          ? 'Cuộn dòng thời gian tới vạch Hôm nay'
          : 'Hôm nay nằm ngoài phạm vi dòng thời gian hiện tại'
      }
    >
      <Button
        size="small"
        type="default"
        className="gantt-scroll-today-btn"
        icon={<CalendarOutlined />}
        disabled={!todayInRange}
        onClick={onScrollToToday}
      >
        Hôm nay
      </Button>
    </Tooltip>
  </div>
)

export default GanttToolbarActions
