import { Segmented, Tooltip } from 'antd'
import { ThunderboltOutlined, ToolOutlined } from '@ant-design/icons'
import { SCHEDULE_MODE_OPTIONS } from '../constants'

const ScheduleModeToggle = ({ value, onChange, disabled, iconOnly }) => (
  <Segmented
    size="small"
    disabled={disabled}
    value={value || 'manual'}
    options={
      iconOnly
        ? [
            { value: 'manual', label: <Tooltip title="Lịch thủ công"><ToolOutlined /></Tooltip> },
            { value: 'auto', label: <Tooltip title="Lịch tự động"><ThunderboltOutlined /></Tooltip> },
          ]
        : SCHEDULE_MODE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))
    }
    onChange={onChange}
  />
)

export default ScheduleModeToggle
