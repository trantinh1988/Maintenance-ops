import { useState } from 'react'
import {
  Badge,
  Button,
  Empty,
  Popconfirm,
  Spin,
  Tag,
  message,
} from 'antd'
import {
  DeleteOutlined,
  DownOutlined,
  ImportOutlined,
  PrinterOutlined,
  UpOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import {
  CONDITION_LABELS,
  DEST_TYPE_COLORS,
  DEST_TYPE_LABELS,
  MOVEMENT_STATUS_LABELS,
} from '../../constants'

function TaskItemRow({ item, isReturn, canEdit, onOpenCheckin }) {
  const statusTag = (
    <Tag
      color={
        item.status === 'open' ? 'blue' : item.status === 'closed' ? 'green' : 'red'
      }
      className="materials-m-asset-status"
    >
      {item.status === 'closed'
        ? 'Đã trả'
        : item.status === 'open'
          ? 'Đang mượn'
          : MOVEMENT_STATUS_LABELS[item.status] || item.status}
    </Tag>
  )

  const sub = isReturn
    ? [
        item.category_name,
        CONDITION_LABELS[item.condition_in] || item.condition_in,
        item.actual_return_at
          ? dayjs(item.actual_return_at).format('DD/MM/YY HH:mm')
          : null,
      ]
    : [
        item.category_name,
        item.checkout_at ? dayjs(item.checkout_at).format('DD/MM/YY HH:mm') : null,
        item.actual_return_at
          ? `Trả ${dayjs(item.actual_return_at).format('DD/MM/YY')}`
          : item.expected_return_at
            ? `Hạn ${dayjs(item.expected_return_at).format('DD/MM/YY')}`
            : null,
      ]

  return (
    <div className="materials-m-task-item materials-m-task-item--compact">
      <div className="materials-m-asset-head">
        <div className="materials-m-asset-identity">
          <span className="materials-asset-name">{item.asset_name}</span>
          <span className="materials-asset-code">{item.asset_code}</span>
        </div>
        {!isReturn && statusTag}
        {canEdit && !isReturn && item.status === 'open' && onOpenCheckin && (
          <Button
            size="small"
            icon={<ImportOutlined />}
            onClick={() => onOpenCheckin(item)}
            title="Trả"
            aria-label="Trả"
          />
        )}
      </div>
      <div className="materials-m-asset-sub" title={sub.filter(Boolean).join(' · ')}>
        <span className="materials-m-asset-loc">
          {sub.filter(Boolean).join(' · ') || '—'}
        </span>
      </div>
    </div>
  )
}

function HistoryTaskCard({
  task,
  expanded,
  onToggle,
  canDelete,
  canEdit,
  onOpenSlip,
  onDeleteTask,
  onOpenCheckin,
}) {
  const isReturn = task.task_type === 'return'
  const partialBlocked = !isReturn && task.task_status === 'partial'
  const confirmTitle = isReturn
    ? `Xóa phiếu trả ${task.slip_code}? ${task.item_count} thiết bị sẽ mở lại trạng thái đang mượn.`
    : partialBlocked
      ? `Phiếu ${task.slip_code} còn thiết bị đã trả — không thể xóa task xuất.`
      : `Xóa phiếu mượn ${task.slip_code}? ${task.item_count} thiết bị sẽ về kho.`

  const statusColor =
    task.task_status === 'open'
      ? 'blue'
      : task.task_status === 'partial'
        ? 'orange'
        : 'green'

  const subParts = [
    task.place,
    task.borrower_name,
    task.date ? dayjs(task.date).format('DD/MM/YY HH:mm') : null,
    `${task.item_count || 0} TB`,
    task.task_type === 'borrow' && task.closed_count > 0
      ? `Đã trả ${task.closed_count}/${task.item_count}`
      : null,
    isReturn && task.borrow_slip_code ? `Mượn: ${task.borrow_slip_code}` : null,
  ].filter(Boolean)

  return (
    <div
      className={`materials-m-card materials-m-history-card${task.has_overdue ? ' is-overdue' : ''}${expanded ? ' is-expanded' : ''}`}
    >
      <div className="materials-m-asset-row">
        <button type="button" className="materials-m-history-main" onClick={onToggle}>
          <div className="materials-m-asset-head">
            <div className="materials-m-asset-identity">
              <span
                className={
                  isReturn
                    ? 'materials-slip-link materials-slip-link--return'
                    : 'materials-slip-link materials-slip-link--borrow'
                }
              >
                {task.slip_code}
              </span>
              <Tag color={DEST_TYPE_COLORS[task.destination_type] || 'default'}>
                {DEST_TYPE_LABELS[task.destination_type] || task.destination_type || '—'}
              </Tag>
              {task.location_locked ? <Tag color="gold">Cố định</Tag> : null}
            </div>
            <Tag color={statusColor} className="materials-m-asset-status">
              {task.status_label}
            </Tag>
            {task.has_overdue && <Badge status="error" />}
          </div>
          <div className="materials-m-asset-sub" title={subParts.join(' · ')}>
            <span className="materials-m-asset-loc">
              <span className="materials-loc-main">{task.place || '—'}</span>
              {task.borrower_name ? (
                <span className="materials-loc-sub"> · {task.borrower_name}</span>
              ) : null}
              <span className="materials-loc-sub">
                {' '}
                · {task.date ? dayjs(task.date).format('DD/MM/YY HH:mm') : '—'}
                {' · '}
                {task.item_count || 0} TB
                {task.task_type === 'borrow' && task.closed_count > 0
                  ? ` · ${task.closed_count}/${task.item_count}`
                  : ''}
              </span>
            </span>
          </div>
        </button>

        <div className="materials-m-asset-actions" onClick={(e) => e.stopPropagation()}>
          <Button
            size="small"
            icon={
              <PrinterOutlined style={{ color: isReturn ? 'var(--c-tx-389e0d)' : '#1677ff' }} />
            }
            onClick={() => onOpenSlip(task.slip_code, isReturn ? 'return' : 'borrow')}
            title="In phiếu"
            aria-label="In phiếu"
          />
          {canDelete && (
            <Popconfirm
              title={confirmTitle}
              okText="Xóa"
              cancelText="Hủy"
              okButtonProps={{ danger: true, disabled: partialBlocked }}
              onConfirm={() => {
                if (partialBlocked) {
                  message.warning('Không thể xóa phiếu mượn khi còn thiết bị đã trả')
                  return
                }
                return onDeleteTask(task)
              }}
            >
              <Button
                size="small"
                danger
                icon={<DeleteOutlined />}
                disabled={partialBlocked}
                title="Xóa"
                aria-label="Xóa"
              />
            </Popconfirm>
          )}
          <Button
            size="small"
            icon={expanded ? <UpOutlined /> : <DownOutlined />}
            onClick={onToggle}
            title={expanded ? 'Thu gọn' : `Chi tiết (${task.item_count || 0})`}
            aria-label={expanded ? 'Thu gọn' : 'Chi tiết'}
          />
        </div>
      </div>

      {expanded && (
        <div className="materials-m-task-items">
          {(task.items || []).length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có thiết bị" />
          ) : (
            (task.items || []).map((item) => (
              <TaskItemRow
                key={item.id}
                item={item}
                isReturn={isReturn}
                canEdit={canEdit}
                onOpenCheckin={onOpenCheckin}
              />
            ))
          )}
        </div>
      )}
    </div>
  )
}

const HistoryCardList = ({
  loading,
  historyTasks,
  emptyText,
  canDelete,
  canEdit,
  onOpenSlip,
  onDeleteTask,
  onOpenCheckin,
}) => {
  const [expandedKeys, setExpandedKeys] = useState(() => new Set())

  const toggle = (key) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  if (loading && !historyTasks.length) {
    return (
      <div className="materials-m-loading">
        <Spin />
      </div>
    )
  }

  if (!historyTasks.length) {
    return <Empty description={emptyText} className="materials-m-empty" />
  }

  return (
    <div className="materials-m-card-list">
      {historyTasks.map((task) => (
        <HistoryTaskCard
          key={task.key}
          task={task}
          expanded={expandedKeys.has(task.key)}
          onToggle={() => toggle(task.key)}
          canDelete={canDelete}
          canEdit={canEdit}
          onOpenSlip={onOpenSlip}
          onDeleteTask={onDeleteTask}
          onOpenCheckin={onOpenCheckin}
        />
      ))}
    </div>
  )
}

export default HistoryCardList
