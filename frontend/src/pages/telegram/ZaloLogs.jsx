import { useCallback, useEffect, useState } from 'react'
import { Alert, Card, DatePicker, Empty, Input, Pagination, Select, Space, Table, Typography, message } from 'antd'
import { HistoryOutlined } from '@ant-design/icons'
import api, { getResponseObject } from '../../utils/api'
import useIsMobile from '../../hooks/useIsMobile'
import { ReloadButton, StatusTag } from '../../components/ui'
import { LOG_KINDS, formatTime } from './shared'

const { Text } = Typography
const PAGE_SIZE = 20
const REFRESH_MS = 10000

/** Loại tin Zalo (sự kiện Zalo / loại tin bot gửi) → nhãn. */
export const ZALO_KIND_LABEL = {
  'message.text.received': 'Chữ',
  'message.image.received': 'Ảnh',
  'message.sticker.received': 'Sticker',
  'message.voice.received': 'Ghi âm',
  'message.unsupported.received': 'Loại khác',
  reply_code: 'Trả lời mã',
  photo: 'Ảnh',
  text: 'Chữ',
  link: 'Liên kết',
  work: 'Tin việc',
  reply: 'Trả lời',
  test_text: 'Tin thử',
  test_format: 'Định dạng',
  test_card: 'Thẻ việc',
  test_length: 'Độ dài',
  test_burst: 'Liên tiếp',
}

/** Tin việc qua Zalo mang loại tin của nhật ký Telegram (Theo giờ, Gửi ngay, Đổi lịch…). */
const SHARED_KIND = Object.fromEntries(LOG_KINDS.filter((item) => item.value).map((item) => [item.value, item.label]))
const kindLabel = (value) => ZALO_KIND_LABEL[value] || SHARED_KIND[value] || value || '—'

const DIRECTIONS = [
  { value: '', label: 'Cả đến và đi' },
  { value: 'in', label: 'Tin đến (nhân viên nhắn)' },
  { value: 'out', label: 'Tin đi (bot gửi)' },
]

const RESULTS = [
  { value: '', label: 'Mọi kết quả' },
  { value: 'ok', label: 'Tới nơi' },
  { value: 'failed', label: 'Lỗi' },
]

/**
 * Nhật ký Zalo (ZaloMessageLog, GET /system/zalo/logs/): tin đến / đi, lọc chiều, kết quả, khoảng ngày,
 * tìm tên / nội dung. Tự cập nhật mỗi 10 giây khi đang ở trang đầu.
 */
export default function ZaloLogs({ reloadKey }) {
  const isMobile = useIsMobile()
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [notReady, setNotReady] = useState(false)
  const [page, setPage] = useState(1)
  const [filters, setFilters] = useState({})
  const [search, setSearch] = useState('')

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      const response = await api.get('/system/zalo/logs/', {
        params: {
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
          direction: filters.direction || undefined,
          status: filters.status || undefined,
          q: filters.q || undefined,
          from: filters.from || undefined,
          to: filters.to || undefined,
        },
      })
      const data = getResponseObject(response) || {}
      setRows(data.results || [])
      setTotal(data.count || 0)
      setNotReady(false)
    } catch (error) {
      if (error?.response?.status === 503 || error?.response?.status === 400) setNotReady(true)
      else if (!quiet) message.error('Không tải được nhật ký Zalo')
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [filters, page])

  useEffect(() => {
    load()
  }, [load, reloadKey])

  useEffect(() => {
    if (page !== 1) return undefined
    const timer = setInterval(() => load(true), REFRESH_MS)
    return () => clearInterval(timer)
  }, [load, page])

  const change = (patch) => {
    setPage(1)
    setFilters((current) => ({ ...current, ...patch }))
  }

  const directionTag = (value) => (
    <StatusTag tone={value === 'in' ? 'info' : 'neutral'}>{value === 'in' ? 'Đến' : 'Đi'}</StatusTag>
  )
  const resultTag = (row) => (
    <StatusTag tone={row.ok ? 'success' : 'danger'}>{row.ok ? (row.ms != null ? `${row.ms} ms` : 'Tới nơi') : 'Lỗi'}</StatusTag>
  )
  const contentCell = (row) => (
    <>
      {row.text ? <div className="tg-log-detail">{row.text.length > 200 ? `${row.text.slice(0, 200)}…` : row.text}</div> : null}
      {row.photo_url ? <Text type="secondary" style={{ fontSize: 12 }}>Ảnh: {row.photo_url.slice(0, 80)}…</Text> : null}
      {row.detail ? <div className={row.ok ? 'tg-setting-desc' : 'tg-hint'}>{row.detail}</div> : null}
    </>
  )

  const columns = [
    { title: 'Thời điểm', dataIndex: 'created_at', width: 150, render: formatTime },
    { title: 'Chiều', dataIndex: 'direction', width: 80, render: directionTag },
    { title: 'Người', dataIndex: 'display_name', width: 170, render: (value, row) => value || row.chat_id || '—' },
    { title: 'Loại', dataIndex: 'kind', width: 120, render: kindLabel },
    { title: 'Kết quả', dataIndex: 'ok', width: 100, render: (_, row) => resultTag(row) },
    { title: 'Nội dung', dataIndex: 'text', render: (_, row) => contentCell(row) },
  ]

  if (notReady) {
    return <Alert type="warning" showIcon message="Chưa có nhật ký Zalo" description="Chưa có bảng dữ liệu Zalo (chạy migrate)." />
  }

  return (
    <Card
      className="glass"
      title={(
        <Space size={8}>
          <HistoryOutlined />
          <span>Nhật ký Zalo</span>
          <Text type="secondary" style={{ fontWeight: 400 }}>{total} tin</Text>
        </Space>
      )}
      extra={<ReloadButton onClick={() => load()} loading={loading} title="Tải lại nhật ký" />}
      styles={{ body: { padding: isMobile ? 12 : '0 0 8px' } }}
    >
      <div className="tg-log-filters">
        <Select size="small" value={filters.direction || ''} options={DIRECTIONS}
          onChange={(value) => change({ direction: value })} style={{ width: 200 }} popupMatchSelectWidth={false} />
        <Select size="small" value={filters.status || ''} options={RESULTS}
          onChange={(value) => change({ status: value })} style={{ width: 130 }} />
        <DatePicker.RangePicker
          size="small"
          format="DD/MM/YYYY"
          onChange={(range) => change({
            from: range?.[0] ? range[0].format('YYYY-MM-DD') : '',
            to: range?.[1] ? range[1].format('YYYY-MM-DD') : '',
          })}
        />
        <Input.Search size="small" allowClear placeholder="Tên / nội dung" value={search}
          onChange={(event) => setSearch(event.target.value)} onSearch={(value) => change({ q: value.trim() })}
          style={{ width: isMobile ? '100%' : 220 }} />
        <Text type="secondary" className="tg-log-note">Tự cập nhật mỗi 10 giây</Text>
      </div>
      {isMobile ? (
        <div className="tg-log-list">
          {rows.length === 0 && !loading ? <Empty description="Không có tin nào" /> : null}
          {rows.map((row) => (
            <div className="tg-log-item" key={row.id}>
              <div className="tg-log-head">
                <span className="tg-setting-label">{row.display_name || row.chat_id || '—'}</span>
                <Space size={4}>{directionTag(row.direction)}{resultTag(row)}</Space>
              </div>
              <div className="tg-setting-desc">{kindLabel(row.kind)} · {formatTime(row.created_at)}</div>
              {contentCell(row)}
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
          scroll={{ x: 820 }}
          locale={{ emptyText: 'Không có tin nào' }}
          rowClassName={(row) => (row.ok ? '' : 'tg-row-failed')}
        />
      )}
    </Card>
  )
}
