import { Button, Empty, Popconfirm, Tooltip } from 'antd'
import { DeleteOutlined, DownloadOutlined, EyeOutlined, LoadingOutlined } from '@ant-design/icons'
import { StatusTag } from '../../../../components/ui'
import { JOB_STATES, expiresLabel, isActive, jobSummary, timeLabel } from '../pdfConvertModel'
import { KindIcon } from './FileCard'

/**
 * Các việc trong 1 giờ của người dùng (lưu trên máy chủ): quay lại tab sau khi chuyển trang khác
 * vẫn tải được file, xem lại lỗi, hoặc mở việc đang chạy.
 */
export default function RecentJobs({ state }) {
  const { jobs, jobsLoaded, current, downloadingId, download, remove, open, languages, now, options } = state
  const ttl = options?.job_ttl_minutes || 60

  return (
    <div className="pdfc-recent">
      <div className="pdfc-recent-head">
        <b>File gần đây</b>
        <small>Giữ {ttl} phút, chỉ bạn thấy</small>
      </div>
      {jobsLoaded && !jobs.length && (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có file nào" />
      )}
      <ul className="pdfc-recent-list">
        {jobs.map((job) => {
          const meta = JOB_STATES[job.state] || { label: job.state, tone: 'neutral' }
          const selected = current?.job_id === job.job_id
          const done = job.state === 'done'
          return (
            <li key={job.job_id} className={`pdfc-recent-item${selected ? ' is-selected' : ''}`}>
              <button type="button" className="pdfc-recent-main" onClick={() => open(job)}>
                <KindIcon kind={done ? job.target : job.source_kind} className="pdfc-recent-icon" />
                <span className="pdfc-recent-text">
                  <span className="pdfc-recent-name" title={done ? job.output_name : job.source_name}>
                    {done ? job.output_name : job.source_name}
                  </span>
                  <small>
                    {[timeLabel(job.started || job.created), jobSummary(job, languages), done ? expiresLabel(job, now) : '']
                      .filter(Boolean).join(' · ')}
                  </small>
                </span>
              </button>
              <span className="pdfc-recent-actions">
                <StatusTag tone={meta.tone}>
                  {isActive(job) ? <><LoadingOutlined /> {job.progress ? `${job.progress}%` : meta.label}</> : meta.label}
                </StatusTag>
                {done && (
                  <Tooltip title="Tải về">
                    <Button
                      size="small"
                      type="text"
                      icon={<DownloadOutlined />}
                      loading={downloadingId === job.job_id}
                      onClick={() => download(job)}
                      aria-label="Tải về"
                    />
                  </Tooltip>
                )}
                {!done && !isActive(job) && (
                  <Tooltip title="Mở">
                    <Button size="small" type="text" icon={<EyeOutlined />} onClick={() => open(job)} aria-label="Mở" />
                  </Tooltip>
                )}
                {!isActive(job) && (
                  <Popconfirm title="Xóa file này khỏi máy chủ?" okText="Xóa" cancelText="Hủy" okButtonProps={{ danger: true }} onConfirm={() => remove(job)}>
                    <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label="Xóa" />
                  </Popconfirm>
                )}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
