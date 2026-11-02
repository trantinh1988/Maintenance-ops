import { Progress } from 'antd'
import { LoadingOutlined } from '@ant-design/icons'
import { elapsedLabel, jobSummary } from '../pdfConvertModel'

export function UploadProgress({ upload }) {
  if (!upload) return null
  return (
    <div className="pdfc-status">
      <div className="pdfc-status-title"><LoadingOutlined /> Đang tải lên và đọc file…</div>
      <div className="pdfc-status-sub">{upload.name}</div>
      <Progress percent={upload.percent} status="active" />
    </div>
  )
}

export default function JobProgress({ job, elapsed, estimate, percent, languages }) {
  if (!job) return null
  return (
    <div className="pdfc-status">
      <div className="pdfc-status-title">
        <LoadingOutlined /> {job.state === 'queued' ? 'Đang xếp hàng…' : `${job.step || 'Đang xử lý'}…`}
      </div>
      <div className="pdfc-status-sub">
        {jobSummary(job, languages)}
        {' · '}Đã chờ {elapsedLabel(elapsed)}
        {estimate ? ` · dự kiến khoảng ${elapsedLabel(estimate)}` : ''}
      </div>
      <Progress percent={percent} status="active" />
      <div className="pdfc-status-sub">
        Có thể chuyển sang trang khác — quay lại tab này vẫn thấy tiến trình, file xong nằm ở mục File gần đây.
      </div>
    </div>
  )
}
