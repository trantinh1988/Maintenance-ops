import { Button, Tooltip } from 'antd'
import {
  AppstoreOutlined, ClockCircleOutlined, FieldTimeOutlined, HomeOutlined, ToolOutlined, WarningOutlined,
} from '@ant-design/icons'
import StatusTag from '../../../../components/ui/StatusTag'
import { STATUS_LABELS } from '../../constants'
import PersonChip from './PersonChip'

const SOURCE_ICON = {
  maintenance: <ToolOutlined />,
  incident: <WarningOutlined />,
  repair: <ToolOutlined />,
  construction: <HomeOutlined />,
  project: <AppstoreOutlined />,
}

/** Một việc trong một ngày: loại, công trình, giờ, trạng thái, người làm. Bấm = xem chi tiết. */
export default function JobRow({ job, showOt, onOpen, onOt }) {
  const subtitle = [job.site_name, job.system_type_name].filter(Boolean).join(' · ')
  const leadsOutside = (job.leads || []).filter((name) => !job.people.some((p) => p.lead && p.full_name === name))
  return (
    <div
      className="wsb-job"
      role="button"
      tabIndex={0}
      onClick={() => onOpen(job)}
      onKeyDown={(e) => { if (e.key === 'Enter') onOpen(job) }}
    >
      <div className="wsb-job__kind">
        <span className="wsb-kind-tag">{SOURCE_ICON[job.source]}{job.source_label}</span>
        {job.time_label ? (
          <span className="wsb-job__time"><ClockCircleOutlined /> {job.time_label}</span>
        ) : null}
      </div>
      <div className="wsb-job__main">
        <div className="wsb-job__title">{job.title || subtitle || '—'}</div>
        {subtitle && job.title ? <div className="wsb-job__sub">{subtitle}</div> : null}
        {job.source === 'project' && job.task_titles?.length ? (
          <div className="wsb-job__sub">Công việc: {job.task_titles.join('; ')}</div>
        ) : null}
        {leadsOutside.length ? <div className="wsb-job__sub">Phụ trách: {leadsOutside.join(', ')}</div> : null}
      </div>
      <div className="wsb-job__people">
        {job.people.map((p) => <PersonChip key={p.user_id} person={p} showOt={showOt} />)}
      </div>
      <div className="wsb-job__side">
        <StatusTag status={job.status}>{STATUS_LABELS[job.status] || job.status_label}</StatusTag>
        {onOt ? (
          <Tooltip title={job.ot_managed ? 'Xem phiếu OT của việc này trong ngày' : 'Ghi giờ OT cho việc này trong ngày'}>
            <Button
              size="small"
              type="text"
              icon={<FieldTimeOutlined />}
              aria-label={job.ot_managed ? 'Phiếu OT' : 'Ghi giờ OT'}
              onClick={(e) => {
                e.stopPropagation()
                onOt(job)
              }}
            />
          </Tooltip>
        ) : null}
      </div>
    </div>
  )
}
