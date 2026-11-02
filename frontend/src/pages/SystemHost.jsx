import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Card,
  Col,
  Empty,
  Progress,
  Row,
  Space,
  Spin,
  Table,
  Tooltip,
  Typography,
} from 'antd'
import {
  AlertOutlined,
  BarChartOutlined,
  CloudServerOutlined,
  DatabaseOutlined,
  HddOutlined,
  InfoCircleOutlined,
  ScheduleOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../utils/api'
import useIsMobile from '../hooks/useIsMobile'
import { PageToolbar, ReloadButton, StatCards, StatusTag } from '../components/ui'
import { TONE } from '../theme'
import JobsPanel, { formatTime } from './systemHost/JobsPanel'
import useSystemJobs from './systemHost/useSystemJobs'
import './systemHost.css'

const formatBytes = (bytes) => {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value < 0) return '—'
  if (value < 1024) return `${Math.round(value)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let size = value / 1024
  let index = 0
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024
    index += 1
  }
  const digits = size >= 10 ? 1 : 2
  return `${size.toFixed(digits)} ${units[index]}`
}

const formatPercent = (value) => {
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  return `${n.toFixed(n >= 10 ? 0 : 1)}%`
}

/** Mức dùng tài nguyên → tông màu: ≥90% cần xử lý ngay, ≥75% cần chú ý. */
const usageTone = (percent) => {
  const n = Number(percent)
  if (!Number.isFinite(n)) return 'neutral'
  if (n >= 90) return 'danger'
  if (n >= 75) return 'warning'
  return 'info'
}

const usageColor = (percent) => TONE[usageTone(percent)].color

/** Thanh mức dùng nhỏ đặt trong thẻ số liệu. */
const UsageBar = ({ percent }) => (
  <Progress
    className="host-usage-bar"
    percent={Math.min(100, Number(percent) || 0)}
    showInfo={false}
    size="small"
    strokeColor={usageColor(percent)}
  />
)

/** Đúng thứ tự menu sidebar. Dữ liệu nền tảng (Django) gộp vào Hệ thống. */
const MENU_ORDER = [
  'Dashboard',
  'Quản lý công trình',
  'Quản lý bảo trì',
  'Công Trình Bảo Hành',
  'Bảo trì & Sửa chữa',
  'Quản lý Nhân sự',
  'Quản lý vật tư',
  'Tài nguyên',
  'Hệ thống',
]

const formatUptime = (seconds) => {
  const total = Number(seconds)
  if (!Number.isFinite(total) || total < 0) return '—'
  const days = Math.floor(total / 86400)
  const hours = Math.floor((total % 86400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  if (days > 0) return `${days} ngày ${hours} giờ`
  if (hours > 0) return `${hours} giờ ${minutes} phút`
  return `${minutes} phút`
}

const SystemHost = () => {
  const [loading, setLoading] = useState(true)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const isMobile = useIsMobile()
  const { jobs, alerts, loading: jobsLoading, error: jobsError, reload: reloadJobs } = useSystemJobs()

  const load = useCallback(async (force = false) => {
    setLoading(true)
    setError('')
    try {
      const response = await api.get('/system/host/', {
        params: force ? { refresh: 1 } : undefined,
      })
      setData(response.data || null)
    } catch (err) {
      const status = err?.response?.status
      setError(status === 403
        ? 'Chỉ quản trị viên hoặc quản lý mới xem được trang này.'
        : 'Không tải được cấu hình máy chủ.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load(false)
  }, [load])

  const host = data?.host || {}
  const cpu = host.cpu || {}
  const memory = host.memory
  const disks = Array.isArray(host.disks) ? host.disks : []
  const modules = Array.isArray(data?.modules) ? data.modules : []
  const grand = Number(data?.totals?.total_bytes) || modules.reduce((sum, row) => sum + (Number(row.total_bytes) || 0), 0)
  const appDisk = disks.find((disk) => disk.contains_app)
    || [...disks].sort((a, b) => (Number(b.total_bytes) || 0) - (Number(a.total_bytes) || 0))[0]
  const diskTotal = Number(appDisk?.total_bytes) || 0

  const rows = useMemo(() => {
    const buckets = new Map(MENU_ORDER.map((menu) => [menu, {
      key: menu,
      menu,
      records: 0,
      db_bytes: 0,
      file_bytes: 0,
      total_bytes: 0,
    }]))
    modules.forEach((row) => {
      const menu = row.kind === 'platform' || row.group === 'Nền tảng'
        ? 'Hệ thống'
        : (row.group || 'Hệ thống')
      const bucket = buckets.get(menu) || {
        key: menu,
        menu,
        records: 0,
        db_bytes: 0,
        file_bytes: 0,
        total_bytes: 0,
      }
      bucket.records += Number(row.records) || 0
      bucket.db_bytes += Number(row.db_bytes) || 0
      bucket.file_bytes += Number(row.file_bytes) || 0
      bucket.total_bytes += Number(row.total_bytes) || 0
      buckets.set(menu, bucket)
    })
    const ordered = [
      ...MENU_ORDER.map((menu) => buckets.get(menu)).filter(Boolean),
      ...[...buckets.keys()].filter((menu) => !MENU_ORDER.includes(menu)).map((menu) => buckets.get(menu)),
    ]
    return ordered.map((row) => ({
      ...row,
      share: diskTotal > 0 ? (row.total_bytes / diskTotal) * 100 : null,
    }))
  }, [modules, diskTotal])

  const columns = [
    {
      title: 'Menu',
      dataIndex: 'menu',
      render: (text) => <span className="host-strong">{text}</span>,
    },
    {
      title: 'Bản ghi',
      dataIndex: 'records',
      align: 'right',
      width: 100,
      sorter: (a, b) => (a.records || 0) - (b.records || 0),
      render: (value) => Number(value || 0).toLocaleString('vi-VN'),
    },
    {
      title: 'Database',
      dataIndex: 'db_bytes',
      align: 'right',
      width: 110,
      sorter: (a, b) => (a.db_bytes || 0) - (b.db_bytes || 0),
      render: (value) => formatBytes(value),
    },
    {
      title: 'File',
      dataIndex: 'file_bytes',
      align: 'right',
      width: 110,
      sorter: (a, b) => (a.file_bytes || 0) - (b.file_bytes || 0),
      render: (value) => formatBytes(value),
    },
    {
      title: 'Tổng',
      dataIndex: 'total_bytes',
      align: 'right',
      width: 110,
      sorter: (a, b) => (a.total_bytes || 0) - (b.total_bytes || 0),
      render: (value) => <strong>{formatBytes(value)}</strong>,
    },
    {
      title: '% ổ đĩa',
      dataIndex: 'share',
      width: 150,
      sorter: (a, b) => (a.share || 0) - (b.share || 0),
      render: (share) => {
        if (share == null) return '—'
        const label = share > 0 && share < 0.1 ? '<0.1%' : formatPercent(share)
        return (
          <Tooltip title={diskTotal ? `${label} của ổ ${formatBytes(diskTotal)}` : label}>
            <Progress
              className="host-share"
              percent={Math.min(100, share)}
              strokeWidth={8}
              format={() => label}
            />
          </Tooltip>
        )
      },
    },
  ]

  const healthyJobs = jobs.filter((row) => row.last_run?.status === 'ok' && !row.stale).length
  const badJobs = jobs.length - healthyJobs

  const stats = [
    {
      key: 'cpu',
      label: 'CPU',
      icon: <ThunderboltOutlined />,
      tone: usageTone(cpu.usage_percent),
      value: formatPercent(cpu.usage_percent),
      hint: Number.isFinite(Number(cpu.usage_percent)) ? <UsageBar percent={cpu.usage_percent} /> : 'Chưa đọc được',
    },
    {
      key: 'ram',
      label: 'RAM',
      icon: <BarChartOutlined />,
      tone: usageTone(memory?.usage_percent),
      value: memory ? formatPercent(memory.usage_percent) : '—',
      hint: memory ? (
        <>
          <UsageBar percent={memory.usage_percent} />
          {formatBytes(memory.used_bytes)} / {formatBytes(memory.total_bytes)}
        </>
      ) : 'Chưa đọc được',
    },
    {
      key: 'disk',
      label: 'Ổ ứng dụng',
      icon: <HddOutlined />,
      tone: usageTone(appDisk?.usage_percent),
      value: appDisk ? formatPercent(appDisk.usage_percent) : '—',
      hint: appDisk ? (
        <>
          <UsageBar percent={appDisk.usage_percent} />
          Trống {formatBytes(appDisk.free_bytes)} / {formatBytes(appDisk.total_bytes)}
        </>
      ) : 'Chưa đọc được',
    },
    {
      key: 'jobs',
      label: 'Tác vụ nền',
      icon: <ScheduleOutlined />,
      tone: jobs.length === 0 ? 'neutral' : badJobs ? 'danger' : 'success',
      value: jobs.length ? `${healthyJobs}/${jobs.length}` : '—',
      hint: badJobs ? `${badJobs} tác vụ cần xem` : 'Đang chạy ổn định',
    },
    {
      key: 'alerts',
      label: 'Cảnh báo đang mở',
      icon: <AlertOutlined />,
      tone: alerts.length ? 'warning' : 'success',
      value: alerts.length,
      hint: alerts.length ? 'Chi tiết ở khu Tác vụ nền' : 'Không có sự cố',
    },
  ]

  const cpuSpec = [
    cpu.physical_cores ? `${cpu.physical_cores} nhân` : null,
    cpu.logical_cores ? `${cpu.logical_cores} luồng` : null,
    cpu.frequency_mhz ? `${cpu.frequency_mhz} MHz` : null,
  ].filter(Boolean).join(' · ')

  const facts = [
    ['Tên máy', host.hostname],
    ['Hệ điều hành', host.os],
    ['CPU', [cpu.model, cpuSpec].filter(Boolean).join(' · ')],
    ['Python / Django', [host.python, host.django].filter(Boolean).join(' / ')],
    ['Database', [data?.database?.engine, data?.database?.name].filter(Boolean).join(' · ')],
    ['Thời gian chạy', host.uptime_seconds != null ? formatUptime(host.uptime_seconds) : null],
    ['Swap', host.swap?.total_bytes ? `${formatBytes(host.swap.used_bytes)} / ${formatBytes(host.swap.total_bytes)}` : null],
    ['Đọc lúc', data?.collected_at ? formatTime(data.collected_at) : null],
  ].filter(([, value]) => value)

  const infoCard = (
    <Card
      className="glass"
      title={(
        <Space size={8}>
          <InfoCircleOutlined />
          <span>Thông tin máy</span>
        </Space>
      )}
    >
      {facts.length ? (
        <dl className="host-facts">
          {facts.map(([label, value]) => (
            <div className="host-fact" key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa đọc được thông tin máy" />}
    </Card>
  )

  const disksCard = (
    <Card
      className="glass"
      title={(
        <Space size={8}>
          <HddOutlined />
          <span>Ổ đĩa</span>
        </Space>
      )}
      extra={disks.length ? <Typography.Text type="secondary">{disks.length} ổ</Typography.Text> : null}
    >
      {disks.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa đọc được ổ đĩa" />
      ) : (
        <div className="host-disks">
          {disks.map((disk) => (
            <div className="host-disk" key={disk.mount}>
              <div className="host-disk-top">
                <div className="host-disk-name">
                  <span className="host-strong">{disk.mount}</span>
                  {[disk.fstype, disk.device].filter(Boolean).length > 0 ? (
                    <span className="host-muted">{[disk.fstype, disk.device].filter(Boolean).join(' · ')}</span>
                  ) : null}
                </div>
                {disk.contains_app ? <StatusTag tone="info">Ổ ứng dụng</StatusTag> : null}
              </div>
              <Progress
                percent={Math.min(100, Number(disk.usage_percent) || 0)}
                strokeColor={usageColor(disk.usage_percent)}
                format={() => formatPercent(disk.usage_percent)}
              />
              <div className="host-muted">
                Đã dùng {formatBytes(disk.used_bytes)} · trống {formatBytes(disk.free_bytes)} · tổng {formatBytes(disk.total_bytes)}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  )

  const storageCard = (
    <Card
      className="glass"
      title={(
        <Space size={8}>
          <DatabaseOutlined />
          <span>Dung lượng theo menu</span>
        </Space>
      )}
      extra={<Typography.Text type="secondary">Tổng {formatBytes(grand)}</Typography.Text>}
      styles={{ body: { padding: isMobile ? 12 : '0 0 8px' } }}
    >
      <div className="host-storage-sum">
        <span>Database <strong>{formatBytes(data?.database?.size_bytes)}</strong></span>
        <span>File đính kèm <strong>{formatBytes(data?.media?.size_bytes)}</strong></span>
        <span className="host-muted">
          % tính trên ổ ứng dụng{diskTotal ? ` (${formatBytes(diskTotal)})` : ''}.
          {data?.database?.records_estimated ? ' Số bản ghi MySQL là ước lượng của InnoDB.' : ''}
        </span>
      </div>
      {rows.length === 0 && !loading ? (
        <Empty description="Chưa có số liệu dung lượng" />
      ) : (
        <Table
          className="host-table"
          rowKey="key"
          size="middle"
          columns={columns}
          dataSource={rows}
          pagination={false}
          scroll={{ x: 680 }}
        />
      )}
    </Card>
  )

  return (
    <div className="host-page">
      <PageToolbar
        left={(
          <div className="host-ident">
            <CloudServerOutlined className="host-ident-icon" />
            <div className="host-ident-body">
              <div className="host-strong">{host.hostname || 'Máy chủ'}</div>
              <div className="host-muted">
                {[host.os, host.uptime_seconds != null ? `chạy ${formatUptime(host.uptime_seconds)}` : null]
                  .filter(Boolean).join(' · ') || 'Máy đang chạy ứng dụng'}
              </div>
            </div>
          </div>
        )}
        right={(
          <ReloadButton
            loading={loading}
            onClick={() => {
              load(true)
              reloadJobs()
            }}
          />
        )}
      />

      {error ? <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} /> : null}
      {host.warning ? <Alert type="warning" showIcon message={host.warning} style={{ marginBottom: 12 }} /> : null}
      {data?.storage_error ? <Alert type="warning" showIcon message={data.storage_error} style={{ marginBottom: 12 }} /> : null}

      <Spin spinning={loading && !data}>
        <StatCards
          className="host-stats"
          items={stats}
          loading={loading && !data}
        />

        <div className="host-section">
          {alerts.map((item) => (
            <Alert
              key={item.key}
              type="warning"
              showIcon
              style={{ marginBottom: 8 }}
              message={item.message}
              description={`Từ ${formatTime(item.first_seen_at)}${item.last_sent_at ? ` · đã báo Telegram lúc ${formatTime(item.last_sent_at)}` : ''}`}
            />
          ))}
          <JobsPanel jobs={jobs} loading={jobsLoading} error={jobsError} onReload={reloadJobs} />
        </div>

        <Row gutter={[16, 16]} align="top" className="host-section">
          <Col xs={24} xl={15} xxl={16}>
            {storageCard}
          </Col>
          <Col xs={24} xl={9} xxl={8}>
            <div className="host-side">
              {disksCard}
              {infoCard}
            </div>
          </Col>
        </Row>
      </Spin>
    </div>
  )
}

export default SystemHost
