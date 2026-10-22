import { useEffect, useMemo, useState } from 'react'
import { Button, Checkbox, Empty, Tag, Tooltip } from 'antd'
import {
  ClockCircleOutlined,
  DownOutlined,
  EditOutlined,
  EyeOutlined,
  FieldTimeOutlined,
  PlusOutlined,
  RightOutlined,
  TeamOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import {
  STATUS_COLORS,
  STATUS_LABELS,
  WORK_TYPE_COLORS,
  WORK_TYPE_LABELS,
} from '../constants'
import {
  STATUS_BORDER,
  dotsLabel,
  extractEmployeeNames,
  getScheduleTimeParts,
  groupScheduleByDate,
  systemsList,
} from '../utils/scheduleDisplayHelpers'

const MAX_NAME_CHIPS = 4
const MAX_SYSTEM_TAGS = 2

function EmployeeChips({ names }) {
  const safeNames = (names || []).map((n) => (typeof n === 'string' ? n : null)).filter(Boolean)
  if (!safeNames.length) {
    return <span className="ws-deploy-empty">Chưa phân công</span>
  }
  const shown = safeNames.slice(0, MAX_NAME_CHIPS)
  const rest = safeNames.length - shown.length
  return (
    <div className="ws-deploy-chips">
      {shown.map((name) => (
        <span key={name} className="ws-deploy-chip" title={name}>
          {name}
        </span>
      ))}
      {rest > 0 ? (
        <Tooltip title={safeNames.slice(MAX_NAME_CHIPS).join(', ')}>
          <span className="ws-deploy-chip is-more">+{rest}</span>
        </Tooltip>
      ) : null}
    </div>
  )
}

/**
 * Day-grouped deployment list for Lịch công tác (desktop).
 * Nhiều ngày (3/7/30): header ngày Thu/Mở — mặc định mở hôm nay, thu các ngày khác.
 */
function ScheduleDesktopList({
  items = [],
  loading = false,
  selectedRowKeys = [],
  onSelectionChange,
  onView,
  onEdit,
  canEditRecord,
  getCheckboxProps,
  /** Khoảng ngày đang lọc — dùng để tạo đủ nhóm ngày (3/7/30) kể cả ngày trống */
  dateRange = null,
  fillEmptyDays = false,
}) {
  const groups = useMemo(
    () => groupScheduleByDate(items, {
      rangeStart: dateRange?.[0],
      rangeEnd: dateRange?.[1],
      fillEmptyDays: Boolean(fillEmptyDays && dateRange?.[0] && dateRange?.[1]),
      newestFirst: true,
    }),
    [items, dateRange, fillEmptyDays],
  )
  const collapsible = groups.length > 1
  const todayKey = dayjs().format('YYYY-MM-DD')
  const groupSignature = groups.map((g) => g.dateKey).join('|')

  const [collapsedKeys, setCollapsedKeys] = useState(() => new Set())

  // Khi đổi tập ngày (3/7/30): mở hôm nay (hoặc nhóm đầu), thu các ngày còn lại
  useEffect(() => {
    if (!collapsible) {
      setCollapsedKeys(new Set())
      return
    }
    const keys = groupSignature ? groupSignature.split('|') : []
    const hasToday = keys.includes(todayKey)
    const next = new Set()
    keys.forEach((key, idx) => {
      const keepOpen = key === todayKey || (!hasToday && idx === 0)
      if (!keepOpen) next.add(key)
    })
    setCollapsedKeys(next)
  }, [collapsible, groupSignature, todayKey])

  if (!loading && !items.length && !groups.length) {
    return <Empty description="Không có dữ liệu báo cáo" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  const selectedSet = new Set(selectedRowKeys)

  const toggleCollapse = (dateKey) => {
    setCollapsedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(dateKey)) next.delete(dateKey)
      else next.add(dateKey)
      return next
    })
  }

  const expandAll = () => setCollapsedKeys(new Set())
  const collapseAll = () => setCollapsedKeys(new Set(groups.map((g) => g.dateKey)))

  const toggleRow = (record, checked) => {
    if (!onSelectionChange) return
    const props = getCheckboxProps?.(record) || {}
    if (props.disabled) return
    const next = checked
      ? [...selectedRowKeys, record.id]
      : selectedRowKeys.filter((k) => k !== record.id)
    onSelectionChange(next)
  }

  const toggleGroup = (rows, checked) => {
    if (!onSelectionChange) return
    const selectable = rows.filter((r) => !getCheckboxProps?.(r)?.disabled)
    const ids = new Set(selectable.map((r) => r.id))
    if (checked) {
      const merged = new Set(selectedRowKeys)
      ids.forEach((id) => merged.add(id))
      onSelectionChange([...merged])
      return
    }
    onSelectionChange(selectedRowKeys.filter((k) => !ids.has(k)))
  }

  return (
    <div className={`ws-deploy-list${loading ? ' is-loading' : ''}`}>
      {collapsible ? (
        <div className="ws-deploy-collapse-bar">
          <Button type="link" size="small" onClick={expandAll}>
            Mở tất cả
          </Button>
          <span className="ws-deploy-sep">·</span>
          <Button type="link" size="small" onClick={collapseAll}>
            Thu tất cả
          </Button>
        </div>
      ) : null}

      {groups.map((group) => {
        const selectable = group.rows.filter((r) => !getCheckboxProps?.(r)?.disabled)
        const selectedInGroup = selectable.filter((r) => selectedSet.has(r.id)).length
        const allChecked = selectable.length > 0 && selectedInGroup === selectable.length
        const indeterminate = selectedInGroup > 0 && selectedInGroup < selectable.length
        const isCollapsed = collapsible && collapsedKeys.has(group.dateKey)

        return (
          <section
            key={group.dateKey}
            className={`ws-deploy-day${isCollapsed ? ' is-collapsed' : ''}`}
          >
            <header className="ws-deploy-day-head">
              <div className="ws-deploy-day-title">
                {onSelectionChange ? (
                  <Checkbox
                    checked={allChecked}
                    indeterminate={indeterminate}
                    disabled={!selectable.length}
                    onChange={(e) => toggleGroup(group.rows, e.target.checked)}
                    onClick={(e) => e.stopPropagation()}
                  />
                ) : null}
                {collapsible ? (
                  <button
                    type="button"
                    className="ws-deploy-day-toggle"
                    onClick={() => toggleCollapse(group.dateKey)}
                    aria-expanded={!isCollapsed}
                  >
                    {isCollapsed ? <RightOutlined /> : <DownOutlined />}
                    <ClockCircleOutlined className="ws-deploy-day-icon" />
                    <span>{group.label}</span>
                    <span className="ws-deploy-day-count">{group.scheduleCount} lịch</span>
                  </button>
                ) : (
                  <>
                    <ClockCircleOutlined className="ws-deploy-day-icon" />
                    <span>{group.label}</span>
                  </>
                )}
              </div>
            </header>

            {!isCollapsed ? (
              <div className="ws-deploy-rows">
                {!group.rows.length ? (
                  <div className="ws-deploy-day-empty">Không có lịch trong ngày</div>
                ) : null}
                {group.rows.map((record) => {
                  const names = extractEmployeeNames(record)
                  const status = record.status || 'pending'
                  const workType = record.work_type
                  const systems = systemsList(record)
                  const dots = dotsLabel(record)
                  const time = getScheduleTimeParts(record)
                  const border = STATUS_BORDER[status] || '#d9d9d9'
                  const checkProps = getCheckboxProps?.(record) || {}
                  const checked = selectedSet.has(record.id)
                  const systemsText = systems.length
                    ? `${systems.slice(0, MAX_SYSTEM_TAGS).join(', ')}${
                      systems.length > MAX_SYSTEM_TAGS ? ` +${systems.length - MAX_SYSTEM_TAGS}` : ''
                    }`
                    : null
                  const midBottom = [systemsText, dots].filter(Boolean).join(' - ') || '—'

                  return (
                    <article
                      key={record.id}
                      className={`ws-deploy-row${checked ? ' is-selected' : ''}`}
                      style={{ borderLeftColor: border }}
                    >
                      <div className="ws-deploy-row-main">
                        {onSelectionChange ? (
                          <Checkbox
                            className="ws-deploy-check"
                            checked={checked}
                            disabled={checkProps.disabled}
                            onChange={(e) => toggleRow(record, e.target.checked)}
                            onClick={(e) => e.stopPropagation()}
                          />
                        ) : null}

                        <div
                          className="ws-deploy-grid"
                          onClick={() => onView?.(record)}
                          role={onView ? 'button' : undefined}
                          tabIndex={onView ? 0 : undefined}
                          onKeyDown={(e) => {
                            if (onView && (e.key === 'Enter' || e.key === ' ')) {
                              e.preventDefault()
                              onView(record)
                            }
                          }}
                        >
                          <div className="ws-deploy-col ws-deploy-col-left">
                            <div className="ws-deploy-staff">
                              <TeamOutlined className="ws-deploy-staff-icon" />
                              <EmployeeChips names={names} />
                            </div>
                            <div className="ws-deploy-time">
                              {time.timeLabel || time.dateLabel}
                            </div>
                          </div>

                          <div className="ws-deploy-col ws-deploy-col-mid">
                            <div className="ws-deploy-building" title={record.building_name || '—'}>
                              {record.building_name || '—'}
                            </div>
                            <div className="ws-deploy-mid-sub" title={midBottom}>
                              {midBottom}
                            </div>
                          </div>

                          <div className="ws-deploy-col ws-deploy-col-right">
                            <div className="ws-deploy-badges">
                              {workType ? (
                                <Tag color={WORK_TYPE_COLORS[workType]} style={{ margin: 0 }}>
                                  {WORK_TYPE_LABELS[workType] || workType}
                                </Tag>
                              ) : null}
                              <Tag color={STATUS_COLORS[status]} style={{ margin: 0 }}>
                                {STATUS_LABELS[status] || status}
                              </Tag>
                              {record.is_overtime ? (
                                <Tag color="purple" icon={<FieldTimeOutlined />} style={{ margin: 0 }}>
                                  OT
                                </Tag>
                              ) : null}
                            </div>
                            <div className="ws-deploy-actions">
                              {onView ? (
                                <Tooltip title="Chi tiết">
                                  <Button
                                    type="text"
                                    size="small"
                                    icon={<EyeOutlined />}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      onView(record)
                                    }}
                                  />
                                </Tooltip>
                              ) : null}
                              {onEdit && (!canEditRecord || canEditRecord(record)) ? (
                                <Tooltip title={names.length ? 'Chỉnh sửa nhân viên' : 'Thêm nhân viên'}>
                                  <Button
                                    type="text"
                                    size="small"
                                    icon={names.length ? <EditOutlined /> : <PlusOutlined />}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      onEdit(record)
                                    }}
                                  />
                                </Tooltip>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            ) : null}
          </section>
        )
      })}
    </div>
  )
}

export default ScheduleDesktopList
