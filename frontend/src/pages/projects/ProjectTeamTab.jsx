import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Button, Empty, Space, Spin, Table, Tag, Tooltip, message } from 'antd'
import {
  CalendarOutlined,
  DeleteOutlined,
  DownOutlined,
  EditOutlined,
  PlusOutlined,
  StarFilled,
  UpOutlined,
  UserAddOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { useIsMobile } from '../../hooks/useIsMobile'
import { ExportMenu, HintIcon, RowActions, StatusTag } from '../../components/ui'
import { exportStyledListExcel, openStyledListReportPrint } from '../../utils/listReportKit'
import { fetchProjectTeam } from './api/projectApi'
import { TASK_STATE_META, formatPersonDays, formatRelative } from './projectInsights'
import './projectTeam.css'

const fmt = (d, p = 'DD/MM/YYYY') => (d ? dayjs(d).format(p) : '—')

const DEFS = {
  done: 'Số ngày công người này đã làm trên lưới Phân công, từ đầu dự án tới hôm nay. Cả ngày = 1 công, ca sáng / chiều = 0,5; một ngày tối đa 1 công dù làm nhiều công việc. Dòng % dưới số = phần của người này trong tổng ngày công đã làm của cả dự án (cộng mọi người = 100%) — cho biết ai làm nhiều, không phải tiến độ.',
  upcoming: 'Ngày công đã xếp trên lưới sau hôm nay.',
  update: 'Lần gần nhất gửi ảnh hiện trường, ghi chú ngày, xác nhận đã làm hoặc sửa công việc (30 ngày).',
}

const PersonName = ({ p }) => (
  <div className="pt-name">
    <div className="pt-name-main">
      {p.is_lead && <StarFilled className="pt-lead-star" />}
      <span>{p.name}</span>
      {p.today && <Tag color="green" className="pt-chip">Hôm nay</Tag>}
    </div>
    <div className="pt-name-sub">
      {[p.employee_code, p.department].filter(Boolean).join(' · ')}
      {p.terminated && <StatusTag tone="neutral">Đã nghỉ</StatusTag>}
      {p.member_status === 'inactive' && <StatusTag tone="neutral">Ngừng tham gia</StatusTag>}
    </div>
  </div>
)

const RoleCell = ({ p }) => {
  if (p.not_in_team) {
    return (
      <Tooltip title="Có tên trên lưới Phân công / danh sách người thực hiện nhưng chưa được thêm vào nhóm dự án">
        <StatusTag tone="warning">Chưa vào nhóm</StatusTag>
      </Tooltip>
    )
  }
  return (
    <span>
      {p.is_lead ? <StatusTag tone="accent">Phụ trách dự án</StatusTag> : p.role_label}
      {p.is_lead && p.member_role_label ? <div className="pt-muted">{p.member_role_label}</div> : null}
    </span>
  )
}

/** «12 công» + dòng nhỏ «28% của dự án»; người chưa có ngày công (vd. chỉ phụ trách) ghi rõ lý do. */
const DoneCell = ({ p }) => {
  if (!p.done_days) {
    return <span className="pt-muted">{p.is_lead ? 'Chỉ phụ trách' : 'Chưa làm'}</span>
  }
  return (
    <div className="pt-done">
      <strong>{formatPersonDays(p.done_days)} công</strong>
      <div className="pt-muted">{p.share_percent}% của dự án</div>
    </div>
  )
}

const TasksCell = ({ p }) => (
  <span className="pt-tasks">
    <span>{p.tasks_open} đang mở</span>
    <span className="pt-muted"> · {p.tasks_done} xong</span>
    {p.tasks_overdue > 0 && <StatusTag tone="danger">{p.tasks_overdue} quá hạn</StatusTag>}
  </span>
)

const ScheduleCell = ({ p }) => (
  <div className="pt-schedule">
    <div><span className="pt-muted">Lần cuối</span> {fmt(p.last_work_date, 'DD/MM')}</div>
    <div><span className="pt-muted">Kế tiếp</span> {p.next_work_date ? fmt(p.next_work_date, 'DD/MM') : '—'}</div>
  </div>
)

const UpdateCell = ({ p }) =>
  p.last_update_at ? (
    <Tooltip title={`${dayjs(p.last_update_at).format('DD/MM/YYYY HH:mm')} · ${p.updates_30d} cập nhật / 30 ngày`}>
      <span>{formatRelative(p.last_update_at)}</span>
    </Tooltip>
  ) : (
    <span className="pt-muted">Chưa có</span>
  )

const PersonTasks = ({ tasks }) =>
  tasks?.length ? (
    <table className="pt-task-table">
      <thead>
        <tr>
          <th>Công việc</th>
          <th>Giai đoạn › Hạng mục</th>
          <th>Hạn</th>
          <th className="is-num">Tiến độ</th>
          <th>Tình trạng</th>
          <th className="is-num">Đã làm</th>
          <th className="is-num">Sắp tới</th>
        </tr>
      </thead>
      <tbody>
        {tasks.map((t) => (
          <tr key={t.task_id}>
            <td>{t.name}{!t.on_grid && <span className="pt-muted"> (chỉ trong danh sách người thực hiện)</span>}</td>
            <td>{[t.phase_name, t.item_name].filter(Boolean).join(' › ') || '—'}</td>
            <td>{fmt(t.due_date, 'DD/MM/YY')}</td>
            <td className="is-num">{t.progress}%</td>
            <td><StatusTag tone={TASK_STATE_META[t.state]?.tone}>{TASK_STATE_META[t.state]?.label}</StatusTag></td>
            <td className="is-num">{formatPersonDays(t.done_days)}</td>
            <td className="is-num">{formatPersonDays(t.upcoming_days)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  ) : (
    <span className="pt-muted">Chưa có công việc nào có tên người này.</span>
  )

const EXPORT_COLUMNS = [
  { key: 'stt', label: 'STT', align: 'center' },
  { key: 'name', label: 'Họ tên' },
  { key: 'code', label: 'Mã NV' },
  { key: 'role', label: 'Vai trò' },
  { key: 'done', label: 'Ngày công đã làm', align: 'right' },
  { key: 'upcoming', label: 'Sắp tới', align: 'right' },
  { key: 'share', label: '% ngày công dự án', align: 'right' },
  { key: 'tasks', label: 'Công việc (mở / xong / quá hạn)', align: 'center' },
  { key: 'last', label: 'Làm lần cuối' },
  { key: 'next', label: 'Lịch kế tiếp' },
  { key: 'update', label: 'Cập nhật gần nhất' },
]

const toExportRows = (people) =>
  people.map((p, i) => ({
    stt: i + 1,
    name: p.name,
    code: p.employee_code,
    role: p.not_in_team ? 'Chưa vào nhóm' : p.role_label,
    done: formatPersonDays(p.done_days),
    upcoming: formatPersonDays(p.upcoming_days),
    share: `${p.share_percent}%`,
    tasks: `${p.tasks_open} / ${p.tasks_done} / ${p.tasks_overdue}`,
    last: fmt(p.last_work_date),
    next: fmt(p.next_work_date),
    update: p.last_update_at ? dayjs(p.last_update_at).format('DD/MM/YYYY HH:mm') : '',
  }))

/**
 * Tab Nhân sự — ai tham gia dự án, vai trò, ngày công đã làm / sắp tới, lịch, cập nhật gần nhất.
 * Số liệu: GET /projects/:id/team/ (services/project_team.py). Sửa nhóm qua các callback của trang.
 */
const ProjectTeamTab = ({
  projectId,
  project,
  access,
  refreshToken = 0,
  onOpenMemberModal,
  onEditMember,
  onDeleteMember,
  onAddMemberFromWorkspace,
  onGoStaffing,
}) => {
  const isMobile = useIsMobile()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [expanded, setExpanded] = useState(null)

  const load = useCallback(async () => {
    if (!projectId) return
    setLoading(true)
    try {
      setData(await fetchProjectTeam(projectId))
    } catch {
      message.error('Không tải được nhân sự dự án')
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    load()
  }, [load, refreshToken])

  const people = data?.people || []
  const summary = data?.summary || {}
  const canManage = !!access?.canManageTeam

  const actionsFor = useCallback(
    (p) => [
      {
        key: 'add',
        label: 'Thêm vào nhóm',
        icon: <UserAddOutlined />,
        tone: 'success',
        hidden: !p.not_in_team || !canManage,
        onClick: () => onAddMemberFromWorkspace?.({ user_id: p.user_id, user_name: p.name, project_role: 'technician' }),
      },
      {
        key: 'edit',
        label: 'Sửa vai trò / thời gian',
        icon: <EditOutlined />,
        hidden: !p.assignment_id || !canManage,
        onClick: () => onEditMember?.({ assignment_id: p.assignment_id }),
      },
      {
        key: 'delete',
        label: 'Xóa khỏi nhóm',
        icon: <DeleteOutlined />,
        danger: true,
        confirm: 'Xóa người này khỏi nhóm dự án?',
        description: p.upcoming_days > 0 ? 'Người này còn lịch trên lưới — sẽ hỏi rút lịch trước khi xóa.' : undefined,
        hidden: !p.assignment_id || !canManage,
        onClick: () => onDeleteMember?.(p.assignment_id),
      },
    ],
    [canManage, onAddMemberFromWorkspace, onEditMember, onDeleteMember],
  )

  const exportMeta = useMemo(
    () => [
      { label: 'Dự án', value: `${project?.code || ''} — ${project?.name || ''}` },
      { label: 'Tính tới', value: fmt(data?.as_of) },
    ],
    [project, data?.as_of],
  )
  const exportKpis = [
    { label: 'Nhân sự', value: String(summary.total ?? 0) },
    { label: 'Ngày công đã làm', value: formatPersonDays(summary.done_days) },
    { label: 'Ngày công sắp tới', value: formatPersonDays(summary.upcoming_days) },
  ]
  const exportItems = [
    {
      key: 'excel',
      label: 'Excel',
      onClick: () => exportStyledListExcel({
        title: 'NHÂN SỰ DỰ ÁN',
        filenamePrefix: `NhanSu_${project?.code || projectId}`,
        metaItems: exportMeta,
        columns: EXPORT_COLUMNS,
        rows: toExportRows(people),
      }),
    },
    {
      key: 'pdf',
      label: 'PDF',
      onClick: () => openStyledListReportPrint({
        title: 'NHÂN SỰ DỰ ÁN', metaItems: exportMeta, kpis: exportKpis,
        columns: EXPORT_COLUMNS, rows: toExportRows(people), mode: 'pdf',
      }),
    },
  ]

  const columns = [
    { title: 'Nhân sự', key: 'name', width: 220, render: (_, p) => <PersonName p={p} /> },
    { title: 'Vai trò', key: 'role', width: 140, render: (_, p) => <RoleCell p={p} /> },
    {
      title: <span>Đã làm <HintIcon text={DEFS.done} /></span>,
      key: 'done', width: 120, align: 'right',
      sorter: (a, b) => a.done_days - b.done_days,
      render: (_, p) => <DoneCell p={p} />,
    },
    {
      title: <span>Sắp tới <HintIcon text={DEFS.upcoming} /></span>,
      key: 'upcoming', width: 90, align: 'right',
      render: (_, p) => (p.upcoming_days ? `${formatPersonDays(p.upcoming_days)} công` : <span className="pt-muted">—</span>),
    },
    { title: 'Lịch', key: 'schedule', width: 120, render: (_, p) => <ScheduleCell p={p} /> },
    { title: 'Công việc', key: 'tasks', width: 190, render: (_, p) => <TasksCell p={p} /> },
    {
      title: <span>Cập nhật gần nhất <HintIcon text={DEFS.update} /></span>,
      key: 'update', width: 130,
      render: (_, p) => <UpdateCell p={p} />,
    },
    {
      title: '', key: 'actions', width: 90, fixed: 'right',
      render: (_, p) => <RowActions actions={actionsFor(p)} />,
    },
  ]

  return (
    <div className={`pt${isMobile ? ' is-mobile' : ''}`}>
      <div className="pt-toolbar">
        <div className="pt-summary">
          <span><strong>{summary.total ?? 0}</strong> người</span>
          <span><strong>{formatPersonDays(summary.done_days)}</strong> ngày công đã làm</span>
          <span><strong>{formatPersonDays(summary.upcoming_days)}</strong> đã xếp sắp tới</span>
          <span><strong>{summary.today ?? 0}</strong> tại công trình hôm nay</span>
        </div>
        <Space wrap size={6}>
          {onGoStaffing && (
            <Button icon={<CalendarOutlined />} onClick={onGoStaffing}>Lưới phân công</Button>
          )}
          <ExportMenu items={exportItems} disabled={!people.length} />
          {canManage && (
            <Button type="primary" icon={<PlusOutlined />} onClick={onOpenMemberModal}>
              Thêm thành viên
            </Button>
          )}
        </Space>
      </div>

      {data && !summary.has_lead && (
        <Alert
          type="warning" showIcon className="pt-alert"
          message="Dự án chưa có người Phụ trách"
          description="Chọn Phụ trách dự án trong form Sửa dự án — người này nhận việc qua Bảng công việc / Telegram và cập nhật tiến độ."
        />
      )}
      {summary.not_in_team > 0 && canManage && (
        <Alert
          type="info" showIcon className="pt-alert"
          message={`${summary.not_in_team} người có lịch hoặc được giao việc nhưng chưa vào nhóm dự án`}
          description="Bấm «Thêm vào nhóm» trên dòng của họ để ghi vai trò. Ngày công của họ vẫn được tính."
        />
      )}

      <Spin spinning={loading}>
        {isMobile ? (
          <div className="pt-cards">
            {!people.length && !loading && <Empty description="Chưa có nhân sự" />}
            {people.map((p) => {
              const open = expanded === p.user_id
              return (
                <div key={p.user_id} className={`pt-card${p.not_in_team ? ' is-outside' : ''}`}>
                  <div className="pt-card-top">
                    <PersonName p={p} />
                    <RowActions actions={actionsFor(p)} max={1} />
                  </div>
                  <div className="pt-card-role"><RoleCell p={p} /></div>
                  <div className="pt-card-metrics">
                    <span>
                      Đã làm <strong>{formatPersonDays(p.done_days)} công</strong>
                      {p.done_days > 0 && <span className="pt-muted"> · {p.share_percent}% của dự án</span>}
                    </span>
                    <span>Sắp tới <strong>{formatPersonDays(p.upcoming_days)}</strong></span>
                  </div>
                  <div className="pt-card-metrics">
                    <TasksCell p={p} />
                  </div>
                  <div className="pt-card-metrics pt-muted">
                    <span>Kế tiếp {p.next_work_date ? fmt(p.next_work_date, 'DD/MM') : '—'}</span>
                    <span>Cập nhật {p.last_update_at ? formatRelative(p.last_update_at) : '—'}</span>
                  </div>
                  {p.tasks?.length > 0 && (
                    <button type="button" className="pt-expand" onClick={() => setExpanded(open ? null : p.user_id)}>
                      {open ? <UpOutlined /> : <DownOutlined />} {open ? 'Ẩn công việc' : `Xem ${p.tasks.length} công việc`}
                    </button>
                  )}
                  {open && (
                    <ul className="pt-card-tasks">
                      {p.tasks.map((t) => (
                        <li key={t.task_id}>
                          <div>{t.name}</div>
                          <div className="pt-muted">
                            Hạn {fmt(t.due_date, 'DD/MM')} · {t.progress}% · đã làm {formatPersonDays(t.done_days)} công
                          </div>
                          <StatusTag tone={TASK_STATE_META[t.state]?.tone}>{TASK_STATE_META[t.state]?.label}</StatusTag>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )
            })}
            {canManage && (
              <button type="button" className="mpm-fab" onClick={onOpenMemberModal}>
                <PlusOutlined />
                <span>Thêm thành viên</span>
              </button>
            )}
          </div>
        ) : (
          <Table
            className="project-data-table pt-table"
            rowKey="user_id"
            size="small"
            columns={columns}
            dataSource={people}
            scroll={{ x: 1100 }}
            pagination={people.length > 30 ? { pageSize: 30 } : false}
            rowClassName={(p) => (p.not_in_team ? 'pt-row-outside' : p.terminated || p.member_status === 'inactive' ? 'pt-row-muted' : '')}
            locale={{ emptyText: <Empty description="Chưa có nhân sự — thêm thành viên hoặc xếp người trên lưới Phân công" /> }}
            expandable={{
              expandedRowRender: (p) => <PersonTasks tasks={p.tasks} />,
              rowExpandable: (p) => p.tasks?.length > 0,
            }}
          />
        )}
      </Spin>
    </div>
  )
}

export default ProjectTeamTab
