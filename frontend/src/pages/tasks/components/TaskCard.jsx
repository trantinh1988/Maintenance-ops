import { Button, Progress, Tag, Tooltip } from 'antd'
import { CameraOutlined, CheckOutlined, EditOutlined, PlayCircleOutlined, UserOutlined } from '@ant-design/icons'
import StatusTag from '../../../components/ui/StatusTag'
import { colorIncidentPriority, labelIncidentPriority } from '../../../constants/incidentRepairLabels'
import { OT_SUMMARY_TONE, displayStatus, sourceMeta } from '../constants'
import {
  dayDone,
  executorsOn,
  isExecutorView,
  isOpenTask,
  isOverdue,
  needsConfirm,
  otOnlyOn,
  progressHint,
  progressOf,
  scheduleInfo,
  scheduledOn,
  todayKey,
  systemLine,
} from '../taskModel'

/**
 * Thẻ một việc — dùng ở chế độ Hôm nay, Danh sách (mobile) và lưới tuần (mobile).
 *   day: ngày đang xem (YYYY-MM-DD) — quyết định "Người làm" và nút "Đã làm ngày này".
 *   canAct: người xem được cập nhật việc này (người phụ trách hoặc quản lý có quyền Sửa).
 *   compact: thẻ gọn cho mobile — một dòng hạn + số ngày / ảnh, bỏ danh sách người làm, thanh tiến độ và
 *            ghi chú (xem trong chi tiết). Thao tác Bắt đầu / Đã làm vẫn giữ.
 */
export default function TaskCard({
  task,
  day = todayKey(),
  showLead = false,
  canAct = false,
  busyKey = '',
  active = false,
  onOpen,
  onStart,
  onMarkDay,
  compact = false,
}) {
  const source = sourceMeta(task.source_type, task.source_label)
  const state = displayStatus(task)
  const today = todayKey()
  const schedule = scheduleInfo(task, today)
  const executors = executorsOn(task, day)
  const onDay = scheduledOn(task, day)
  const otOnly = otOnlyOn(task, day)
  const done = dayDone(task, day)
  const progress = progressOf(task)
  const open = isOpenTask(task)
  const executor = isExecutorView(task)
  const project = task.source_type === 'project'
  const canStart = canAct && open && !project && task.status === 'assigned'
  const canMark = canAct && open && onDay && !done && day <= today
  const stop = (handler) => (event) => {
    event.stopPropagation()
    handler()
  }

  return (
    <div
      role="button"
      tabIndex={0}
      className={[
        'task-card',
        active && 'is-active',
        isOverdue(task, today) && 'is-overdue',
        executor && 'is-executor',
        compact && 'is-compact',
        compact && onDay && done && 'is-day-done',
      ].filter(Boolean).join(' ')}
      style={{ '--task-accent': source.color }}
      onClick={() => onOpen(task, day)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen(task, day)
        }
      }}
    >
      <div className="task-card__top">
        <span className="task-card__source"><i />{source.label}</span>
        <span className="task-card__tags">
          {executor ? <Tag color="orange">Bạn thực hiện</Tag> : null}
          {otOnly ? (
            <Tooltip title="Ngày này chỉ có ô Tăng ca trên lưới, không có ca làm trong giờ">
              <Tag color="purple">Chỉ OT</Tag>
            </Tooltip>
          ) : null}
          {task.priority === 'urgent' || task.priority === 'high' ? (
            <Tag color={colorIncidentPriority(task.priority)}>{labelIncidentPriority(task.priority)}</Tag>
          ) : null}
          {needsConfirm(task) ? (
            <Tooltip title="Đã tới giờ kết thúc trên phiếu — mở việc để Xác nhận hoàn thành hoặc gia hạn">
              <Tag color="gold">Cần xác nhận</Tag>
            </Tooltip>
          ) : null}
          <Tag color={state.color}>{state.label}</Tag>
        </span>
      </div>

      <div className="task-card__title">{task.title || source.label}</div>
      <div className="task-card__site">
        {task.site_name || 'Chưa có công trình'}
        {systemLine(task) ? <span> · {systemLine(task)}</span> : null}
        {task.zone_name ? <span className="task-card__zone"> · {task.zone_name}</span> : null}
      </div>
      {task.ot ? (
        <div className="task-card__ot">
          <StatusTag tone={OT_SUMMARY_TONE[task.ot.summary] || 'neutral'}>{task.ot.summary_label}</StatusTag>
          <span>{task.ot.line}</span>
        </div>
      ) : null}

      {compact ? (
        <div className="task-card__line">
          <span className={`task-card__when is-${schedule.tone}`}>{schedule.label}</span>
          {progress.total > 1 ? <span className="task-card__chip">{progress.done}/{progress.total} ngày</span> : null}
          {task.photo_count ? <span className="task-card__chip"><CameraOutlined /> {task.photo_count}</span> : null}
          {showLead && task.assignee_name ? <span className="task-card__chip"><UserOutlined /> {task.assignee_name}</span> : null}
          {onDay && open && !executors.length ? <span className="task-card__chip is-missing">Chưa có người làm</span> : null}
        </div>
      ) : (
        <div className={`task-card__when is-${schedule.tone}`}>{schedule.label}</div>
      )}

      {compact ? null : (
      <div className="task-card__people">
        {showLead && task.assignee_name ? (
          <span><UserOutlined /> {task.assignee_name}</span>
        ) : null}
        {onDay ? (
          executors.length
            ? <span className="task-card__crew">Làm: {executors.join(', ')}</span>
            : open ? <span className="task-card__crew is-missing">Chưa có người làm ngày này</span> : null
        ) : null}
      </div>
      )}

      {!compact && (progress.total > 1 || task.photo_count || task.last_note) ? (
        <div className="task-card__meta">
          {progress.total > 1 ? (
            <Tooltip title={progressHint(progress)}>
              <span className="task-card__progress">
                <Progress percent={progress.percent} size="small" showInfo={false} />
                <em>{progress.done}/{progress.total} ngày</em>
              </span>
            </Tooltip>
          ) : null}
          {task.photo_count ? <span className="task-card__count"><CameraOutlined /> {task.photo_count}</span> : null}
          {task.last_note?.body ? (
            <span className="task-card__note" title={task.last_note.body}>
              <EditOutlined /> {task.last_note.body}
            </span>
          ) : null}
        </div>
      ) : null}

      {canStart || canMark || (onDay && done) ? (
        <div className="task-card__actions">
          {done ? <span className="task-card__done"><CheckOutlined /> Đã làm ngày này</span> : null}
          {canStart ? (
            <Button
              size="small"
              icon={<PlayCircleOutlined />}
              loading={busyKey === `${task.id}:start`}
              disabled={Boolean(busyKey)}
              onClick={stop(() => onStart(task))}
            >
              Bắt đầu
            </Button>
          ) : null}
          {canMark ? (
            <Button
              size="small"
              type="primary"
              ghost
              icon={<CheckOutlined />}
              loading={busyKey === `${task.id}:day`}
              disabled={Boolean(busyKey)}
              onClick={stop(() => onMarkDay(task, day))}
            >
              Đã làm {day === today ? 'hôm nay' : 'ngày này'}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
