import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Col,
  Empty,
  Progress,
  Row,
  Spin,
  Table,
  Tooltip,
} from 'antd'
import {
  CloudServerOutlined,
  DatabaseOutlined,
  FolderOpenOutlined,
  BarChartOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../utils/api'
import { PageToolbar, ReloadButton, StatusTag } from '../components/ui'
import { TONE } from '../theme'
import JobsPanel from './systemHost/JobsPanel'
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
  if (!Number.isFinite(n)) return TONE.info
  if (n >= 90) return TONE.danger
  if (n >= 75) return TONE.warning
  return TONE.info
}

const usageColor = (percent) => usageTone(percent).color

/** Đúng thứ tự menu sidebar. Dữ liệu nền tảng (Django) gộp vào Hệ thống. */
const MENU_ORDER = [
  'Dashboard',
  'Quản lý công trình',
  'Quản lý bảo trì',
  'Công Trình Bảo Hành',
  'Bảo trì & Sửa chữa',
  'Quản lý Nhân sự',
  'Quản lý vật tư',
  'Tài Nguyên',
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

const MetricCard = ({ label, value, detail, percent, accent, icon }) => (
  <div className="host-metric" style={{ '--accent': accent.color }}>
    <div className="host-metric-head">
      <div className="host-metric-label">{label}</div>
      <div className="host-metric-icon" style={{ background: accent.bg, color: accent.color }}>{icon}</div>
    </div>
    <div className="host-metric-value">{value}</div>
    {detail ? <div className="host-metric-sub">{detail}</div> : null}
    {Number.isFinite(Number(percent)) ? (
      <Progress
        percent={Math.min(100, Number(percent))}
        showInfo={false}
        strokeColor={usageColor(percent)}
        strokeWidth={8}
      />
    ) : null}
  </div>
)

const SystemHost = () => {
  const [loading, setLoading] = useState(true)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)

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
      render: (text) => <span className="host-menu-name">{text}</span>,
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

  const cpuSpec = [
    cpu.physical_cores ? `${cpu.physical_cores} nhân` : null,
    cpu.logical_cores ? `${cpu.logical_cores} luồng` : null,
    cpu.frequency_mhz ? `${cpu.frequency_mhz} MHz` : null,
  ].filter(Boolean).join(' · ')
  const cpuDetail = cpu.model || cpuSpec ? (
    <>
      {cpu.model ? <div>{cpu.model}</div> : null}
      {cpuSpec ? <div>{cpuSpec}</div> : null}
    </>
  ) : 'Chưa đọc được thông tin CPU'

  const chips = [
    host.os,
    host.python ? `Python ${host.python}` : null,
    host.django ? `Django ${host.django}` : null,
    host.uptime_seconds != null ? `Uptime ${formatUptime(host.uptime_seconds)}` : null,
    host.swap?.total_bytes ? `Swap ${formatBytes(host.swap.used_bytes)} / ${formatBytes(host.swap.total_bytes)}` : null,
    data?.collected_at ? dayjs(data.collected_at).format('HH:mm:ss DD/MM/YYYY') : null,
  ].filter(Boolean)

  return (
    <div className="host-page">
      <PageToolbar
        left={(
          <div>
            <div className="host-kicker">
              <CloudServerOutlined style={{ marginRight: 6 }} />
              Máy đang chạy ứng dụng
            </div>
            <div className="host-title">{host.hostname || 'Máy chủ'}</div>
            {chips.length > 0 ? (
              <div className="host-chips">
                {chips.map((chip) => <span className="host-chip" key={chip}>{chip}</span>)}
              </div>
            ) : null}
          </div>
        )}
        right={(
          <ReloadButton
            loading={loading}
            onClick={() => {
              load(true)
              setRefreshKey((key) => key + 1)
            }}
          />
        )}
      />

      {error ? <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} /> : null}
      {host.warning ? <Alert type="warning" showIcon message={host.warning} style={{ marginBottom: 12 }} /> : null}
      {data?.storage_error ? <Alert type="warning" showIcon message={data.storage_error} style={{ marginBottom: 12 }} /> : null}

      <Spin spinning={loading && !data}>
        <Row gutter={[12, 12]}>
          <Col xs={24} sm={12} lg={6}>
            <MetricCard
              label="CPU"
              accent={usageTone(cpu.usage_percent)}
              icon={<ThunderboltOutlined />}
              value={formatPercent(cpu.usage_percent)}
              percent={cpu.usage_percent}
              detail={cpuDetail}
            />
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <MetricCard
              label="RAM"
              accent={usageTone(memory?.usage_percent)}
              icon={<BarChartOutlined />}
              value={memory ? formatBytes(memory.used_bytes) : '—'}
              percent={memory?.usage_percent}
              detail={memory
                ? `${formatPercent(memory.usage_percent)} đang dùng · trống ${formatBytes(memory.available_bytes)} / ${formatBytes(memory.total_bytes)}`
                : 'Chưa đọc được RAM'}
            />
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <MetricCard
              label="Database"
              accent={TONE.accent}
              icon={<DatabaseOutlined />}
              value={formatBytes(data?.database?.size_bytes)}
              detail={[data?.database?.engine, data?.database?.name].filter(Boolean).join(' · ') || 'Chưa đọc được database'}
            />
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <MetricCard
              label="File đính kèm"
              accent={TONE.neutral}
              icon={<FolderOpenOutlined />}
              value={formatBytes(data?.media?.size_bytes)}
              detail="Ảnh, PDF, tài liệu, bản backup"
            />
          </Col>
        </Row>

        <Row gutter={[12, 12]} style={{ marginTop: 12 }}>
          {disks.length === 0 ? (
            <Col span={24}>
              <div className="host-disk">Chưa đọc được ổ đĩa.</div>
            </Col>
          ) : disks.map((disk) => (
            <Col xs={24} md={12} xl={8} key={disk.mount}>
              <div className="host-disk">
                <div className="host-disk-top">
                  <div>
                    <div className="host-disk-mount">{disk.mount}</div>
                    {[disk.fstype, disk.device].filter(Boolean).length > 0 ? (
                      <div className="host-disk-meta">
                        {[disk.fstype, disk.device].filter(Boolean).join(' · ')}
                      </div>
                    ) : null}
                  </div>
                  {disk.contains_app ? <StatusTag tone="info">Ổ ứng dụng</StatusTag> : null}
                </div>
                <Progress
                  percent={Math.min(100, Number(disk.usage_percent) || 0)}
                  strokeColor={usageColor(disk.usage_percent)}
                  strokeWidth={10}
                  format={() => formatPercent(disk.usage_percent)}
                  style={{ margin: '10px 0 4px' }}
                />
                <div className="host-disk-split">
                  <div>
                    <span>Đã dùng</span>
                    <strong>{formatBytes(disk.used_bytes)}</strong>
                  </div>
                  <div>
                    <span>Còn trống</span>
                    <strong>{formatBytes(disk.free_bytes)}</strong>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span>Tổng</span>
                    <strong>{formatBytes(disk.total_bytes)}</strong>
                  </div>
                </div>
              </div>
            </Col>
          ))}
        </Row>

        <div className="host-panel">
          <div className="host-panel-title">Dung lượng theo menu</div>
          <div className="host-panel-note">
            Mỗi dòng là một menu trên sidebar. Cột % là phần menu đó chiếm trên ổ chứa ứng dụng
            {diskTotal ? ` (${formatBytes(diskTotal)})` : ''}.
            {' '}Tổng dữ liệu ứng dụng {formatBytes(grand)}.
            {data?.database?.records_estimated ? ' Số bản ghi MySQL là ước lượng của InnoDB.' : ''}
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
              scroll={{ x: 720 }}
            />
          )}
        </div>

        <JobsPanel refreshKey={refreshKey} />
      </Spin>
    </div>
  )
}

export default SystemHost
