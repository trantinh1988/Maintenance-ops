import { Button } from 'antd'
import { FileExcelOutlined, FilePdfOutlined, FileWordOutlined } from '@ant-design/icons'
import { StatusTag } from '../../../../components/ui'
import { TONE } from '../../../../theme'
import { formatFileSize } from '../../../resources/constants'
import { JOB_STATES, SOURCE_KINDS, sourceSummary } from '../pdfConvertModel'

const ICONS = {
  pdf: FilePdfOutlined,
  docx: FileWordOutlined,
  xlsx: FileExcelOutlined,
}

export function KindIcon({ kind, className }) {
  const Icon = ICONS[kind] || FilePdfOutlined
  const tone = SOURCE_KINDS[kind]?.tone || 'neutral'
  return <Icon className={className} style={{ color: TONE[tone].color }} />
}

/** Thẻ file đang xử lý: tên, dung lượng, máy chủ đọc được gì (số trang, PDF scan, số ký tự). */
export default function FileCard({ job, onChange, showState = false }) {
  if (!job) return null
  const state = JOB_STATES[job.state]
  return (
    <div className="pdfc-file-row">
      <KindIcon kind={job.source_kind} className="pdfc-file-icon" />
      <div className="pdfc-file-meta">
        <div className="pdfc-file-name" title={job.source_name}>{job.source_name}</div>
        <div className="pdfc-file-sub">
          {[job.source_size ? formatFileSize(job.source_size) : '', sourceSummary(job)].filter(Boolean).join(' · ')}
        </div>
      </div>
      {showState && state && <StatusTag tone={state.tone}>{state.label}</StatusTag>}
      {onChange && <Button type="link" onClick={onChange}>Đổi file</Button>}
    </div>
  )
}
