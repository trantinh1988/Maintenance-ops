import { useMemo, useState } from 'react'
import { Button, Card, Checkbox, Empty, Input, Segmented, Table } from 'antd'
import { CheckCircleOutlined, CloseOutlined, EyeOutlined, PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { StatusTag } from '../../../components/ui'
import { TONE } from '../../../theme'

const dueText = (row) => {
  if (row.days == null) return '—'
  if (row.days < 0) return `Quá ${Math.abs(row.days)} ngày`
  if (row.days === 0) return 'Hôm nay'
  return `Còn ${row.days} ngày`
}

const fold = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const countBuildings = (rows) => new Set(rows.map((r) => r.building_id)).size

/**
 * Bảng đợt bảo trì Quá hạn / Tới hạn — đúng tập với tab Quá hạn / Tới hạn của Kế hoạch và thẻ Tổng quan
 * (đếm công trình). Đợt chưa có việc có nút "Điều phối" (mở form điền sẵn công trình + hệ thống + đợt);
 * đợt đã lên lịch hiện ngày làm và nút "Mở việc".
 */
const NeedDispatchPanel = ({ data, loading, state, onStateChange, onDispatch, onOpenTask, onClose, canCreate, isMobile, defaultOnlyUnplanned = false }) => {
  const [keyword, setKeyword] = useState('')
  const [onlyUnplanned, setOnlyUnplanned] = useState(defaultOnlyUnplanned)
  const all = data?.rows || []

  const byState = useMemo(() => ({
    overdue: all.filter((r) => r.state === 'overdue'),
    due: all.filter((r) => r.state === 'due'),
    all,
  }), [all])

  const rows = useMemo(() => {
    const q = fold(keyword.trim())
    return (byState[state] || all).filter((r) => (!onlyUnplanned || !r.scheduled) && (
      !q || fold(`${r.building_name} ${r.system_type_name} ${r.zone_name || ''}`).includes(q)
    ))
  }, [byState, state, all, onlyUnplanned, keyword])

  const action = (r) => {
    if (r.scheduled && r.task_id) {
      return <Button size="small" icon={<EyeOutlined />} onClick={() => onOpenTask(r)}>Mở việc</Button>
    }
    return canCreate ? (
      <Button size="small" type="primary" ghost icon={<PlusOutlined />} onClick={() => onDispatch(r)}>Điều phối</Button>
    ) : null
  }

  const columns = [
    {
      title: 'Công trình',
      key: 'building',
      ellipsis: true,
      render: (_, r) => (
        <div className="need-cell">
          <strong>{r.building_name}</strong>
          <span>{[r.zone_name, r.category_name].filter(Boolean).join(' · ') || '—'}</span>
        </div>
      ),
    },
    { title: 'Hệ thống', dataIndex: 'system_type_name', key: 'system', width: 150, ellipsis: true },
    {
      title: 'Đợt',
      key: 'dot',
      width: 70,
      align: 'center',
      render: (_, r) => (r.dot ? `${r.dot}/${r.total_dots}` : '—'),
    },
    {
      title: 'Ngày đến hạn',
      dataIndex: 'due_date',
      key: 'due_date',
      width: 112,
      render: (v) => (v ? dayjs(v).format('DD/MM/YYYY') : '—'),
    },
    {
      title: 'Tình trạng',
      key: 'state',
      width: 140,
      render: (_, r) => (
        <span className="need-state">
          <StatusTag tone={r.state === 'overdue' ? 'danger' : 'warning'}>{dueText(r)}</StatusTag>
          {r.missed > 1 && <span className="need-missed">trễ {r.missed} đợt</span>}
        </span>
      ),
    },
    {
      title: 'Điều phối',
      key: 'scheduled',
      width: 170,
      render: (_, r) => (r.scheduled ? (
        <div className="need-cell">
          <span className="need-scheduled">Đã lên lịch {r.task_start ? dayjs(r.task_start).format('DD/MM') : ''}</span>
          {r.leader_name && <span>PT: {r.leader_name}</span>}
        </div>
      ) : <span className="need-unplanned">Chưa điều phối</span>),
    },
    {
      title: 'Làm gần nhất',
      dataIndex: 'last_done_date',
      key: 'last_done_date',
      width: 110,
      render: (v) => (v ? dayjs(v).format('DD/MM/YYYY') : <span className="need-muted">Chưa làm</span>),
    },
    { title: '', key: 'action', width: 112, align: 'center', render: (_, r) => action(r) },
  ]

  const segments = [
    { value: 'overdue', label: `Quá hạn · ${countBuildings(byState.overdue)} CT` },
    { value: 'due', label: `Tới hạn · ${countBuildings(byState.due)} CT` },
    { value: 'all', label: `Tất cả · ${countBuildings(all)} CT` },
  ]

  return (
    <Card
      size="small"
      className="fade-in glass need-dispatch-card"
      title="Đợt bảo trì quá hạn / tới hạn"
      extra={<Button type="text" size="small" icon={<CloseOutlined />} onClick={onClose} aria-label="Đóng" />}
    >
      <div className="need-toolbar">
        <Segmented value={state} onChange={onStateChange} options={segments} size={isMobile ? 'small' : 'middle'} />
        <Checkbox checked={onlyUnplanned} onChange={(e) => setOnlyUnplanned(e.target.checked)}>
          Chỉ đợt chưa điều phối
        </Checkbox>
        <Input.Search
          allowClear
          placeholder="Tìm công trình / hệ thống / khu vực"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          style={{ maxWidth: isMobile ? '100%' : 280 }}
        />
        <span className="need-muted need-hint">
          {countBuildings(rows)} công trình · {rows.length} hệ thống
        </span>
      </div>

      {isMobile ? (
        rows.length === 0 ? (
          <EmptyState loading={loading} />
        ) : (
          <ul className="need-mobile-list">
            {rows.map((r) => (
              <li key={`${r.building_id}-${r.system_type_id}`} style={{ borderLeftColor: TONE[r.state === 'overdue' ? 'danger' : 'warning'].color }}>
                <div className="need-cell">
                  <strong>{r.building_name}</strong>
                  <span>
                    {r.system_type_name} · Đợt {r.dot}/{r.total_dots} · {dueText(r)}
                    {r.scheduled ? ` · lên lịch ${r.task_start ? dayjs(r.task_start).format('DD/MM') : ''}` : ''}
                  </span>
                </div>
                {action(r)}
              </li>
            ))}
          </ul>
        )
      ) : (
        <Table
          size="small"
          rowKey={(r) => `${r.building_id}-${r.system_type_id}`}
          columns={columns}
          dataSource={rows}
          loading={loading && !data}
          tableLayout="fixed"
          pagination={{ pageSize: 20, showSizeChanger: false, hideOnSinglePage: true }}
          locale={{ emptyText: <EmptyState loading={loading} /> }}
        />
      )}
    </Card>
  )
}

const EmptyState = ({ loading }) => (
  <Empty
    image={loading ? Empty.PRESENTED_IMAGE_SIMPLE : <CheckCircleOutlined style={{ fontSize: 30, color: TONE.success.color }} />}
    imageStyle={{ height: 34 }}
    description={loading ? 'Đang tải…' : 'Không có đợt nào trong nhóm này'}
  />
)

export default NeedDispatchPanel
