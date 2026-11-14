import { Alert, Button, Empty, Skeleton } from 'antd'
import { LeftOutlined, RightOutlined } from '@ant-design/icons'
import { BLOCK_TONES, LEAVE_LEGEND } from '../dispatchCalendarModel'
import { PersonAvatar } from '../../../components/people/PeopleCell'
import './dispatchCalendar.css'

/**
 * Lịch tuần theo kỹ thuật viên — chỉ hiển thị. Dữ liệu dựng sẵn bằng dispatchCalendarModel:
 *   days: [{ iso, weekday, date, isToday, isOff, holiday, isPast }]
 *   rows: [{ userId, name, ini, blocks: [{ key, col, span, title, note, tone, clash, taskId }], leaves, busyDays, siteKey }]
 *   leaves[i] = { kind: leave | comp, part: full | am | pm, label } của ngày thứ i (bảng công) hoặc null
 *   (chỉ người có lịch bảo trì, người cùng công trình liền nhau)
 * Bấm khối có việc → onOpenTask(taskId). Cuộn ngang trong khung trên màn hình hẹp.
 */
const LEGEND = ['sched', 'doing', 'late', 'done']

const TechWeekCalendar = ({
  days = [],
  rows = [],
  loading,
  error,
  weekLabel,
  summary,
  onPrev,
  onNext,
  onToday,
  onOpenTask,
}) => (
  <section className="dcal" aria-label="Lịch theo kỹ thuật viên">
    <div className="dcal-toolbar">
      <div className="dcal-nav">
        <Button size="small" icon={<LeftOutlined />} aria-label="Tuần trước" onClick={onPrev} />
        <strong className="dcal-week">{weekLabel}</strong>
        <Button size="small" icon={<RightOutlined />} aria-label="Tuần sau" onClick={onNext} />
        <Button size="small" onClick={onToday}>Tuần này</Button>
      </div>
      {summary && (
        <span className="wqp-muted">
          {summary.busy} người có lịch bảo trì · {summary.jobs} việc bảo trì
        </span>
      )}
    </div>

    {error && <Alert type="warning" showIcon message={error} />}

    <div className="dcal-scroll">
      <div className="dcal-inner">
        <div className="dcal-row dcal-head">
          <div className="dcal-person dcal-head-cell">Kỹ thuật viên</div>
          <div className="dcal-days">
            {days.map((d) => (
              <div
                key={d.iso}
                className={`dcal-day-head${d.isToday ? ' is-today' : ''}${d.isOff ? ' is-off' : ''}`}
                title={d.holiday ? `Ngày lễ: ${d.holiday}` : undefined}
              >
                <span>{d.weekday}</span>
                <strong>{d.date}</strong>
              </div>
            ))}
          </div>
        </div>

        {loading && !rows.length ? (
          <div className="dcal-loading"><Skeleton active paragraph={{ rows: 5 }} /></div>
        ) : !rows.length ? (
          <Empty className="dcal-empty" image={Empty.PRESENTED_IMAGE_SIMPLE} description="Tuần này chưa có lịch bảo trì" />
        ) : rows.map((row) => (
          <div key={row.userId} className="dcal-row">
            <div className="dcal-person">
              <PersonAvatar userId={row.userId} name={row.name} size={28} />
              <div className="dcal-person-text">
                <div className="dcal-person-name">{row.name}</div>
                <div className="wqp-muted">{row.busyDays} ngày có việc</div>
              </div>
            </div>
            <div className="dcal-track">
              <div className="dcal-days dcal-bg" aria-hidden="true">
                {days.map((d, i) => {
                  const leave = row.leaves?.[i]
                  return (
                    <div
                      key={d.iso}
                      className={`dcal-bg-cell${d.isToday ? ' is-today' : ''}${d.isOff ? ' is-off' : ''}${leave ? ` has-leave is-${leave.kind} part-${leave.part}` : ''}`}
                    >
                      {leave ? <span className="dcal-leave-label">{leave.label}</span> : null}
                    </div>
                  )
                })}
              </div>
              <div className="dcal-days dcal-blocks">
                {row.blocks.map((b) => {
                  const style = { gridColumn: `${b.col} / span ${b.span}` }
                  const content = (
                    <>
                      <strong>{b.title}</strong>
                      {b.note && <span>{b.note}</span>}
                    </>
                  )
                  return b.taskId ? (
                    <button
                      key={b.key}
                      type="button"
                      className={`dcal-block is-${b.tone}${b.clash ? ' has-clash' : ''}`}
                      style={style}
                      title={`${b.title}${b.note ? ` — ${b.note}` : ''}`}
                      onClick={() => onOpenTask?.(b.taskId)}
                    >
                      {content}
                    </button>
                  ) : (
                    <div key={b.key} className={`dcal-block is-${b.tone}${b.clash ? ' has-clash' : ''}`} style={style}>{content}</div>
                  )
                })}
              </div>
            </div>
          </div>
        ))}

        <div className="dcal-legend">
          {LEGEND.map((tone) => (
            <span key={tone}><i className={`dcal-swatch is-${tone}`} />{BLOCK_TONES[tone].label}</span>
          ))}
          {Object.entries(LEAVE_LEGEND).map(([kind, label]) => (
            <span key={kind}><i className={`dcal-swatch dcal-swatch-leave is-${kind}`} />{label}</span>
          ))}
          <span><i className="dcal-swatch dcal-swatch-clash" />Trùng ngày nghỉ</span>
        </div>
      </div>
    </div>
  </section>
)

export default TechWeekCalendar
