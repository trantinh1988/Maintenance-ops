import {
  AppstoreOutlined, ClockCircleOutlined, HomeOutlined, ToolOutlined, WarningOutlined,
} from '@ant-design/icons'
import StatusTag from '../../../../components/ui/StatusTag'
import { STATUS_LABELS } from '../../constants'
import PersonChip from './PersonChip'
import { jobHeadline } from '../boardModel'

const SOURCE_ICON = {
  maintenance: <ToolOutlined />,
  incident: <WarningOutlined />,
  repair: <ToolOutlined />,
  construction: <HomeOutlined />,
  project: <AppstoreOutlined />,
}

/** Một việc trong một ngày: loại, công trình, giờ, trạng thái, người làm. Bấm = xem chi tiết. */
export default function JobRow({ job, showOt, onOpen }) {
  const head = jobHeadline(job)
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
        {job.time_label || job.shift_label ? (
          <span className="wsb-job__time"><ClockCircleOutlined /> {job.time_label || job.shift_label}</span>
        ) : null}
        {job.ot_only ? (
          <span className="wsb-ot wsb-ot--planned" title="Ngày này không ai có ca giờ hành chính — chỉ làm Tăng ca (ô Tăng ca trên lưới)">
            Chỉ OT
          </span>
        ) : null}
      </div>
      <div className="wsb-job__main">
        <div className="wsb-job__title">{head.title}</div>
        {head.lines.map((line) => <div key={line} className="wsb-job__sub">{line}</div>)}
        {leadsOutside.length ? <div className="wsb-job__sub">Phụ trách: {leadsOutside.join(', ')}</div> : null}
      </div>
      <div className="wsb-job__people">
        {job.people.map((p) => <PersonChip key={p.user_id} person={p} showOt={showOt} />)}
        {job.other_team_count > 0 ? (
          <span
            className="wsb-job__other-team"
            title="Việc này còn người của đội kia — xem ở tab còn lại; trang Hôm nay đếm việc chung một lần."
          >
            +{job.other_team_count} {job.people[0]?.team === 'external' ? 'kỹ thuật' : 'đội ngoài'}
          </span>
        ) : null}
      </div>
      <div className="wsb-job__side">
        <StatusTag status={job.status}>{STATUS_LABELS[job.status] || job.status_label}</StatusTag>
      </div>
    </div>
  )
}
