import { Segmented } from 'antd'
import { GANTT_VIEW_MODES } from './ganttViewMode'

const OPTIONS = Object.values(GANTT_VIEW_MODES).map((m) => ({
  label: m.label,
  value: m.key,
}))

const GanttViewModeControl = ({ value, onChange }) => (
  <Segmented
    size="small"
    className="gantt-view-mode-control"
    options={OPTIONS}
    value={value}
    onChange={onChange}
  />
)

export default GanttViewModeControl
