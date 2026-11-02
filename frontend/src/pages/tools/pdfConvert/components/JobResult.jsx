import { Link } from 'react-router-dom'
import { Alert, Button } from 'antd'
import {
  CheckCircleFilled,
  CloudUploadOutlined,
  DownloadOutlined,
  SettingOutlined,
  SwapOutlined,
} from '@ant-design/icons'
import { TONE } from '../../../../theme'
import { TARGETS, expiresLabel, jobSummary } from '../pdfConvertModel'

export function JobDone({ state }) {
  const { current: job, downloadingId, download, editAgain, convertOther, newFile, languages, now } = state
  if (!job) return null
  const other = job.source_kind === 'pdf' && job.target ? TARGETS[job.target === 'docx' ? 'xlsx' : 'docx'] : null
  return (
    <div className="pdfc-done">
      <CheckCircleFilled className="pdfc-done-icon" style={{ color: TONE.success.color }} />
      <div className="pdfc-done-title">{job.translate ? 'Đã dịch xong' : 'Đã chuyển xong'}</div>
      <div className="pdfc-file-sub">
        {job.output_name}
        {job.seconds != null ? ` · ${job.seconds} giây` : ''}
        {expiresLabel(job, now) ? ` · ${expiresLabel(job, now)}` : ''}
      </div>
      <div className="pdfc-file-sub">{jobSummary(job, languages)}</div>
      {job.warning && <Alert type="warning" showIcon message={job.warning} />}
      <Button
        type="primary"
        size="large"
        icon={<DownloadOutlined />}
        loading={downloadingId === job.job_id}
        onClick={() => download(job)}
      >
        Tải file {TARGETS[job.target]?.label || ''}
      </Button>
      <div className="pdfc-done-actions">
        {other && <Button icon={<SwapOutlined />} onClick={convertOther}>Chuyển sang {other.label}</Button>}
        <Button icon={<SettingOutlined />} onClick={editAgain}>Làm lại với tùy chọn khác</Button>
        <Button icon={<CloudUploadOutlined />} onClick={newFile}>File khác</Button>
      </div>
    </div>
  )
}

export function JobError({ state }) {
  const { current: job, options, editAgain, newFile } = state
  const error = job?.error || ''
  return (
    <div className="pdfc-status">
      <Alert type="error" showIcon message={job?.translate ? 'Không dịch được' : 'Không chuyển được'} description={error} />
      {/API key|model/i.test(error) && options?.can_configure && (
        <Link to="/system/settings">Mở Hệ thống → Cài đặt để kiểm tra Gemini API Key / model</Link>
      )}
      <div className="pdfc-done-actions">
        <Button type="primary" icon={<SettingOutlined />} onClick={editAgain}>Thử lại với file này</Button>
        <Button icon={<CloudUploadOutlined />} onClick={newFile}>File khác</Button>
      </div>
    </div>
  )
}
