import { useMemo } from 'react'
import { Avatar, Button, Empty, Popconfirm, Skeleton, Tag } from 'antd'
import { CheckCircleOutlined, DownOutlined, RightOutlined } from '@ant-design/icons'
import { StatusTag } from '../ui'
import { TONE } from '../../theme'
import useIsMobile from '../../hooks/useIsMobile'
import StepProgress from './StepProgress'
import { QUEUE_GROUPS } from './WorkQueue'
import './workQueuePage.css'

/**
 * Hàng đợi có thanh tiến độ theo bước (layout mới của Sự cố). Chỉ hiển thị — nhóm và nút lấy từ item
 * do *QueueModel.js của trang dựng (cùng luật nhóm với WorkQueue):
 *   { key, group, record, title, desc?, meta?, priority?: {label, color}, tags?: [{text, tone}],
 *     steps, step, stepCaption, leader, staff, person? (tên chính thay leader), staffLine? (dòng phụ, null = ẩn),
 *     due?: {text, tone, title}, dueSub?, actions: [{ key, label, type?, confirm?, onClick }] }
 * Desktop: bảng lưới cuộn ngang trong khung; mobile: thẻ. Nhóm bấm để thu gọn (`collapsed`, `onToggleGroup`).
 */
const fold = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const toneColor = (tone) => (TONE[tone] || TONE.neutral).color

export const initialsOf = (name) => {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean)
  if (!words.length) return '?'
  return words.slice(-2).map((w) => w[0]).join('').toUpperCase()
}

const Actions = ({ actions = [] }) => (
  <span className="wqp-actions" onClick={(e) => e.stopPropagation()}>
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

const Person = ({ item, unassignedLabel }) => {
  // `person` (nếu có) = tên hiển thị chính; mặc định là người phụ trách
  const name = item.person !== undefined ? item.person : item.leader
  return (
    <div className="wqp-person">
      <Avatar size={28} className={`wqp-avatar${name ? '' : ' is-none'}`}>
        {name ? initialsOf(name) : '?'}
      </Avatar>
      <div className="wqp-person-text">
        <div className="wqp-person-name">{name || unassignedLabel}</div>
        {item.staffLine !== null && (
          <div className="wqp-muted wqp-ellipsis" title={item.staffLine ?? item.staff ?? ''}>
            {item.staffLine ?? `NV: ${item.staff || '—'}`}
          </div>
        )}
      </div>
    </div>
  )
}

const Due = ({ item }) => (
  <div>
    {item.due ? (
      <StatusTag tone={item.due.tone} title={item.due.title}>{item.due.text}</StatusTag>
    ) : !item.dueSub && <span className="wqp-muted">—</span>}
    {item.dueSub && <div className="wqp-muted wqp-due-sub">{item.dueSub}</div>}
  </div>
)

const TitleLine = ({ item, onOpen }) => (
  <div className="wqp-title-line">
    <button type="button" className="wqp-title" onClick={(e) => { e.stopPropagation(); onOpen(item.record) }}>
      {item.title}
    </button>
    {item.priority && <Tag bordered={false} color={item.priority.color}>{item.priority.label}</Tag>}
    {(item.tags || []).map((t) => <StatusTag key={t.text} tone={t.tone}>{t.text}</StatusTag>)}
  </div>
)

const Row = ({ item, selected, onOpen, unassignedLabel }) => (
  <div
    className={`wqp-row is-${item.group}${selected ? ' is-selected' : ''}`}
    onClick={() => onOpen(item.record)}
  >
    <div className="wqp-cell-main">
      <TitleLine item={item} onOpen={onOpen} />
      {item.desc && <div className="wqp-desc">{item.desc}</div>}
      {item.meta && <div className="wqp-muted">{item.meta}</div>}
    </div>
    <StepProgress steps={item.steps} current={item.step} caption={item.stepCaption} />
    <Person item={item} unassignedLabel={unassignedLabel} />
    <Due item={item} />
    <div className="wqp-row-actions">{item.actions?.length > 0 && <Actions actions={item.actions} />}</div>
  </div>
)

const Card = ({ item, selected, onOpen, tone, unassignedLabel }) => (
  <li className={`wqp-card${selected ? ' is-selected' : ''}`} style={{ borderLeftColor: toneColor(tone) }}>
    <div className="wqp-card-main" onClick={() => onOpen(item.record)}>
      <div className="wqp-card-head">
        <TitleLine item={item} onOpen={onOpen} />
        <Due item={item} />
      </div>
      {item.desc && <div className="wqp-desc">{item.desc}</div>}
      {item.meta && <div className="wqp-muted">{item.meta}</div>}
      <StepProgress steps={item.steps} current={item.step} caption={item.stepCaption} />
      <Person item={item} unassignedLabel={unassignedLabel} />
    </div>
    {item.actions?.length > 0 && <Actions actions={item.actions} />}
  </li>
)

const StepQueue = ({
  items = [],
  loading,
  labels = {},
  hints = {},
  keyword = '',
  collapsed,
  onToggleGroup,
  selectedKey = null,
  emptyText = 'Không có việc nào',
  unassignedLabel = 'Chưa phân công',
  onOpen,
  columns = ['Công việc', 'Tiến độ', 'Phụ trách · nhân viên', 'Hạn xử lý'],
}) => {
  const isMobile = useIsMobile()

  const groups = useMemo(() => {
    const q = fold(keyword.trim())
    const visible = q
      ? items.filter((i) => fold(`${i.title} ${i.desc || ''} ${i.meta || ''} ${i.leader || ''} ${i.staff || ''}`).includes(q))
      : items
    return QUEUE_GROUPS.map((g) => ({
      ...g,
      label: labels[g.key] || g.label,
      hint: hints[g.key] || '',
      items: visible.filter((i) => i.group === g.key),
    })).filter((g) => g.items.length > 0)
  }, [items, keyword, labels, hints])

  if (loading && !items.length) {
    return <div className="wqp-queue wqp-queue-loading"><Skeleton active paragraph={{ rows: 6 }} /></div>
  }

  if (!groups.length) {
    return (
      <div className="wqp-queue wqp-queue-empty">
        <Empty
          image={<CheckCircleOutlined style={{ fontSize: 32, color: TONE.success.color }} />}
          imageStyle={{ height: 36 }}
          description={keyword ? 'Không có việc khớp từ khóa' : emptyText}
        />
      </div>
    )
  }

  const groupHead = (g, isCollapsed) => (
    <button
      type="button"
      className="wqp-group"
      aria-expanded={!isCollapsed}
      onClick={() => onToggleGroup?.(g.key)}
    >
      <span className="wqp-group-dot" style={{ background: toneColor(g.tone) }} />
      <span>{g.label}</span>
      <span className="wqp-group-count">{g.items.length}</span>
      <span className="wqp-group-hint">
        {g.hint}
        {isCollapsed ? <RightOutlined /> : <DownOutlined />}
      </span>
    </button>
  )

  if (isMobile) {
    return (
      <div className="wqp-queue is-mobile">
        {groups.map((g) => {
          const isCollapsed = collapsed?.has(g.key)
          return (
            <section key={g.key}>
              {groupHead(g, isCollapsed)}
              {!isCollapsed && (
                <ul className="wqp-cards">
                  {g.items.map((item) => (
                    <Card key={item.key} item={item} tone={g.tone} selected={selectedKey === item.key} onOpen={onOpen} unassignedLabel={unassignedLabel} />
                  ))}
                </ul>
              )}
            </section>
          )
        })}
      </div>
    )
  }

  return (
    <div className="wqp-queue">
      <div className="wqp-queue-scroll">
        <div className="wqp-queue-inner">
          <div className="wqp-row wqp-row-head">
            {columns.map((c) => <span key={c}>{c}</span>)}
            <span />
          </div>
          {groups.map((g) => {
            const isCollapsed = collapsed?.has(g.key)
            return (
              <div key={g.key}>
                {groupHead(g, isCollapsed)}
                {!isCollapsed && g.items.map((item) => (
                  <Row key={item.key} item={item} selected={selectedKey === item.key} onOpen={onOpen} unassignedLabel={unassignedLabel} />
                ))}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export default StepQueue
