import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Space,
  Table,
  Tag,
  Spin,
  message,
  Modal,
  Popconfirm,
  Tooltip,
  DatePicker,
  Empty,
  Dropdown,
} from 'antd'
import { useIsMobile } from '../../hooks/useIsMobile'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  FilePdfOutlined,
  UserAddOutlined,
  DownOutlined,
  UpOutlined,
  MoreOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { PROJECT_ROLE_OPTIONS, getOptionLabel } from './constants'
import { fetchProjectPersonnelContribution } from './api/projectApi'
import { buildPersonnelContributionLocal, mergeApiPersonnelMetadata } from './buildPersonnelContributionLocal'
import { openPersonnelReportPrintWindow, buildPersonnelReportHtml } from './report/projectPersonnelReportHtml'
import { loadLogoHTML } from '../../utils/reportLogo'
import {
  formatActualDays,
  formatDaysWithUnit,
  formatPersonDays,
  readActualDays,
  readSummaryActualDays,
  formatWeightedContribution,
  PARTICIPATION_PERCENT_TOOLTIP,
  PERSONNEL_DAY_LABELS,
  PERSONNEL_DAY_TOOLTIPS,
} from './personnelEffort'
import { formatWorkDatesShort } from './staffing/staffingUtils'
import './projectTeam.css'

const fmtDate = (d) => (d ? dayjs(d).format('DD/MM/YYYY') : '—')
const fmtDateTime = (d) => (d ? dayjs(d).format('DD/MM/YYYY HH:mm') : '—')

const canEditParticipationDates = (record, access) =>
  Boolean(
    record.assignment_id &&
      !record.workspace_only &&
      access?.canManageTeam &&
      !(record.tasks_count > 0),
  )

const ParticipationDateCell = ({ value, record, field, access, onUpdateParticipationDates }) => {
  if (!canEditParticipationDates(record, access) || !onUpdateParticipationDates) {
    return fmtDate(value)
  }

  return (
    <DatePicker
      size="small"
      format="DD/MM/YYYY"
      allowClear
      value={value ? dayjs(value) : null}
      placeholder="—"
      style={{ width: '100%' }}
      onChange={(date) => {
        onUpdateParticipationDates(record.assignment_id, {
          [field]: date ? date.format('YYYY-MM-DD') : null,
        })
      }}
    />
  )
}

const roleSourceTag = (source, workspaceOnly) => {
  if (source === 'project_manager') return <Tag color="gold">QL dự án</Tag>
  if (workspaceOnly) return <Tag color="orange">Chỉ bảng tiến độ</Tag>
  if (source === 'registered') return <Tag color="blue">Nhóm dự án</Tag>
  return null
}

const TaskDetailTable = ({ tasks }) => (
  <table className="project-team-detail-table">
    <thead>
      <tr>
        <th>Giai đoạn</th>
        <th>Hạng mục</th>
        <th>Công việc</th>
        <th>Bắt đầu</th>
        <th>Kết thúc</th>
        <th>Ngày tham gia</th>
        <th>{PERSONNEL_DAY_LABELS.staffingPersonDays}</th>
        <th>{PERSONNEL_DAY_LABELS.taskWorkDays}</th>
        <th>TT%</th>
        <th>Trạng thái</th>
      </tr>
    </thead>
    <tbody>
      {tasks.map((t) => (
        <tr key={t.task_id}>
          <td>{t.phase_name || '—'}</td>
          <td>{t.item_name || '—'}</td>
          <td>{t.task_name}</td>
          <td>{fmtDate(t.start_date)}</td>
          <td>{fmtDate(t.completed_date || t.due_date)}</td>
          <td>
            {t.staffing_source === 'daily' && t.work_dates?.length ? (
              <Tooltip title={t.work_dates.map((d) => dayjs(d).format('DD/MM/YYYY')).join(', ')}>
                {formatWorkDatesShort(t.work_dates)}
              </Tooltip>
            ) : (
              '—'
            )}
          </td>
          <td>
            {t.staffing_source === 'daily'
              ? formatPersonDays(t.planned_days)
              : '—'}
          </td>
          <td>{formatActualDays(t.actual_days ?? readActualDays(t))}</td>
          <td>{t.progress_percent}%</td>
          <td>{t.status}</td>
        </tr>
      ))}
    </tbody>
  </table>
)

const ProjectTeamTab = ({
  projectId,
  project,
  access,
  refreshToken = 0,
  assignments = [],
  tasks = [],
  users = [],
  onOpenMemberModal,
  onEditMember,
  onDeleteMember,
  onAddMemberFromWorkspace,
  onUpdateParticipationDates,
  staffingPlan = null,
  wbsTree = null,
}) => {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [usingLocalFallback, setUsingLocalFallback] = useState(false)

  const loadData = useCallback(async () => {
    if (!projectId) return
    setLoading(true)
    setUsingLocalFallback(false)

    try {
      const local = buildPersonnelContributionLocal({
        project,
        assignments,
        tasks,
        users,
        staffingPlan,
        wbsTree,
      })

      try {
        const apiResult = await fetchProjectPersonnelContribution(projectId)
        if (apiResult?.personnel?.length) {
          const staffingHasDaily = (staffingPlan?.tasks || []).some(
            (t) =>
              t.staffing_summary?.staffing_mode === 'daily' ||
              (t.days || []).some((d) => (d.user_ids || []).length),
          )
          const apiHasDaily = apiResult.personnel.some((p) =>
            (p.tasks || []).some((t) => t.staffing_source === 'daily'),
          )

          if (staffingHasDaily && !apiHasDaily) {
            setData(local)
            setUsingLocalFallback(true)
          } else {
            setData(mergeApiPersonnelMetadata(local, apiResult))
          }
          return
        }
      } catch (err) {
        console.warn('[ProjectTeamTab] API failed, using staffing-based local calc', err)
      }

      setData(local)
      setUsingLocalFallback(true)
      if (!local.personnel?.length) {
        message.info('Chưa có nhân sự được giao trên bảng tiến độ hoặc nhóm dự án')
      }
    } finally {
      setLoading(false)
    }
  }, [projectId, project, assignments, tasks, users, staffingPlan, wbsTree])

  useEffect(() => {
    loadData()
  }, [loadData, refreshToken])

  const handleExportPdf = async () => {
    if (!data) return
    setExporting(true)
    try {
      const logoHtml = await loadLogoHTML()
      const html = buildPersonnelReportHtml({ ...data, project }, { logoHtml })
      openPersonnelReportPrintWindow(html)
      message.success('Đang mở báo cáo PDF nhân sự...')
    } catch (err) {
      message.error('Lỗi khi xuất PDF nhân sự')
      console.error(err)
    } finally {
      setExporting(false)
    }
  }

  const isMobile = useIsMobile()
  const [expandedUserId, setExpandedUserId] = useState(null)
  const summary = data?.summary
  const personnel = data?.personnel || []

  // Ngày cuối còn trên lưới phân công (từ hôm nay) theo từng người
  const scheduledUntil = useMemo(() => {
    const today = dayjs().format('YYYY-MM-DD')
    const map = {}
    ;(staffingPlan?.tasks || []).forEach((t) => {
      ;(t.days || []).forEach((d) => {
        if (!d.work_date || d.work_date < today) return
        const people = Array.isArray(d.assignments) && d.assignments.length
          ? d.assignments.map((a) => a.user_id ?? a.id)
          : d.user_ids || []
        people.forEach((uid) => {
          if (uid != null && (!map[uid] || map[uid] < d.work_date)) map[uid] = d.work_date
        })
      })
    })
    return map
  }, [staffingPlan])

  const columns = [
    {
      title: 'Họ tên',
      dataIndex: 'name',
      key: 'name',
      width: 160,
      render: (name, record) => (
        <Space direction="vertical" size={0}>
          <span>{name}</span>
          <Space size={4} wrap>
            {roleSourceTag(record.role_source, record.workspace_only)}
            {record.assignment_status === 'inactive' || record.status === 'inactive' ? (
              <Tag color="default">Đã rời / nghỉ việc</Tag>
            ) : null}
          </Space>
        </Space>
      ),
    },
    {
      title: (
        <Tooltip title="Ngày cuối người này còn trên lưới phân công của dự án, tính từ hôm nay">
          Còn lịch tới
        </Tooltip>
      ),
      key: 'scheduled_until',
      width: 110,
      render: (_, record) =>
        scheduledUntil[record.user_id] ? fmtDate(scheduledUntil[record.user_id]) : '—',
    },
    {
      title: 'Vai trò',
      dataIndex: 'project_role',
      key: 'role',
      width: 120,
      render: (r, record) => record.project_role_label || getOptionLabel(PROJECT_ROLE_OPTIONS, r),
    },
    {
      title: (
        <Tooltip title="Tự cập nhật từ ngày Bắt đầu / Kết thúc các CV trên bảng tiến độ (sớm nhất → muộn nhất)">
          Tham gia từ
        </Tooltip>
      ),
      dataIndex: 'participation_from',
      key: 'from',
      width: 130,
      render: (v, record) => {
        const display = v || (!record.workspace_only ? record.project_joined_at : null)
        if (!canEditParticipationDates(record, access)) {
          return fmtDate(display)
        }
        return (
          <ParticipationDateCell
            value={v || null}
            record={record}
            field="participation_from"
            access={access}
            onUpdateParticipationDates={onUpdateParticipationDates}
          />
        )
      },
    },
    {
      title: (
        <Tooltip title="Tự cập nhật từ ngày Bắt đầu / Kết thúc các CV trên bảng tiến độ (sớm nhất → muộn nhất)">
          Đến
        </Tooltip>
      ),
      dataIndex: 'participation_to',
      key: 'to',
      width: 130,
      render: (v, record) => {
        if (!canEditParticipationDates(record, access)) {
          return fmtDate(v)
        }
        return (
          <ParticipationDateCell
            value={v}
            record={record}
            field="participation_to"
            access={access}
            onUpdateParticipationDates={onUpdateParticipationDates}
          />
        )
      },
    },
    {
      title: (
        <Tooltip title="Công việc hoàn thành / tổng công việc được giao trên bảng tiến độ">
          CV
        </Tooltip>
      ),
      key: 'tasks',
      width: 70,
      align: 'center',
      render: (_, r) => `${r.tasks_completed}/${r.tasks_count}`,
    },
    {
      title: (
        <Tooltip title={PERSONNEL_DAY_TOOLTIPS.staffingPersonDays}>
          {PERSONNEL_DAY_LABELS.staffingPersonDays}
        </Tooltip>
      ),
      key: 'person_days',
      width: 88,
      align: 'right',
      render: (_, r) => formatPersonDays(r.person_days),
    },
    {
      title: (
        <Tooltip title={PERSONNEL_DAY_TOOLTIPS.taskWorkDays}>
          {PERSONNEL_DAY_LABELS.taskWorkDays}
        </Tooltip>
      ),
      key: 'actual',
      width: 80,
      align: 'right',
      render: (_, r) => formatActualDays(r.actual_days ?? readActualDays(r)),
    },
    {
      title: (
        <Tooltip title={PARTICIPATION_PERCENT_TOOLTIP}>
          % Tham Gia
        </Tooltip>
      ),
      dataIndex: 'weighted_contribution',
      key: 'weight',
      width: 90,
      align: 'right',
      render: (value) => formatWeightedContribution(value),
    },
    {
      title: '',
      key: 'actions',
      width: 100,
      render: (_, record) => (
        <Space size={0}>
          {record.workspace_only && access?.canManageTeam && onAddMemberFromWorkspace && (
            <Button
              type="text"
              size="small"
              icon={<UserAddOutlined />}
              title="Thêm vào nhóm dự án"
              onClick={() => onAddMemberFromWorkspace(record)}
            />
          )}
          {record.assignment_id && access?.canManageTeam && (
            <>
              <Button
                type="text"
                size="small"
                icon={<EditOutlined />}
                onClick={() => onEditMember(record)}
              />
              <Popconfirm
                title="Xóa thành viên khỏi nhóm dự án?"
                onConfirm={() => onDeleteMember(record.assignment_id)}
              >
                <Button type="text" size="small" danger icon={<DeleteOutlined />} />
              </Popconfirm>
            </>
          )}
        </Space>
      ),
    },
  ]

  const mobileOverflowItems = [
    {
      key: 'pdf',
      icon: <FilePdfOutlined />,
      label: 'PDF Nhân sự',
      onClick: handleExportPdf,
    },
    ...(access?.canManageTeam
      ? [{
          key: 'add',
          icon: <PlusOutlined />,
          label: 'Thêm thành viên',
          onClick: onOpenMemberModal,
        }]
      : []),
  ]

  return (
    <div className={`project-team-tab${isMobile ? ' project-team-tab--mobile' : ''}`}>
      {!isMobile && usingLocalFallback && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message="Ngày công và phân bổ theo nhân sự được tính từ Tab Phân công (nhân công)"
          description="Số liệu cập nhật sau mỗi lần lưu lịch phân công theo ngày trên Tab Phân công."
        />
      )}
      {!isMobile && summary?.workspace_only_count > 0 && access?.canManageTeam && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message={`${summary.workspace_only_count} nhân sự chỉ được giao trên bảng tiến độ — chưa có trong nhóm dự án.`}
        />
      )}

      {isMobile ? (
        <div className="project-team-compact-bar">
          <div className="project-team-compact-bar__stats">
            <span className="project-team-compact-bar__pct">
              {summary?.total_personnel ?? personnel.length} NS
            </span>
            {summary && (
              <>
                <span className="project-team-compact-bar__sep">·</span>
                <Tooltip title={PERSONNEL_DAY_TOOLTIPS.projectActualDays}>
                  <span>
                    HT {formatDaysWithUnit(readSummaryActualDays(summary), { actual: true })}
                  </span>
                </Tooltip>
                {(summary.total_person_days > 0 || summary.tasks_with_daily_staffing > 0) && (
                  <>
                    <span className="project-team-compact-bar__sep">·</span>
                    <span>NC {summary.total_person_days}</span>
                  </>
                )}
                {summary.peak_headcount != null && (
                  <>
                    <span className="project-team-compact-bar__sep">·</span>
                    <span>
                      Đỉnh {summary.peak_headcount}
                      {summary.peak_date ? ` (${dayjs(summary.peak_date).format('DD/MM')})` : ''}
                    </span>
                  </>
                )}
              </>
            )}
          </div>
          <div className="project-team-compact-bar__actions">
            <Button
              type="text"
              size="small"
              icon={<FilePdfOutlined />}
              loading={exporting}
              onClick={handleExportPdf}
              aria-label="PDF Nhân sự"
            />
            <Dropdown menu={{ items: mobileOverflowItems }} trigger={['click']} placement="bottomRight">
              <Button type="text" size="small" icon={<MoreOutlined />} aria-label="Thêm tùy chọn" />
            </Dropdown>
          </div>
        </div>
      ) : (
        <div className="project-team-toolbar">
          <Space wrap size={8}>
            {summary && (
              <>
                <Tag>Tổng: {summary.total_personnel} NS</Tag>
                <Tooltip title={PERSONNEL_DAY_TOOLTIPS.projectActualDays}>
                  <Tag>
                    {PERSONNEL_DAY_LABELS.projectActualDays}:{' '}
                    {formatDaysWithUnit(readSummaryActualDays(summary), { actual: true })}
                  </Tag>
                </Tooltip>
                {(summary.total_person_days > 0 || summary.tasks_with_daily_staffing > 0) && (
                  <>
                    <Tooltip title="Tổng ngày công theo lịch phân công ngày">
                      <Tag>Ngày công: {summary.total_person_days} ngày</Tag>
                    </Tooltip>
                    {summary.peak_headcount != null && (
                      <Tooltip title="Đỉnh nhân sự trên dự án theo lịch phân công">
                        <Tag>
                          Đỉnh NS: {summary.peak_headcount}
                          {summary.peak_date ? ` (${dayjs(summary.peak_date).format('DD/MM')})` : ''}
                        </Tag>
                      </Tooltip>
                    )}
                  </>
                )}
              </>
            )}
          </Space>
          <Space wrap>
            <Button icon={<FilePdfOutlined />} loading={exporting} onClick={handleExportPdf}>
              PDF Nhân sự
            </Button>
            {access?.canManageTeam && (
              <Button type="primary" icon={<PlusOutlined />} onClick={onOpenMemberModal}>
                Thêm thành viên
              </Button>
            )}
          </Space>
        </div>
      )}

      {isMobile && summary?.workspace_only_count > 0 && access?.canManageTeam && (
        <div className="project-team-compact-note">
          {summary.workspace_only_count} NS chưa có trong nhóm dự án
        </div>
      )}

      <Spin spinning={loading}>
        {isMobile ? (
          <div className="project-team-mobile-list">
            {!personnel.length ? (
              <Empty description="Chưa có nhân sự">
                {access?.canManageTeam && (
                  <Button type="primary" icon={<PlusOutlined />} onClick={onOpenMemberModal}>
                    Thêm thành viên
                  </Button>
                )}
              </Empty>
            ) : (
              personnel.map((record) => {
                const expanded = expandedUserId === record.user_id
                const personDays = formatPersonDays(record.planned_days ?? record.total_person_days)
                const actualDays = formatActualDays(record.actual_days ?? readActualDays(record))
                const contribution = formatWeightedContribution(record.participation_percent)
                const roleLabel =
                  record.project_role_label ||
                  getOptionLabel(PROJECT_ROLE_OPTIONS, record.project_role)
                const cardMenuItems = [
                  ...(record.workspace_only && access?.canManageTeam
                    ? [{
                        key: 'add-group',
                        icon: <UserAddOutlined />,
                        label: 'Thêm vào nhóm',
                        onClick: () => onAddMemberFromWorkspace(record),
                      }]
                    : []),
                  ...(record.assignment_id && access?.canManageTeam
                    ? [
                        {
                          key: 'edit',
                          icon: <EditOutlined />,
                          label: 'Sửa',
                          onClick: () => onEditMember(record),
                        },
                        {
                          key: 'delete',
                          icon: <DeleteOutlined />,
                          label: 'Xóa',
                          danger: true,
                          onClick: () => {
                            Modal.confirm({
                              title: 'Xóa thành viên khỏi nhóm dự án?',
                              okText: 'Xóa',
                              okType: 'danger',
                              cancelText: 'Hủy',
                              onOk: () => onDeleteMember(record.assignment_id),
                            })
                          },
                        },
                      ]
                    : []),
                ]
                return (
                  <div
                    key={record.user_id}
                    className={`project-team-mobile-card${record.workspace_only ? ' is-workspace-only' : ''}`}
                  >
                    <div className="project-team-mobile-card__top">
                      <div className="project-team-mobile-card__main">
                        <div className="project-team-mobile-card__name">{record.name}</div>
                        <div className="project-team-mobile-card__meta">
                          <span>{roleLabel}</span>
                          {roleSourceTag(record.role_source, record.workspace_only)}
                          <span>{record.tasks_count || 0} CV</span>
                        </div>
                        <div className="project-team-mobile-card__metrics">
                          <span>NC <strong>{personDays}</strong></span>
                          <span>CV <strong>{actualDays}</strong></span>
                          <Tooltip title={PARTICIPATION_PERCENT_TOOLTIP}>
                            <span>%TG <strong>{contribution}%</strong></span>
                          </Tooltip>
                          <span className="project-team-mobile-card__dates">
                            {fmtDate(record.participation_from || record.project_joined_at)}
                            {' → '}
                            {fmtDate(record.participation_to)}
                          </span>
                        </div>
                      </div>
                      {cardMenuItems.length > 0 && (
                        <Dropdown menu={{ items: cardMenuItems }} trigger={['click']} placement="bottomRight">
                          <Button type="text" size="small" icon={<MoreOutlined />} aria-label="Thao tác" />
                        </Dropdown>
                      )}
                    </div>
                    {!!record.tasks?.length && (
                      <button
                        type="button"
                        className="project-team-mobile-card__expand"
                        onClick={() =>
                          setExpandedUserId(expanded ? null : record.user_id)
                        }
                      >
                        {expanded ? <UpOutlined /> : <DownOutlined />}
                        {expanded ? 'Ẩn CV' : `Xem ${record.tasks_count} CV`}
                      </button>
                    )}
                    {expanded && (
                      <div className="project-team-mobile-card__tasks">
                        {(record.tasks || []).map((t) => (
                          <div key={t.task_id} className="project-team-mobile-task">
                            <div className="project-team-mobile-task__name">{t.task_name}</div>
                            <div className="project-team-mobile-task__meta">
                              {[t.phase_name, t.item_name].filter(Boolean).join(' · ') || '—'}
                              {' · '}
                              {fmtDate(t.start_date)} → {fmtDate(t.completed_date || t.due_date)}
                              {' · '}
                              {t.progress_percent ?? 0}%
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })
            )}
            {access?.canManageTeam && (
              <button type="button" className="mpm-fab" onClick={onOpenMemberModal}>
                <PlusOutlined />
                <span>Thêm thành viên</span>
              </button>
            )}
          </div>
        ) : (
          <Table
            className="project-data-table project-team-table"
            rowKey="user_id"
            columns={columns}
            dataSource={personnel}
            pagination={personnel.length > 20 ? { pageSize: 20 } : false}
            size="small"
            bordered
            expandable={{
              expandedRowRender: (record) =>
                record.tasks?.length ? (
                  <div className="project-team-expand">
                    <div className="project-team-expand-title">
                      Chi tiết WBS — {record.name}
                      <span className="project-team-expand-meta">
                        Tham gia: {fmtDateTime(record.project_joined_at)}
                      </span>
                    </div>
                    {record.phases?.length > 0 && (
                      <div className="project-team-phase-chips">
                        {record.phases.map((ph) => (
                          <Tag key={ph.phase_id || ph.phase_name}>
                            {ph.phase_name}: {ph.tasks_count} CV
                          </Tag>
                        ))}
                      </div>
                    )}
                    <TaskDetailTable tasks={record.tasks} />
                  </div>
                ) : (
                  <span style={{ color: '#666' }}>Chưa được giao công việc trên bảng tiến độ.</span>
                ),
              rowExpandable: (record) => record.tasks_count > 0,
            }}
          />
        )}
      </Spin>
    </div>
  )
}

export default ProjectTeamTab
