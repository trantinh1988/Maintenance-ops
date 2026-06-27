import { Segmented } from 'antd'
import { SCHEDULE_MODE_OPTIONS } from '../constants'

const ScheduleModeToggle = ({ value, onChange, disabled }) => (
  <Segmented
    size="small"
    disabled={disabled}
    value={value || 'manual'}
    options={SCHEDULE_MODE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
    onChange={onChange}
  />
)

export default ScheduleModeToggle
