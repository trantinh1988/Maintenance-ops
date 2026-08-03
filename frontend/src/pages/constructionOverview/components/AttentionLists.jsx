import { useMemo } from 'react'
import { Button, Empty, List, Typography } from 'antd'
import {
  ArrowRightOutlined,
  ClockCircleOutlined,
  FieldTimeOutlined,
  WarningOutlined,
} from '@ant-design/icons'

const { Text } = Typography

const PAGE_SIZE = 5

function SpaceTitle({ icon: Icon, color, title, count }) {
  return (
    <span className="co-overview-alert-title">
      <Icon style={{ color }} />
      <Text strong>{title}</Text>
      <Text type="secondary">({count})</Text>
    </span>
  )
}

function AttentionColumn({
  title,
  icon: Icon,
  color,
  items,
  emptyText,
  onViewAll,
  onItemClick,
  renderTitle,
  renderSub,
  renderMeta,
  isMobile = false,
}) {
  const total = items.length

  return (
    <div className={`co-overview-alert-col${isMobile ? ' is-mobile' : ''}`}>
      <div className="co-overview-alert-head">
        <SpaceTitle icon={Icon} color={color} title={title} count={total} />
        {onViewAll && (
          <Button type="link" size="small" onClick={onViewAll} icon={<ArrowRightOutlined />}>
            Tất cả
          </Button>
        )}
      </div>
      {total === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />
      ) : (
        <List
          size="small"
          className="co-overview-alert-list"
          dataSource={items}
          pagination={
            total > PAGE_SIZE
              ? {
                  pageSize: PAGE_SIZE,
                  size: 'small',
                  simple: true,
                  showSizeChanger: false,
                  hideOnSinglePage: true,
                }
              : false
          }
          renderItem={(item) => (
            <List.Item
              className="co-overview-alert-item"
              onClick={onItemClick ? () => onItemClick(item) : undefined}
            >
              <div className="co-overview-alert-item-main">
                <Text ellipsis className="co-overview-alert-name">
                  {renderTitle(item)}
                </Text>
                <Text type="secondary" ellipsis className="co-overview-alert-sub">
                  {renderSub(item)}
                </Text>
              </div>
              <div className="co-overview-alert-meta" style={{ color }}>
                {renderMeta(item)}
              </div>
            </List.Item>
          )}
        />
      )}
    </div>
  )
}

function formatDaysLabel(days, { overdue = false } = {}) {
  if (days == null || Number.isNaN(Number(days))) return '—'
  const n = Number(days)
  if (overdue) {
    const abs = Math.abs(n)
    return abs === 0 ? 'Hôm nay' : `Quá ${abs} ngày`
  }
  if (n === 0) return 'Hôm nay'
  if (n < 0) return `Quá ${Math.abs(n)} ngày`
  return `Còn ${n} ngày`
}

function formatProgress(value) {
  if (value == null) return '—'
  return `${value}%`
}

export function ProjectAttentionLists({
  attention,
  onViewBehind,
  onViewEndingSoon,
  onViewOverdueTasks,
  onProjectClick,
  onOverdueTaskClick,
  isMobile = false,
}) {
  const behind = useMemo(() => attention?.behind_schedule || [], [attention])
  const overdueTasks = useMemo(() => attention?.overdue_tasks || [], [attention])
  const endingSoon = useMemo(() => attention?.ending_soon || [], [attention])

  return (
    <div className={`co-overview-alerts${isMobile ? ' is-mobile' : ''}`}>
      <AttentionColumn
        title="Chậm tiến độ"
        icon={WarningOutlined}
        color="#ff4d4f"
        items={behind}
        emptyText="Không có dự án chậm tiến độ"
        onViewAll={onViewBehind}
        onItemClick={onProjectClick}
        isMobile={isMobile}
        renderTitle={(item) => item.code || item.name || '—'}
        renderSub={(item) => item.name || '—'}
        renderMeta={(item) =>
          `${formatProgress(item.overall_progress)} / KH ${formatProgress(item.planned_progress)}`
        }
      />
      <AttentionColumn
        title="CV quá hạn"
        icon={ClockCircleOutlined}
        color="#fa541c"
        items={overdueTasks}
        emptyText="Không có công việc quá hạn"
        onViewAll={onViewOverdueTasks}
        onItemClick={onOverdueTaskClick}
        isMobile={isMobile}
        renderTitle={(item) => item.name || '—'}
        renderSub={(item) =>
          [item.project_code, item.project_name].filter(Boolean).join(' · ') || '—'
        }
        renderMeta={(item) => (item.due_date ? `Hạn ${item.due_date}` : '—')}
      />
      <AttentionColumn
        title="Sắp hết hạn"
        icon={FieldTimeOutlined}
        color="#faad14"
        items={endingSoon}
        emptyText="Không có dự án sắp hết hạn"
        onViewAll={onViewEndingSoon}
        onItemClick={onProjectClick}
        isMobile={isMobile}
        renderTitle={(item) => item.code || item.name || '—'}
        renderSub={(item) => item.name || '—'}
        renderMeta={(item) => formatDaysLabel(item.remaining_days)}
      />
    </div>
  )
}

export function ConstructionAttentionLists({
  attention,
  onViewOverdue,
  onViewEndingSoon,
  onViewNoEnd,
  onItemClick,
  isMobile = false,
}) {
  const overdue = useMemo(() => attention?.overdue || [], [attention])
  const endingSoon = useMemo(() => attention?.ending_soon || [], [attention])
  const noEnd = useMemo(() => attention?.no_end_date || [], [attention])

  return (
    <div className={`co-overview-alerts${isMobile ? ' is-mobile' : ''}`}>
      <AttentionColumn
        title="Quá hạn"
        icon={WarningOutlined}
        color="#ff4d4f"
        items={overdue}
        emptyText="Không có hạng mục quá hạn"
        onViewAll={onViewOverdue}
        onItemClick={onItemClick}
        isMobile={isMobile}
        renderTitle={(item) => item.name || '—'}
        renderSub={(item) =>
          [item.building_name, item.leader_name].filter(Boolean).join(' · ') || '—'
        }
        renderMeta={(item) => formatDaysLabel(item.remaining_days, { overdue: true })}
      />
      <AttentionColumn
        title="Sắp hết hạn"
        icon={FieldTimeOutlined}
        color="#faad14"
        items={endingSoon}
        emptyText="Không có hạng mục sắp hết hạn"
        onViewAll={onViewEndingSoon}
        onItemClick={onItemClick}
        isMobile={isMobile}
        renderTitle={(item) => item.name || '—'}
        renderSub={(item) =>
          [item.building_name, item.leader_name].filter(Boolean).join(' · ') || '—'
        }
        renderMeta={(item) => formatDaysLabel(item.remaining_days)}
      />
      <AttentionColumn
        title="Chưa thực hiện"
        icon={ClockCircleOutlined}
        color="#8c8c8c"
        items={noEnd}
        emptyText="Không có hạng mục chưa thực hiện"
        onViewAll={onViewNoEnd}
        onItemClick={onItemClick}
        isMobile={isMobile}
        renderTitle={(item) => item.name || '—'}
        renderSub={(item) =>
          [item.building_name, item.leader_name].filter(Boolean).join(' · ') || '—'
        }
        renderMeta={() => 'Chưa có hạn'}
      />
    </div>
  )
}
