import { Segmented } from 'antd'
import { GANTT_ZOOM_LEVELS } from './ganttZoom'

const OPTIONS = Object.values(GANTT_ZOOM_LEVELS).map((z) => ({
  label: z.label,
  value: z.key,
}))

const GanttZoomControl = ({ value, onChange }) => (
  <Segmented
    size="small"
    className="gantt-zoom-control"
    options={OPTIONS}
    value={value}
    onChange={onChange}
  />
)

export default GanttZoomControl
