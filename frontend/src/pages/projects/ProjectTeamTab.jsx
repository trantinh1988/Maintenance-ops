import { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Space,
  Table,
  Tag,
  Spin,
  message,
  Popconfirm,
  Tooltip,
  DatePicker,
} from 'antd'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  FilePdfOutlined,
  UserAddOutlined,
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

  const summary = data?.summary
  const personnel = data?.personnel || []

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

  return (
    <div className="project-team-tab">
      {usingLocalFallback && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message="Ngày công và phân bổ theo nhân sự được tính từ Tab Phân công (nhân công)"
          description="Số liệu cập nhật sau mỗi lần lưu lịch phân công theo ngày trên Tab Phân công."
        />
      )}
      {summary?.workspace_only_count > 0 && access?.canManageTeam && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message={`${summary.workspace_only_count} nhân sự chỉ được giao trên bảng tiến độ — chưa có trong nhóm dự án.`}
        />
      )}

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

      <Spin spinning={loading}>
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
      </Spin>
    </div>
  )
}

export default ProjectTeamTab
