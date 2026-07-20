import { useMemo } from 'react'
import { Button, Empty, List, Typography } from 'antd'
import { ArrowRightOutlined, ClockCircleOutlined, WarningOutlined } from '@ant-design/icons'
import { mergeAlertItems } from '../utils/mergeAlertItems'
import {
  formatDueDaysLabel,
  formatOverdueDaysLabel,
} from '../../Maintenance/utils'

const { Text } = Typography

const PAGE_SIZE = 5

function AlertColumn({
  title,
  icon: Icon,
  color,
  items,
  emptyText,
  onViewAll,
  renderMeta,
  onItemClick,
  isMobile,
}) {
  const total = items.length

  return (
    <div className={`mo-overview-alert-col${isMobile ? ' is-mobile' : ''}`}>
      <div className="mo-overview-alert-head">
        <SpaceTitle icon={Icon} color={color} title={title} count={total} />
        <Button type="link" size="small" onClick={onViewAll} icon={<ArrowRightOutlined />}>
          Tất cả
        </Button>
      </div>
      {total === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />
      ) : (
        <List
          size="small"
          className="mo-overview-alert-list"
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
              className="mo-overview-alert-item"
              onClick={onItemClick ? () => onItemClick(item) : undefined}
            >
              <div className="mo-overview-alert-item-main">
                <Text ellipsis className="mo-overview-alert-name">
                  {item.building_name || '—'}
                </Text>
                <Text type="secondary" ellipsis className="mo-overview-alert-sub">
                  {item.system_type_name || '—'}
                  {Array.isArray(item.so_thu_tu_dot_list) && item.so_thu_tu_dot_list.length > 1
                    ? ` · Đợt ${item.so_thu_tu_dot_list.join(', ')}`
                    : item.so_thu_tu_dot
                      ? ` · Đợt ${item.so_thu_tu_dot}`
                      : ''}
                </Text>
              </div>
              <div className="mo-overview-alert-meta" style={{ color }}>
                {renderMeta(item)}
              </div>
            </List.Item>
          )}
        />
      )}
    </div>
  )
}

function SpaceTitle({ icon: Icon, color, title, count }) {
  return (
    <span className="mo-overview-alert-title">
      <Icon style={{ color }} />
      <Text strong>{title}</Text>
      <Text type="secondary">({count})</Text>
    </span>
  )
}

function AlertLists({
  dueItems = [],
  overdueItems = [],
  onViewDue,
  onViewOverdue,
  isMobile = false,
}) {
  // Đã gom ở parent; merge thêm lần nữa để an toàn nếu nhận raw items
  const due = useMemo(
    () => mergeAlertItems(dueItems, { daysKey: 'daysUntil', prefer: 'min' }),
    [dueItems]
  )
  const overdue = useMemo(
    () => mergeAlertItems(overdueItems, { daysKey: 'daysOverdue', prefer: 'max' }),
    [overdueItems]
  )

  return (
    <div className={`mo-overview-alerts${isMobile ? ' is-mobile' : ''}`}>
      <AlertColumn
        title="Bảo trì tới hạn"
        icon={ClockCircleOutlined}
        color="#faad14"
        items={due}
        emptyText="Không có bảo trì tới hạn"
        onViewAll={onViewDue}
        isMobile={isMobile}
        onItemClick={onViewDue}
        renderMeta={(item) => formatDueDaysLabel(item.daysUntil)}
      />
      <AlertColumn
        title="Bảo trì quá hạn"
        icon={WarningOutlined}
        color="#ff4d4f"
        items={overdue}
        emptyText="Không có bảo trì quá hạn"
        onViewAll={onViewOverdue}
        isMobile={isMobile}
        onItemClick={onViewOverdue}
        renderMeta={(item) => formatOverdueDaysLabel(item.daysOverdue)}
      />
    </div>
  )
}

export default AlertLists
