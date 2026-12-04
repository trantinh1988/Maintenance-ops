import { useCallback, useEffect, useState } from 'react'
import { Card, DatePicker, Empty, Input, Pagination, Select, Space, Table, Tabs, Typography, message } from 'antd'
import { HistoryOutlined, MessageOutlined, RobotOutlined } from '@ant-design/icons'
import api, { getResponseObject } from '../../utils/api'
import useIsMobile from '../../hooks/useIsMobile'
import { ReloadButton, StatusTag } from '../../components/ui'
import { LOG_KINDS, LOG_STATUSES, STATUS_TONE, formatTime } from './shared'
import ZaloLogs from './ZaloLogs'

const { Text } = Typography
const PAGE_SIZE = 20

/**
 * Nhật ký Telegram (TelegramMessageLog, channel=telegram: bỏ dòng «[Zalo] …» — tin gửi qua Zalo xem ở tab Zalo).
 * Lọc theo loại tin, kết quả, khoảng ngày, tìm người nhận / nội dung.
 */
function TelegramLogs({ filters, onFiltersChange, reloadKey }) {
  const isMobile = useIsMobile()
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState(filters.q || '')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const response = await api.get('/system/telegram/logs/', {
        params: {
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
          channel: 'telegram',
          kind: filters.kind || undefined,
          status: filters.status || undefined,
          q: filters.q || undefined,
          from: filters.from || undefined,
          to: filters.to || undefined,
        },
      })
      const data = getResponseObject(response) || {}
      setRows(data.results || [])
      setTotal(data.count || 0)
    } catch {
      message.error('Không tải được nhật ký gửi tin')
    } finally {
      setLoading(false)
    }
  }, [filters, page])

  useEffect(() => {
    load()
  }, [load, reloadKey])

  useEffect(() => {
    setPage(1)
    setSearch(filters.q || '')
  }, [filters])

  const change = (patch) => onFiltersChange({ ...filters, ...patch })

  const columns = [
    { title: 'Thời điểm', dataIndex: 'created_at', width: 150, render: formatTime },
    { title: 'Người nhận', dataIndex: 'recipient_name', width: 170, render: (value) => value || '—' },
    { title: 'Loại tin', dataIndex: 'kind_label', width: 140 },
    {
      title: 'Kết quả',
      dataIndex: 'status',
      width: 100,
      render: (value, row) => <StatusTag tone={STATUS_TONE[value] || 'neutral'}>{row.status_label || value}</StatusTag>,
    },
    {
      title: 'Chi tiết',
      dataIndex: 'detail',
      render: (value, row) => (
        <>
          <div className="tg-log-detail">{value || '—'}</div>
          {row.hint ? <div className="tg-hint">→ {row.hint}</div> : null}
        </>
      ),
    },
  ]

  return (
    <Card
      className="glass"
      title={(
        <Space size={8}>
          <HistoryOutlined />
          <span>Nhật ký Telegram</span>
          <Text type="secondary" style={{ fontWeight: 400 }}>{total} tin</Text>
        </Space>
      )}
      extra={<ReloadButton onClick={load} loading={loading} title="Tải lại nhật ký" />}
      styles={{ body: { padding: isMobile ? 12 : '0 0 8px' } }}
    >
      <div className="tg-log-filters">
        <Select size="small" value={filters.kind || ''} options={LOG_KINDS} onChange={(value) => change({ kind: value })}
          style={{ width: 170 }} popupMatchSelectWidth={false} />
        <Select size="small" value={filters.status || ''} options={LOG_STATUSES} onChange={(value) => change({ status: value })}
          style={{ width: 130 }} />
        <DatePicker.RangePicker
          size="small"
          format="DD/MM/YYYY"
          onChange={(range) => change({
            from: range?.[0] ? range[0].format('YYYY-MM-DD') : '',
            to: range?.[1] ? range[1].format('YYYY-MM-DD') : '',
          })}
        />
        <Input.Search size="small" allowClear placeholder="Người nhận / nội dung" value={search}
          onChange={(event) => setSearch(event.target.value)} onSearch={(value) => change({ q: value.trim() })}
          style={{ width: isMobile ? '100%' : 220 }} />
      </div>
      {isMobile ? (
        <div className="tg-log-list">
          {rows.length === 0 && !loading ? <Empty description="Không có tin nào" /> : null}
          {rows.map((row) => (
            <div className="tg-log-item" key={row.id}>
              <div className="tg-log-head">
                <span className="tg-setting-label">{row.recipient_name || '—'}</span>
                <StatusTag tone={STATUS_TONE[row.status] || 'neutral'}>{row.status_label || row.status}</StatusTag>
              </div>
              <div className="tg-setting-desc">{row.kind_label} · {formatTime(row.created_at)}</div>
              {row.detail ? <div className="tg-log-detail">{row.detail}</div> : null}
              {row.hint ? <div className="tg-hint">→ {row.hint}</div> : null}
            </div>
          ))}
          {total > PAGE_SIZE ? (
            <Pagination simple size="small" current={page} pageSize={PAGE_SIZE} total={total} onChange={setPage}
              style={{ textAlign: 'center' }} />
          ) : null}
        </div>
      ) : (
        <Table
          rowKey="id"
          size="middle"
          columns={columns}
          dataSource={rows}
          loading={loading}
          pagination={{ current: page, pageSize: PAGE_SIZE, total, showSizeChanger: false, hideOnSinglePage: true, onChange: setPage }}
          scroll={{ x: 760 }}
          locale={{ emptyText: 'Không có tin nào' }}
          rowClassName={(row) => (row.status === 'failed' ? 'tg-row-failed' : '')}
        />
      )}
    </Card>
  )
}

/** Mục Nhật ký gửi: hai tab theo kênh — Telegram (mặc định) · Zalo. Kênh nhớ ở `?log=zalo`. */
export default function LogTab({ filters, onFiltersChange, reloadKey, channel = 'telegram', onChannelChange }) {
  return (
    <Tabs
      activeKey={channel}
      onChange={onChannelChange}
      className="tg-log-tabs"
      items={[
        {
          key: 'telegram',
          label: <span className="tg-tab-label"><RobotOutlined />Telegram</span>,
          children: <TelegramLogs filters={filters} onFiltersChange={onFiltersChange} reloadKey={reloadKey} />,
        },
        {
          key: 'zalo',
          label: <span className="tg-tab-label"><MessageOutlined />Zalo</span>,
          children: <ZaloLogs reloadKey={reloadKey} />,
        },
      ]}
    />
  )
}
