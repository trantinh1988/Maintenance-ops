import { useState } from 'react'
import { Alert, Card, Drawer, Empty, Space, Table, Tooltip, Typography, message } from 'antd'
import { HistoryOutlined, PlayCircleOutlined, ScheduleOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../utils/api'
import useIsMobile from '../../hooks/useIsMobile'
import { RowActions, StatusTag } from '../../components/ui'

const { Text } = Typography

/** Kết quả lần chạy → tông màu theo ý nghĩa (constants/statusTones). */
const RUN_STATUS = {
  ok: { tone: 'success', label: 'Thành công' },
  failed: { tone: 'danger', label: 'Lỗi' },
  running: { tone: 'info', label: 'Đang chạy' },
  interrupted: { tone: 'warning', label: 'Bị ngắt' },
}

const TRIGGER_LABEL = { schedule: 'Theo lịch', manual: 'Chạy tay' }

export const formatTime = (value) => (value ? dayjs(value).format('HH:mm DD/MM/YYYY') : '—')

const formatDuration = (ms) => {
  const n = Number(ms)
  if (!Number.isFinite(n)) return '—'
  if (n < 1000) return `${n} ms`
  if (n < 60000) return `${(n / 1000).toFixed(1)} giây`
  return `${Math.round(n / 60000)} phút`
}

const RunStatus = ({ status }) => {
  const meta = RUN_STATUS[status] || { tone: 'neutral', label: status || '—' }
  return <StatusTag tone={meta.tone}>{meta.label}</StatusTag>
}

const JobState = ({ row }) => {
  if (!row.last_run) return <StatusTag tone="neutral">Chưa chạy</StatusTag>
  return (
    <span>
      <RunStatus status={row.last_run.status} />
      {row.stale ? <StatusTag tone="danger">Ngừng chạy</StatusTag> : null}
    </span>
  )
}

const everyLabel = (seconds) => `mỗi ${Math.max(1, Math.round(Number(seconds || 60) / 60))} phút`

/** Tác vụ có vấn đề lên đầu: ngừng chạy → lỗi → còn lại. */
const jobRank = (row) => {
  if (row.stale) return 0
  if (row.last_run?.status === 'failed') return 1
  return 2
}

/** Bảng tác vụ nền (backup, Telegram, nạp cache, theo dõi hệ thống). Dữ liệu từ useSystemJobs. */
const JobsPanel = ({ jobs, loading, error, onReload }) => {
  const isMobile = useIsMobile()
  const [history, setHistory] = useState(null)
  const [historyLoading, setHistoryLoading] = useState(false)

  const runNow = async (job) => {
    try {
      await api.post(`/system/jobs/${job}/run/`)
      message.success('Đã bắt đầu chạy. Kết quả cập nhật sau vài giây.')
      setTimeout(onReload, 3000)
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không chạy được tác vụ')
    }
  }

  const openHistory = async (row) => {
    setHistory({ job: row.job, label: row.label, runs: [] })
    setHistoryLoading(true)
    try {
      const response = await api.get(`/system/jobs/${row.job}/runs/`)
      setHistory({ job: row.job, label: row.label, runs: response.data?.results || [] })
    } catch {
      message.error('Không tải được lịch sử chạy')
    } finally {
      setHistoryLoading(false)
    }
  }

  const sorted = [...jobs].sort((a, b) => jobRank(a) - jobRank(b))
  const healthy = jobs.filter((row) => row.last_run?.status === 'ok' && !row.stale).length
  const failed24h = jobs.reduce((sum, row) => sum + (Number(row.failed_24h) || 0), 0)

  const actionsFor = (row) => [
    { key: 'history', label: 'Lịch sử chạy', icon: <HistoryOutlined />, onClick: () => openHistory(row) },
    {
      key: 'run',
      label: 'Chạy ngay',
      icon: <PlayCircleOutlined />,
      tone: 'success',
      hidden: !row.runnable,
      disabled: row.last_run?.status === 'running',
      onClick: () => runNow(row.job),
    },
  ]

  const columns = [
    {
      title: 'Tác vụ',
      dataIndex: 'label',
      render: (label, row) => (
        <div>
          <div className="host-strong">{label}</div>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {row.worker} · {everyLabel(row.interval_seconds)}
            {row.note ? ` · ${row.note}` : ''}
          </Text>
        </div>
      ),
    },
    {
      title: 'Trạng thái',
      key: 'state',
      width: 190,
      render: (_, row) => <JobState row={row} />,
    },
    {
      title: 'Lần chạy cuối',
      key: 'last',
      width: 150,
      render: (_, row) => formatTime(row.last_run?.started_at),
    },
    {
      title: '24 giờ',
      key: 'day',
      width: 120,
      render: (_, row) => (
        <span>
          {row.runs_24h} lần
          {row.failed_24h ? <Text type="danger"> · {row.failed_24h} lỗi</Text> : null}
        </span>
      ),
    },
    {
      title: 'Kết quả gần nhất',
      key: 'detail',
      ellipsis: true,
      render: (_, row) => {
        const detail = row.last_run?.detail || ''
        if (!detail) return '—'
        return (
          <Tooltip title={detail}>
            <Text type={row.last_run?.status === 'failed' ? 'danger' : undefined}>{detail}</Text>
          </Tooltip>
        )
      },
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 100,
      align: 'center',
      render: (_, row) => <RowActions actions={actionsFor(row)} />,
    },
  ]

  const historyColumns = [
    { title: 'Bắt đầu', dataIndex: 'started_at', width: 140, render: formatTime },
    { title: 'Kết quả', dataIndex: 'status', width: 110, render: (value) => <RunStatus status={value} /> },
    { title: 'Kiểu', dataIndex: 'trigger', width: 90, render: (value) => TRIGGER_LABEL[value] || value },
    { title: 'Thời lượng', dataIndex: 'duration_ms', width: 100, render: formatDuration },
    { title: 'Chi tiết', dataIndex: 'detail', render: (value) => value || '—' },
  ]

  return (
    <Card
      className="glass"
      title={(
        <Space size={8} wrap>
          <ScheduleOutlined />
          <span>Tác vụ nền</span>
          {jobs.length > 0 ? (
            <StatusTag tone={healthy === jobs.length ? 'success' : 'warning'}>
              {healthy}/{jobs.length} ổn định
            </StatusTag>
          ) : null}
          {failed24h ? <StatusTag tone="danger">{failed24h} lỗi / 24 giờ</StatusTag> : null}
        </Space>
      )}
      extra={isMobile ? null : <Text type="secondary">Tự cập nhật mỗi 30 giây</Text>}
      styles={{ body: { padding: isMobile ? 12 : '0 0 8px' } }}
    >
      {error ? <Alert type="error" showIcon message={error} style={{ margin: isMobile ? 0 : 12 }} /> : null}
      {isMobile ? (
        <div className="host-job-list">
          {jobs.length === 0 && !loading ? <Empty description="Chưa có tác vụ" /> : null}
          {sorted.map((row) => (
            <div className="host-job-card" key={row.job}>
              <div className="host-job-card-head">
                <div className="host-strong">{row.label}</div>
                <RowActions actions={actionsFor(row)} />
              </div>
              <JobState row={row} />
              <div className="host-job-card-meta">
                Lần cuối {formatTime(row.last_run?.started_at)} · {row.runs_24h} lần/24 giờ
                {row.failed_24h ? <Text type="danger"> · {row.failed_24h} lỗi</Text> : null}
              </div>
              {row.last_run?.detail ? (
                <Text type={row.last_run.status === 'failed' ? 'danger' : 'secondary'} className="host-job-card-detail">
                  {row.last_run.detail}
                </Text>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <Table
          rowKey="job"
          size="middle"
          loading={loading && jobs.length === 0}
          columns={columns}
          dataSource={sorted}
          pagination={false}
          scroll={{ x: 900 }}
          rowClassName={(row) => (row.stale || row.last_run?.status === 'failed' ? 'host-row-bad' : '')}
        />
      )}
      <Drawer
        open={Boolean(history)}
        onClose={() => setHistory(null)}
        title={history ? `Lịch sử: ${history.label}` : ''}
        width={isMobile ? '100%' : 760}
      >
        <Table
          rowKey="id"
          size="small"
          loading={historyLoading}
          columns={historyColumns}
          dataSource={history?.runs || []}
          pagination={{ pageSize: 20, showSizeChanger: false }}
          scroll={{ x: 640 }}
          locale={{ emptyText: 'Chưa có lần chạy nào' }}
        />
      </Drawer>
    </Card>
  )
}

export default JobsPanel
