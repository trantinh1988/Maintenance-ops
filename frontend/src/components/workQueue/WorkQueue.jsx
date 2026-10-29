import { useMemo, useState } from 'react'
import { Button, Empty, Input, Popconfirm, Table } from 'antd'
import { CheckCircleOutlined, DownOutlined, RightOutlined } from '@ant-design/icons'
import { StatusTag } from '../ui'
import { TONE } from '../../theme'
import useIsMobile from '../../hooks/useIsMobile'
import './workQueue.css'

/**
 * Hàng đợi công việc theo mức gấp — chế độ xem mặc định của Sự cố, Sửa chữa, Điều phối bảo trì.
 * Desktop: một bảng như các trang danh sách, chia nhóm bằng dòng tiêu đề; mobile: danh sách thẻ.
 * Trang nguồn chuyển mỗi bản ghi thành `item` (logic thuần ở *QueueModel.js của từng trang):
 *   { key, group, title, sub, leader, staff, due: {text, tone, title}, status: {key, label},
 *     flags: [{text, tone}], actions: [{ key, label, type?, confirm?, onClick }], record }
 * group: overdue | today | waiting | active | done. Nhóm rỗng ẩn; "done" thu gọn mặc định.
 */
export const QUEUE_GROUPS = [
  { key: 'overdue', label: 'Quá hạn', tone: 'danger' },
  { key: 'today', label: 'Hôm nay', tone: 'warning' },
  { key: 'waiting', label: 'Chờ xử lý', tone: 'warning' },
  { key: 'active', label: 'Đang làm', tone: 'info' },
  { key: 'done', label: 'Xong gần đây', tone: 'success' },
]

const fold = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const toneColor = (tone) => (TONE[tone] || TONE.neutral).color

const Actions = ({ actions = [] }) => (
  <span className="wq-actions" onClick={(e) => e.stopPropagation()}>
    {actions.map((a) => {
      const btn = (
        <Button key={a.key} size="small" type={a.type || 'default'} onClick={a.confirm ? undefined : a.onClick}>
          {a.label}
        </Button>
      )
      return a.confirm ? (
        <Popconfirm key={a.key} title={a.confirm} okText="Xác nhận" cancelText="Hủy" onConfirm={a.onClick}>
          {btn}
        </Popconfirm>
      ) : btn
    })}
  </span>
)

const Due = ({ due }) => (due ? (
  <span className="wq-due" style={{ color: toneColor(due.tone) }} title={due.title}>{due.text}</span>
) : <span className="wq-muted">—</span>)

const Flags = ({ item }) => (
  <span className="wq-flags">
    {item.status && <StatusTag status={item.status.key}>{item.status.label}</StatusTag>}
    {(item.flags || []).map((f) => <StatusTag key={f.text} tone={f.tone}>{f.text}</StatusTag>)}
  </span>
)

const MobileRow = ({ item, onOpen }) => (
  <li className="wq-card" style={{ borderLeftColor: toneColor(QUEUE_GROUPS.find((g) => g.key === item.group)?.tone) }}>
    <button type="button" className="wq-card-main" onClick={() => onOpen(item.record)}>
      <span className="wq-card-head">
        <strong>{item.title}</strong>
        <Due due={item.due} />
      </span>
      {item.sub && <span className="wq-muted">{item.sub}</span>}
      {(item.leader || item.staff) && (
        <span className="wq-muted">{[item.leader && `PT: ${item.leader}`, item.staff && `NV: ${item.staff}`].filter(Boolean).join(' · ')}</span>
      )}
      <Flags item={item} />
    </button>
    {item.actions?.length > 0 && <Actions actions={item.actions} />}
  </li>
)

const WorkQueue = ({ items = [], loading, labels = {}, emptyText = 'Không có việc nào', onOpen, searchPlaceholder }) => {
  const isMobile = useIsMobile()
  const [keyword, setKeyword] = useState('')
  const [openDone, setOpenDone] = useState(false)

  const groups = useMemo(() => {
    const q = fold(keyword.trim())
    const visible = q
      ? items.filter((i) => fold(`${i.title} ${i.sub || ''} ${i.leader || ''} ${i.staff || ''}`).includes(q))
      : items
    return QUEUE_GROUPS.map((g) => ({
      ...g,
      label: labels[g.key] || g.label,
      items: visible.filter((i) => i.group === g.key),
    }))
  }, [items, keyword, labels])

  const openCount = groups.filter((g) => g.key !== 'done').reduce((s, g) => s + g.items.length, 0)

  // Bảng phẳng: dòng tiêu đề nhóm + các dòng việc (nhóm "Xong gần đây" thu gọn được)
  const dataSource = groups.flatMap((g) => {
    if (!g.items.length) return []
    const collapsed = g.key === 'done' && !openDone
    return [
      { key: `__group_${g.key}`, __group: g, collapsed },
      ...(collapsed ? [] : g.items.map((i) => ({ ...i, key: `${g.key}_${i.key}` }))),
    ]
  })
  const span = (row) => (row.__group ? { colSpan: 0 } : {})

  const columns = [
    {
      title: 'Công việc',
      key: 'title',
      ellipsis: true,
      onCell: (row) => (row.__group ? { colSpan: 6 } : {}),
      render: (_, row) => {
        if (row.__group) {
          const g = row.__group
          return (
            <span className="wq-group-head" style={{ '--wq-tone': toneColor(g.tone) }}>
              {g.key === 'done' && (row.collapsed ? <RightOutlined /> : <DownOutlined />)}
              <span>{g.label}</span>
              <span className="wq-group-count">{g.items.length}</span>
            </span>
          )
        }
        return (
          <div className="wq-cell">
            <span className="wq-title" title={row.title}>{row.title}</span>
            {row.sub && <span className="wq-muted" title={row.sub}>{row.sub}</span>}
          </div>
        )
      },
    },
    {
      title: 'Người phụ trách',
      key: 'leader',
      width: 160,
      ellipsis: true,
      onCell: span,
      render: (_, row) => row.leader || <span className="wq-muted">—</span>,
    },
    {
      title: 'Nhân viên',
      key: 'staff',
      width: 190,
      ellipsis: true,
      onCell: span,
      render: (_, row) => (row.staff ? <span title={row.staff}>{row.staff}</span> : <span className="wq-muted">—</span>),
    },
    { title: 'Trạng thái', key: 'flags', width: 210, onCell: span, render: (_, row) => <Flags item={row} /> },
    { title: 'Hạn', key: 'due', width: 120, onCell: span, render: (_, row) => <Due due={row.due} /> },
    {
      title: '',
      key: 'actions',
      width: 130,
      align: 'center',
      onCell: span,
      render: (_, row) => (row.actions?.length ? <Actions actions={row.actions} /> : null),
    },
  ]

  return (
    <div className="wq">
      <div className="wq-toolbar">
        <div className="wq-summary">
          {groups.filter((g) => g.key !== 'done').map((g) => (
            <span key={g.key} className={`wq-chip${g.items.length ? '' : ' is-empty'}`} style={{ '--wq-tone': toneColor(g.tone) }}>
              {g.label} <strong>{g.items.length}</strong>
            </span>
          ))}
        </div>
        <Input.Search
          allowClear
          placeholder={searchPlaceholder || 'Tìm trong hàng đợi'}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          className="wq-search"
        />
      </div>

      {!loading && openCount === 0 && !groups.find((g) => g.key === 'done').items.length ? (
        <Empty
          image={<CheckCircleOutlined style={{ fontSize: 32, color: TONE.success.color }} />}
          imageStyle={{ height: 36 }}
          description={keyword ? 'Không có việc khớp từ khóa' : emptyText}
        />
      ) : isMobile ? (
        groups.map((g) => {
          if (!g.items.length) return null
          const collapsed = g.key === 'done' && !openDone
          return (
            <section key={g.key}>
              <button
                type="button"
                className="wq-group-head is-mobile"
                style={{ '--wq-tone': toneColor(g.tone) }}
                onClick={g.key === 'done' ? () => setOpenDone((v) => !v) : undefined}
              >
                {g.key === 'done' && (collapsed ? <RightOutlined /> : <DownOutlined />)}
                <span>{g.label}</span>
                <span className="wq-group-count">{g.items.length}</span>
              </button>
              {!collapsed && (
                <ul className="wq-cards">
                  {g.items.map((item) => <MobileRow key={item.key} item={item} onOpen={onOpen} />)}
                </ul>
              )}
            </section>
          )
        })
      ) : (
        <Table
          className="wq-table"
          size="middle"
          columns={columns}
          dataSource={dataSource}
          loading={loading}
          pagination={false}
          tableLayout="fixed"
          sticky={{ offsetHeader: 64 }}
          rowClassName={(row) => (row.__group ? `wq-row-group${row.__group.key === 'done' ? ' is-toggle' : ''}` : `wq-row is-${row.group}`)}
          onRow={(row) => ({
            onClick: () => {
              if (row.__group) {
                if (row.__group.key === 'done') setOpenDone((v) => !v)
                return
              }
              onOpen(row.record)
            },
          })}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} /> }}
        />
      )}
    </div>
  )
}

export default WorkQueue
