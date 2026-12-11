import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Card, Empty, Popover, Segmented, Skeleton, Tag } from 'antd'
import {
  CameraOutlined,
  CheckOutlined,
  ClockCircleOutlined,
  EditOutlined,
  ExportOutlined,
  RightOutlined,
  TeamOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { StatusTag } from '../../../components/ui'
import { BRAND, CHART_SERIES } from '../../../theme'
import { SHIFT_TEXT } from '../../workSchedule/board/boardModel'
import useTeamBoardToday from '../hooks/useTeamBoardToday'
import { useIsMobile } from '../../../hooks/useIsMobile'
import { axisTicks, buildTimeline, fieldSign, fmtMin, NO_SIGN_AFTER_MIN, OT_BAR_TEXT, pct, snapMin, SNAP_MIN } from '../teamTimelineModel'
import { canEditJob, presetFromDrag } from '../timelineEditModel'
import { useAuthStore } from '../../../store/authStore'
import TimelineEditModal from './TimelineEditModal'
import { otState, OT_STATE_TEXT } from '../../workSchedule/board/boardModel'
import { leaveTotal, LEAVE_TYPE_LABEL } from '../dashboardModel'
import { SiteList } from './TeamTodayCard'

const ROW_LIMIT = 10
/** Một dòng tối đa chừng này làn (việc); hơn nữa gom "+N việc" */
const MAX_LANES = 3
const BOARD_LEAVE_LABEL = { full: 'Cả ngày', half: 'Nửa buổi' }

const hhmm = (min) => fmtMin(min).replace(/:00$/, '')

const nowMinutes = () => dayjs().hour() * 60 + dayjs().minute()

/** Dấu hiện trường nhỏ trên thanh: 📷 số ảnh · ✓ đã làm hôm nay · ! chưa có dấu hiện trường */
const FieldMarks = ({ sign }) => (
  <>
    {sign.photos > 0 && <span className="dash-tl-mark" title={`${sign.photos} ảnh hiện trường hôm nay${sign.firstAt ? `, ảnh đầu lúc ${sign.firstAt}` : ''}`}><CameraOutlined /> {sign.photos}</span>}
    {sign.dayDone && <span className="dash-tl-mark is-done" title="Đã bấm «Đã làm hôm nay»"><CheckOutlined /></span>}
    {sign.noSign && <span className="dash-tl-mark is-warn" title={`Quá giờ bắt đầu ${NO_SIGN_AFTER_MIN} phút: chưa bắt đầu, chưa có ảnh hiện trường`}>!</span>}
  </>
)

/** Dòng phụ dưới tiêu đề: Dự án = «Công việc: …» trên lưới hôm nay (cùng Lịch công tác), loại khác = hệ thống. */
function popSubLine(job) {
  const site = job.site_name !== job.title ? job.site_name : null
  if (job.source === 'project') {
    const names = (job.task_titles || []).filter(Boolean)
    return [job.source_label, site, names.length ? `Công việc: ${names.join('; ')}` : null].filter(Boolean).join(' · ')
  }
  return [job.source_label, site, job.system_type_name].filter(Boolean).join(' · ')
}

/** Chi tiết một việc khi bấm thanh: giờ, người (ca / PT / OT), trạng thái, mở phiếu */
const JobPopover = ({ bar, onGo, onEdit }) => {
  const { job } = bar
  return (
    <div className="dash-tl-pop">
      <div className="dash-tl-pop-title">{job.title || job.site_name}</div>
      <div className="dash-tl-pop-sub">
        {popSubLine(job)}
      </div>
      <div className="dash-tl-pop-line">
        <ClockCircleOutlined /> {fmtMin(bar.range[0])}–{fmtMin(bar.range[1])}
        {bar.otOnly ? ' (chỉ Tăng ca)' : bar.custom ? ' (giờ phiếu)' : bar.shift ? ` (ca ${SHIFT_TEXT[bar.shift] || bar.shift})` : ''}
      </div>
      {(() => {
        const sign = fieldSign(bar, nowMinutes())
        if (!sign.photos && !sign.dayDone && !sign.noSign) return null
        return (
          <div className={`dash-tl-pop-line dash-tl-pop-field${sign.noSign ? ' is-warn' : ''}`}>
            {sign.photos > 0 && <span><CameraOutlined /> {sign.photos} ảnh hiện trường{sign.firstAt ? ` · ảnh đầu ${sign.firstAt}` : ''}</span>}
            {sign.dayDone && <span><CheckOutlined /> Đã làm hôm nay</span>}
            {sign.noSign && <span>Quá giờ bắt đầu: chưa bắt đầu, chưa có ảnh hiện trường</span>}
          </div>
        )
      })()}
      <ul className="dash-tl-pop-people">
        {(job.people || []).map((p) => (
          <li key={p.user_id}>
            {p.full_name}
            {p.shift && <Tag bordered={false}>{SHIFT_TEXT[p.shift] || p.shift}</Tag>}
            {p.lead && <Tag bordered={false} color="blue">PT</Tag>}
            {p.ot?.hours > 0 && <Tag bordered={false} color="orange">OT {p.ot.hours}h</Tag>}
            {p.ot_plan?.start && !(p.ot?.hours > 0) && (
              <Tag bordered={false} color="orange">Tăng ca {p.ot_plan.start}{p.ot_plan.end ? `–${p.ot_plan.end}` : ''}</Tag>
            )}
            {p.session && otState(p) !== 'approved' && (
              <Tag bordered={false} color={p.session.state === 'review' ? 'red' : 'purple'}>{OT_STATE_TEXT[p.session.state]}</Tag>
            )}
          </li>
        ))}
      </ul>
      <div className="dash-tl-pop-foot">
        {job.status_label && <StatusTag status={job.status}>{job.status_label}</StatusTag>}
        {onEdit && (
          <Button size="small" type="link" onClick={onEdit}>
            <EditOutlined /> Sửa ca / Tăng ca{bar.userIds?.length > 1 ? ` (${bar.userIds.length} người)` : ''}
          </Button>
        )}
        {job.detail_path && (
          <Button size="small" type="link" onClick={() => onGo(job.detail_path)}>
            Mở phiếu <ExportOutlined />
          </Button>
        )}
      </div>
    </div>
  )
}

/**
 * Kéo mép thanh (máy tính): thả = mở hộp sửa đã điền sẵn (hộp là bước xác nhận). Thanh ca → ca + Tăng ca,
 * thanh chỉ Tăng ca / vạch Tăng ca kế hoạch → giờ Tăng ca. Hít mỗi SNAP_MIN phút.
 */
function useEdgeDrag(axis, onDragEnd) {
  const lanesRef = useRef(null)
  const [drag, setDrag] = useState(null)
  const begin = (e, target, edge) => {
    if (e.button !== 0 || !lanesRef.current) return
    e.preventDefault()
    e.stopPropagation()
    const rect = lanesRef.current.getBoundingClientRect()
    const toMin = (x) => snapMin(axis[0] + ((x - rect.left) / rect.width) * (axis[1] - axis[0]))
    let range = [...target.range]
    const move = (ev) => {
      const m = toMin(ev.clientX)
      range = edge === 'start'
        ? [Math.min(m, target.range[1] - SNAP_MIN), target.range[1]]
        : [target.range[0], Math.max(m, target.range[0] + SNAP_MIN)]
      setDrag({ key: target.key, range })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setDrag(null)
      if (range[0] !== target.range[0] || range[1] !== target.range[1]) onDragEnd(target, range)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const rangeOf = (target) => (drag?.key === target.key ? drag.range : target.range)
  return { lanesRef, begin, rangeOf, dragging: Boolean(drag) }
}

const Handles = ({ target, left, width, begin }) => (
  <>
    <span
      className="dash-tl-handle is-start"
      style={{ left: `${left}%` }}
      onPointerDown={(e) => begin(e, target, 'start')}
      title="Kéo để đổi giờ bắt đầu"
    />
    <span
      className="dash-tl-handle is-end"
      style={{ left: `${left + width}%` }}
      onPointerDown={(e) => begin(e, target, 'end')}
      title="Kéo để đổi giờ kết thúc"
    />
  </>
)

/** Một dòng: tên (gộp người cùng việc) · mỗi việc một làn, thanh ghi tên công trình (giờ chỉ khi khác ca) */
const TimelineRow = ({ row, axis, nowMin, onGo, canEdit, onEdit, hours }) => {
  const lanes = row.bars.slice(0, MAX_LANES)
  const extra = row.bars.length - lanes.length
  const [openKey, setOpenKey] = useState(null)
  const { lanesRef, begin, rangeOf, dragging } = useEdgeDrag(axis, (target, range) => {
    if (target.otBar) {
      onEdit({ job: target.job, userIds: [target.userId], preset: presetFromDrag('ot', range, hours) })
    } else {
      onEdit({ job: target.job, userIds: target.userIds, preset: presetFromDrag(target.otOnly ? 'ot' : 'day', range, hours) })
    }
  })
  return (
    <div className={`dash-tl-row${row.conflict ? ' is-conflict' : ''}${dragging ? ' is-dragging' : ''}`}>
      <div className="dash-tl-name" title={row.names.join(', ')}>
        <span className="dash-tl-name-main">{row.label}</span>
        <span className="dash-tl-name-sub">
          {row.conflict && <span className="dash-tl-flag">Trùng giờ</span>}
          {row.sub}
        </span>
      </div>
      <div className="dash-tl-lanes" ref={lanesRef}>
        {lanes.map((bar) => {
          const range = rangeOf(bar)
          const left = pct(range[0], axis)
          const width = Math.max(2, pct(range[1], axis) - left)
          const place = bar.job.site_name || bar.job.title
          const editable = !bar.lead && canEdit(bar.job)
          const moved = range !== bar.range
          return (
            <div key={bar.key} className="dash-tl-lane">
              <Popover
                trigger="click"
                placement="bottomLeft"
                open={openKey === bar.key && !dragging}
                onOpenChange={(v) => setOpenKey(v ? bar.key : null)}
                content={(
                  <JobPopover
                    bar={bar}
                    onGo={onGo}
                    onEdit={editable ? () => { setOpenKey(null); onEdit({ job: bar.job, userIds: bar.userIds }) } : null}
                  />
                )}
              >
                <button
                  type="button"
                  className={`dash-tl-bar is-${bar.style}${bar.lead ? ' is-lead' : ''}${bar.otOnly ? ' is-otonly' : ''}`}
                  style={{
                    left: `${left}%`,
                    width: `${width}%`,
                    // Màu theo loại việc (phân loại, không phải trạng thái) — CHART_SERIES của theme
                    '--bar-tone': CHART_SERIES[bar.job.source] || BRAND.primary,
                  }}
                  title={`${fmtMin(range[0])}–${fmtMin(range[1])} · ${place} · ${bar.job.source_label || ''}`}
                >
                  {bar.lead && <span className="dash-tl-bar-pt">PT</span>}
                  {(bar.custom || moved) && <span className="dash-tl-bar-time">{hhmm(range[0])}–{hhmm(range[1])}</span>}
                  <span className="dash-tl-bar-text">{place}</span>
                  <FieldMarks sign={fieldSign(bar, nowMin)} />
                </button>
              </Popover>
              {editable && <Handles target={bar} left={left} width={width} begin={begin} />}
            </div>
          )
        })}
        {extra > 0 && <div className="dash-tl-lane-more">+{extra} việc khác — bấm “Mở lịch” để xem đủ</div>}
        {row.otBars.map((ot) => {
          const target = { ...ot, otBar: true }
          const range = rangeOf(target)
          const left = pct(range[0], axis)
          const width = Math.max(1, pct(range[1], axis) - left)
          const editable = canEdit(ot.job)
          return (
            <span key={ot.key} className="dash-tl-ot-wrap" style={{ left: `${left}%`, width: `${width}%` }}>
              <button
                type="button"
                className={`dash-tl-ot is-${ot.state}${editable ? ' is-editable' : ''}`}
                title={`OT ${ot.name} · ${ot.job.source_label || ''} (${OT_BAR_TEXT[ot.state] || ''}): ${fmtMin(range[0])}–${fmtMin(range[1])}${ot.hours ? ` · ${ot.hours} giờ` : ''}${editable ? ' — bấm để sửa Tăng ca' : ''}`}
                onClick={editable ? () => onEdit({ job: ot.job, userIds: [ot.userId] }) : undefined}
              />
              {editable && ot.state === 'planned' && (
                <Handles target={target} left={0} width={100} begin={(e, t, edge) => begin(e, { ...t, range: ot.range }, edge)} />
              )}
            </span>
          )
        })}
      </div>
    </div>
  )
}

/**
 * Mobile: thay trục giờ bằng danh sách — mỗi dòng một người (gộp như timeline), dưới tên là các việc
 * (vạch màu loại việc, kiểu theo trạng thái, giờ khi khác ca); chạm việc mở cùng popover chi tiết.
 */
const MobilePeopleList = ({ rows, nowMin, onGo, canEdit, onEdit }) => (
  <ul className="dash-tl-mlist">
    {rows.map((row) => (
      <li key={row.key} className={row.conflict ? 'is-conflict' : undefined}>
        <div className="dash-tl-mname">
          <span className="dash-tl-name-main">{row.label}</span>
          {row.conflict && <span className="dash-tl-flag">Trùng giờ</span>}
        </div>
        <div className="dash-tl-mjobs">
          {row.bars.map((bar) => (
            <Popover
              key={bar.key}
              trigger="click"
              placement="bottom"
              content={(
                <JobPopover
                  bar={bar}
                  onGo={onGo}
                  onEdit={!bar.lead && canEdit(bar.job) ? () => onEdit({ job: bar.job, userIds: bar.userIds }) : null}
                />
              )}
            >
              <button
                type="button"
                className={`dash-tl-mjob is-${bar.style}${bar.lead ? ' is-lead' : ''}`}
                style={{ '--bar-tone': CHART_SERIES[bar.job.source] || BRAND.primary }}
              >
                <span className="dash-tl-mjob-time">
                  {bar.otOnly ? `OT ${hhmm(bar.range[0])}–${hhmm(bar.range[1])}` : bar.custom ? `${hhmm(bar.range[0])}–${hhmm(bar.range[1])}` : (SHIFT_TEXT[bar.shift] || 'PT')}
                </span>
                <span className="dash-tl-bar-text">{bar.job.site_name || bar.job.title}</span>
                <FieldMarks sign={fieldSign(bar, nowMin)} />
                <span className="dash-tl-mjob-src">{bar.job.source_label}</span>
              </button>
            </Popover>
          ))}
        </div>
      </li>
    ))}
  </ul>
)

/** Danh sách tên trong popover chân thẻ */
const NameList = ({ rows, render }) => (
  <ul className="dash-tl-names">
    {rows.map((r) => <li key={r.user_id ?? r.full_name}>{render(r)}</li>)}
  </ul>
)

/**
 * "Đội kỹ thuật hôm nay": timeline theo người (trục giờ, vạch giờ hiện tại), Kỹ thuật / Đội ngoài,
 * Theo người / Theo công trình. Mỗi việc một làn; màu = loại việc, kiểu thanh = trạng thái
 * (đặc = đang làm, nét đứt = chờ, mờ = xong), cờ "Trùng giờ" cạnh tên, vạch cam = OT (mọi loại việc: giờ
 * đã duyệt + phiếu OT đang chạy / chờ duyệt; nét đứt = phiếu chưa bắt đầu / chưa duyệt).
 * Chân thẻ một dòng: chưa có việc · nghỉ phép (popover danh sách) · chú thích.
 * Cần quyền Lịch công tác; không có thì trang dùng TeamTodayCard.
 */
const TeamTimelineCard = ({ hr, refreshKey, onGo }) => {
  const hasExternal = Boolean(hr?.doi_ngoai) || !hr
  const [team, setTeam] = useState('tech')
  const [view, setView] = useState('people')
  const [expanded, setExpanded] = useState(false)
  const isMobile = useIsMobile()
  const { board, loading, error, hours, reload } = useTeamBoardToday({ team, enabled: true, refreshKey })
  const user = useAuthStore((s) => s.user)
  const canEdit = useMemo(() => (job) => canEditJob(user, job), [user])
  // Hộp sửa ca & Tăng ca: { job, userIds, preset } — mở từ popover thanh, vạch OT hoặc khi thả mép thanh
  const [edit, setEdit] = useState(null)
  const names = useMemo(() => {
    const out = {}
    ;(board?.days?.[0]?.jobs || []).forEach((j) => (j.people || []).forEach((p) => { out[p.user_id] = p.full_name }))
    return out
  }, [board])
  const [nowMin, setNowMin] = useState(() => dayjs().hour() * 60 + dayjs().minute())
  useEffect(() => {
    const t = window.setInterval(() => setNowMin(dayjs().hour() * 60 + dayjs().minute()), 60000)
    return () => window.clearInterval(t)
  }, [])
  // nowMin: vạch phiếu OT đang chạy kéo tới giờ hiện tại
  const timeline = useMemo(() => buildTimeline(board, hours, nowMin), [board, hours, nowMin])

  const kt = hr?.ky_thuat
  const ext = hr?.doi_ngoai
  const stats = team === 'tech'
    ? (kt ? [
      { key: 'on_site', label: 'ngoài công trình', value: kt.on_site || 0 },
      { key: 'office', label: kt.after_hours ? 'hết giờ làm' : 'tại văn phòng', value: kt.at_office || 0 },
    ] : [{ key: 'sched', label: 'có lịch', value: timeline.peopleCount }])
    : (ext ? [
      { key: 'on_site', label: 'ở công trình', value: ext.on_site || 0 },
      { key: 'idle', label: ext.after_hours ? 'hết giờ làm' : 'chưa có lịch', value: ext.idle || 0 },
    ] : [{ key: 'sched', label: 'có lịch', value: timeline.peopleCount }])

  // Nghỉ phép: cả công ty theo bảng công (Tổng quan nhân sự); không có thì lấy từ lịch đội
  const leaveRows = hr
    ? (hr.leave_list || []).map((p) => ({ ...p, text: `${p.full_name} · ${LEAVE_TYPE_LABEL[p.leave_type] || 'Nghỉ'}` }))
    : timeline.leave.map((p) => ({ ...p, text: `${p.full_name} · ${BOARD_LEAVE_LABEL[p.leave] || 'Nghỉ'}` }))
  const leaveCount = hr ? leaveTotal(hr.attendance) : leaveRows.length

  const { rows, axis, idle } = timeline
  const shownRows = expanded ? rows : rows.slice(0, ROW_LIMIT)
  const ticks = axisTicks(axis)
  const showNow = nowMin >= axis[0] && nowMin <= axis[1]
  const teamOptions = [
    { value: 'tech', label: 'Kỹ thuật' },
    hasExternal && { value: 'external', label: 'Đội ngoài' },
  ].filter(Boolean)

  let body
  if (loading) {
    body = <Skeleton active paragraph={{ rows: 5 }} title={false} />
  } else if (error) {
    body = <Alert type="warning" showIcon message={error} />
  } else if (view === 'sites') {
    body = (
      <SiteList
        sites={(team === 'external' ? ext?.on_site_list : hr?.on_site_list) || []}
        totalSites={team === 'external' ? ext?.on_site_buildings : hr?.on_site_buildings}
        emptyText={team === 'external' ? 'Hôm nay đội ngoài chưa có lịch ở công trình nào' : 'Chưa có kỹ thuật ngoài công trình'}
      />
    )
  } else if (rows.length === 0) {
    body = <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Hôm nay đội chưa có lịch công tác" />
  } else if (isMobile) {
    body = (
      <>
        <MobilePeopleList rows={shownRows} nowMin={nowMin} onGo={onGo} canEdit={canEdit} onEdit={setEdit} />
        {rows.length > ROW_LIMIT && (
          <Button type="link" size="small" className="dash-tl-more" onClick={() => setExpanded((v) => !v)}>
            {expanded ? 'Thu gọn' : `Xem thêm ${rows.length - ROW_LIMIT} dòng`}
          </Button>
        )}
      </>
    )
  } else {
    body = (
      <div className="dash-tl-scroll">
        <div className="dash-tl-grid">
          <div className="dash-tl-head">
            <div className="dash-tl-head-name">{timeline.peopleCount} người có lịch</div>
            <div className="dash-tl-axis">
              {ticks.map((m, i) => (
                <span
                  key={m}
                  className={`dash-tl-tick${i === 0 ? ' is-first' : ''}${i === ticks.length - 1 ? ' is-last' : ''}`}
                  style={{ left: `${pct(m, axis)}%` }}
                >
                  {String(m / 60).padStart(2, '0')}h
                </span>
              ))}
              {showNow && (
                <span className="dash-tl-now-label" style={{ left: `${pct(nowMin, axis)}%` }}>{fmtMin(nowMin)}</span>
              )}
            </div>
          </div>
          <div className="dash-tl-body">
            <div className="dash-tl-lines" aria-hidden="true">
              {ticks.map((m) => <span key={m} style={{ left: `${pct(m, axis)}%` }} />)}
              {showNow && <i className="dash-tl-now" style={{ left: `${pct(nowMin, axis)}%` }} />}
            </div>
            {shownRows.map((row) => (
              <TimelineRow
                key={row.key}
                row={row}
                axis={axis}
                nowMin={nowMin}
                onGo={onGo}
                canEdit={canEdit}
                onEdit={setEdit}
                hours={hours}
              />
            ))}
          </div>
        </div>
        {rows.length > ROW_LIMIT && (
          <Button type="link" size="small" className="dash-tl-more" onClick={() => setExpanded((v) => !v)}>
            {expanded ? 'Thu gọn' : `Xem thêm ${rows.length - ROW_LIMIT} dòng`}
          </Button>
        )}
      </div>
    )
  }

  return (
    <Card
      size="small"
      className="cov-card dash-tl-card"
      title={<span className="cov-card-title"><TeamOutlined /> Đội kỹ thuật hôm nay</span>}
      extra={(
        <Button type="link" size="small" onClick={() => onGo(team === 'external' ? '/reports/employee?team=external' : '/reports/employee')}>
          Mở lịch <RightOutlined />
        </Button>
      )}
    >
      <div className="dash-tl-toolbar">
        <Segmented size="small" value={team} onChange={(v) => { setTeam(v); setExpanded(false) }} options={teamOptions} />
        <span className="dash-tl-stats">
          {stats.map((s) => <span key={s.key}><b>{s.value}</b> {s.label}</span>)}
        </span>
        <Segmented
          size="small"
          className="dash-tl-view"
          value={view}
          onChange={setView}
          options={[
            { value: 'people', label: 'Theo người' },
            { value: 'sites', label: 'Theo công trình' },
          ]}
        />
      </div>

      {body}

      {edit && (
        <TimelineEditModal
          open
          job={edit.job}
          userIds={edit.userIds}
          preset={edit.preset || null}
          names={names}
          onClose={() => setEdit(null)}
          onSaved={reload}
        />
      )}

      <div className="dash-tl-foot">
        {idle.length > 0 ? (
          <Popover
            trigger="click"
            title={`Chưa có việc hôm nay (${idle.length})`}
            content={<NameList rows={idle} render={(p) => p.full_name} />}
          >
            <button type="button" className="dash-tl-foot-item">
              Chưa có việc: <b>{idle.length}</b> người
            </button>
          </Popover>
        ) : (
          <span className="dash-tl-foot-item is-static">Ai cũng có việc</span>
        )}
        {(team === 'tech' || hr) && (
          leaveCount > 0 ? (
            <Popover
              trigger="click"
              title={`Nghỉ phép hôm nay (${leaveCount})`}
              content={(
                <>
                  <NameList rows={leaveRows} render={(p) => p.text} />
                  <Button type="link" size="small" onClick={() => onGo('/hr/attendance')}>Mở Chấm công <RightOutlined /></Button>
                </>
              )}
            >
              <button type="button" className="dash-tl-foot-item">
                Nghỉ phép: <b>{leaveCount}</b> người
              </button>
            </Popover>
          ) : (
            <span className="dash-tl-foot-item is-static">Không ai nghỉ phép</span>
          )
        )}
        <span className="dash-tl-legend">
          <span><i className="is-doing" /> Đang làm</span>
          <span><i className="is-todo" /> Chờ</span>
          <span><i className="is-done" /> Xong</span>
          <span><i className="is-ot" /> OT</span>
          <span><i className="is-ot-wait" /> OT chờ duyệt / kế hoạch</span>
          <span><CameraOutlined /> ảnh</span>
          <span><CheckOutlined /> đã làm hôm nay</span>
          <span><b className="dash-tl-mark is-warn">!</b> chưa có dấu hiện trường</span>
        </span>
      </div>
    </Card>
  )
}

export default TeamTimelineCard
