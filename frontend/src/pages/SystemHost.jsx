import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Card,
  Col,
  Empty,
  Progress,
  Row,
  Spin,
  Table,
  Tag,
  Tooltip,
} from 'antd'
import { CloudServerOutlined, ReloadOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../utils/api'
import useIsMobile from '../hooks/useIsMobile'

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

const usageColor = (percent) => {
  const n = Number(percent)
  if (!Number.isFinite(n)) return '#1677ff'
  if (n >= 90) return '#cf1322'
  if (n >= 75) return '#d48806'
  return '#1677ff'
}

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

const Meter = ({ label, main, hint, percent }) => (
  <Card size="small" styles={{ body: { padding: '12px 14px' } }}>
    <div style={{ fontSize: 12, color: '#888' }}>{label}</div>
    <div style={{ fontSize: 22, fontWeight: 700, lineHeight: 1.3, marginTop: 2 }}>{main}</div>
    {Number.isFinite(Number(percent)) ? (
      <Progress
        percent={Math.min(100, Number(percent))}
        showInfo={false}
        strokeColor={usageColor(percent)}
        size="small"
        style={{ margin: '6px 0 2px' }}
      />
    ) : null}
    {hint ? <div style={{ fontSize: 12, color: '#888', marginTop: 4 }}>{hint}</div> : null}
  </Card>
)

const SystemHost = () => {
  const isMobile = useIsMobile()
  const [loading, setLoading] = useState(true)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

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
      share: grand > 0 ? row.total_bytes / grand * 100 : 0,
    }))
  }, [modules, grand])

  const hostMeta = [
    host.os,
    host.python ? `Python ${host.python}` : null,
    host.django ? `Django ${host.django}` : null,
    host.uptime_seconds != null ? `Uptime ${formatUptime(host.uptime_seconds)}` : null,
    host.swap?.total_bytes
      ? `Swap ${formatBytes(host.swap.used_bytes)} / ${formatBytes(host.swap.total_bytes)}`
      : null,
  ].filter(Boolean).join(' · ')

  const columns = [
    {
      title: 'Menu',
      dataIndex: 'menu',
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
      title: 'Tỷ lệ',
      dataIndex: 'share',
      width: 140,
      sorter: (a, b) => a.share - b.share,
      render: (share) => (
        <Tooltip title={formatPercent(share)}>
          <Progress
            percent={Math.min(100, share)}
            size="small"
            format={() => formatPercent(share)}
          />
        </Tooltip>
      ),
    },
  ]

  const cpuHint = [
    cpu.model,
    cpu.physical_cores ? `${cpu.physical_cores} nhân` : null,
    cpu.logical_cores ? `${cpu.logical_cores} luồng` : null,
    cpu.frequency_mhz ? `${cpu.frequency_mhz} MHz` : null,
  ].filter(Boolean).join(' · ')

  return (
    <div style={{ minHeight: '100%' }}>
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: isMobile ? 'stretch' : 'center',
        flexDirection: isMobile ? 'column' : 'row',
        gap: 8,
        marginBottom: 12,
      }}
      >
        <div style={{ color: '#666', fontSize: 13 }}>
          <CloudServerOutlined style={{ marginRight: 6 }} />
          Máy đang chạy ứng dụng
          {host.hostname ? ` · ${host.hostname}` : ''}
          {data?.collected_at ? ` · ${dayjs(data.collected_at).format('HH:mm:ss DD/MM/YYYY')}` : ''}
        </div>
        <Button icon={<ReloadOutlined />} onClick={() => load(true)} loading={loading}>
          Làm mới
        </Button>
      </div>

      {error ? <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} /> : null}
      {host.warning ? <Alert type="warning" showIcon message={host.warning} style={{ marginBottom: 12 }} /> : null}
      {data?.storage_error ? <Alert type="warning" showIcon message={data.storage_error} style={{ marginBottom: 12 }} /> : null}

      <Spin spinning={loading && !data}>
        <Row gutter={[12, 12]}>
          <Col xs={24} sm={12} lg={6}>
            <Meter
              label="CPU"
              main={formatPercent(cpu.usage_percent)}
              percent={cpu.usage_percent}
              hint={cpuHint || 'Chưa đọc được thông tin CPU'}
            />
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <Meter
              label="RAM"
              main={memory ? formatBytes(memory.used_bytes) : '—'}
              percent={memory?.usage_percent}
              hint={memory
                ? `${formatPercent(memory.usage_percent)} · trống ${formatBytes(memory.available_bytes)} / ${formatBytes(memory.total_bytes)}`
                : 'Chưa đọc được RAM'}
            />
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <Meter
              label="Database"
              main={formatBytes(data?.database?.size_bytes)}
              hint={[data?.database?.engine, data?.database?.name].filter(Boolean).join(' · ') || 'Chưa đọc được database'}
            />
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <Meter
              label="File đính kèm"
              main={formatBytes(data?.media?.size_bytes)}
              hint="Ảnh, PDF, tài liệu, bản backup"
            />
          </Col>
        </Row>

        <Row gutter={[12, 12]} style={{ marginTop: 12 }}>
          {disks.length === 0 ? (
            <Col span={24}>
              <Card size="small">Chưa đọc được ổ đĩa.</Card>
            </Col>
          ) : disks.map((disk) => (
            <Col xs={24} md={12} xl={8} key={disk.mount}>
              <Card size="small" styles={{ body: { padding: '12px 14px' } }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <strong>{disk.mount}</strong>
                  {disk.contains_app ? <Tag color="blue">Ổ ứng dụng</Tag> : null}
                </div>
                <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>
                  {[disk.fstype, disk.device].filter(Boolean).join(' · ')}
                </div>
                <Progress
                  percent={Math.min(100, Number(disk.usage_percent) || 0)}
                  strokeColor={usageColor(disk.usage_percent)}
                  format={() => formatPercent(disk.usage_percent)}
                  style={{ margin: '8px 0 4px' }}
                />
                <div style={{ fontSize: 12, color: '#666' }}>
                  Đã dùng {formatBytes(disk.used_bytes)} / {formatBytes(disk.total_bytes)}
                  {' · '}
                  còn {formatBytes(disk.free_bytes)}
                </div>
              </Card>
            </Col>
          ))}
        </Row>

        <Card
          size="small"
          style={{ marginTop: 12 }}
          styles={{ body: { padding: isMobile ? 8 : 12 } }}
          title="Dung lượng theo menu"
        >
          {hostMeta ? (
            <div style={{ fontSize: 12, color: '#888', marginBottom: 8 }}>{hostMeta}</div>
          ) : null}
          <div style={{ fontSize: 12, color: '#888', marginBottom: 8 }}>
            Mỗi dòng là một menu trên sidebar. Dung lượng gồm database và file của các trang trong menu đó.
            Tổng ứng dụng {formatBytes(grand)}.
            {data?.database?.records_estimated
              ? ' Số bản ghi MySQL là ước lượng của InnoDB.'
              : ''}
          </div>
          {rows.length === 0 && !loading ? (
            <Empty description="Chưa có số liệu dung lượng" />
          ) : (
            <Table
              rowKey="key"
              size="small"
              columns={columns}
              dataSource={rows}
              pagination={false}
              scroll={{ x: 720 }}
            />
          )}
        </Card>
      </Spin>
    </div>
  )
}

export default SystemHost
