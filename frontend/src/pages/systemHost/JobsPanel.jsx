import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Drawer, Space, Table, Tag, Tooltip, Typography, message } from 'antd'
import { HistoryOutlined, PlayCircleOutlined, WarningOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../utils/api'
import useIsMobile from '../../hooks/useIsMobile'
import { setVisibleInterval } from '../../utils/visibilityPoll'

const { Text } = Typography

const STATUS_TAG = {
  ok: { color: 'success', label: 'Thành công' },
  failed: { color: 'error', label: 'Lỗi' },
  running: { color: 'processing', label: 'Đang chạy' },
  interrupted: { color: 'warning', label: 'Bị ngắt' },
}

const TRIGGER_LABEL = { schedule: 'Theo lịch', manual: 'Chạy tay' }

const formatTime = (value) => (value ? dayjs(value).format('HH:mm DD/MM/YYYY') : '—')

const formatDuration = (ms) => {
  const n = Number(ms)
  if (!Number.isFinite(n)) return '—'
  if (n < 1000) return `${n} ms`
  if (n < 60000) return `${(n / 1000).toFixed(1)} giây`
  return `${Math.round(n / 60000)} phút`
}

const StatusTag = ({ status }) => {
  const meta = STATUS_TAG[status] || { color: 'default', label: status || '—' }
  return <Tag color={meta.color}>{meta.label}</Tag>
}

/** Tác vụ nền (backup, Telegram, nạp cache, theo dõi hệ thống) và cảnh báo đang mở. */
const JobsPanel = ({ refreshKey }) => {
  const isMobile = useIsMobile()
  const [loading, setLoading] = useState(true)
  const [jobs, setJobs] = useState([])
  const [alerts, setAlerts] = useState([])
  const [error, setError] = useState('')
  const [starting, setStarting] = useState('')
  const [history, setHistory] = useState(null)
  const [historyLoading, setHistoryLoading] = useState(false)

  const load = useCallback(async () => {
    try {
      const response = await api.get('/system/jobs/')
      setJobs(response.data?.jobs || [])
      setAlerts(response.data?.alerts || [])
      setError('')
    } catch {
      setError('Không tải được tác vụ nền.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load, refreshKey])

  useEffect(() => setVisibleInterval(load, 30000), [load])

  const runNow = async (job) => {
    setStarting(job)
    try {
      await api.post(`/system/jobs/${job}/run/`)
      message.success('Đã bắt đầu chạy. Kết quả cập nhật sau vài giây.')
      setTimeout(load, 3000)
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không chạy được tác vụ')
    } finally {
      setStarting('')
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

  const columns = [
    {
      title: 'Tác vụ',
      dataIndex: 'label',
      render: (label, row) => (
        <div>
          <div className="host-menu-name">{label}</div>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {row.worker} · mỗi {Math.round(row.interval_seconds / 60)} phút
          </Text>
        </div>
      ),
    },
    {
      title: 'Lần chạy cuối',
      key: 'last',
      width: 190,
      render: (_, row) => {
        if (!row.last_run) return <Text type="secondary">Chưa chạy</Text>
        return (
          <Space size={4} direction="vertical">
            <span>
              <StatusTag status={row.last_run.status} />
              {row.stale ? <Tag color="warning">Ngừng chạy</Tag> : null}
            </span>
            <Text type="secondary" style={{ fontSize: 12 }}>{formatTime(row.last_run.started_at)}</Text>
          </Space>
        )
      },
    },
    {
      title: '24 giờ',
      key: 'day',
      width: 110,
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
      title: '',
      key: 'actions',
      width: 200,
      render: (_, row) => (
        <Space wrap size={4}>
          <Button size="small" icon={<HistoryOutlined />} onClick={() => openHistory(row)}>Lịch sử</Button>
          {row.runnable ? (
            <Button
              size="small"
              icon={<PlayCircleOutlined />}
              loading={starting === row.job}
              disabled={row.last_run?.status === 'running'}
              onClick={() => runNow(row.job)}
            >
              Chạy ngay
            </Button>
          ) : (
            <Tooltip title={row.note}><Text type="secondary" style={{ fontSize: 12 }}>Không chạy tay</Text></Tooltip>
          )}
        </Space>
      ),
    },
  ]

  const historyColumns = [
    { title: 'Bắt đầu', dataIndex: 'started_at', width: 140, render: formatTime },
    { title: 'Kết quả', dataIndex: 'status', width: 110, render: (value) => <StatusTag status={value} /> },
    { title: 'Kiểu', dataIndex: 'trigger', width: 90, render: (value) => TRIGGER_LABEL[value] || value },
    { title: 'Thời lượng', dataIndex: 'duration_ms', width: 100, render: formatDuration },
    { title: 'Chi tiết', dataIndex: 'detail', render: (value) => value || '—' },
  ]

  return (
    <div className="host-panel">
      <div className="host-panel-title">Tác vụ nền</div>
      <div className="host-panel-note">
        Các việc chạy định kỳ trong worker backup-cron và plan-cache-warmer. Trang tự cập nhật mỗi 30 giây.
        {' '}Cảnh báo qua Telegram cấu hình ở Hệ thống → Telegram.
      </div>
      {error ? <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} /> : null}
      {alerts.map((item) => (
        <Alert
          key={item.key}
          type="warning"
          showIcon
          icon={<WarningOutlined />}
          style={{ marginBottom: 8 }}
          message={item.message}
          description={`Từ ${formatTime(item.first_seen_at)}${item.last_sent_at ? ` · đã báo Telegram lúc ${formatTime(item.last_sent_at)}` : ''}`}
        />
      ))}
      <Table
        className="host-table"
        rowKey="job"
        size="middle"
        loading={loading}
        columns={columns}
        dataSource={jobs}
        pagination={false}
        scroll={{ x: 820 }}
      />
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
    </div>
  )
}

export default JobsPanel
