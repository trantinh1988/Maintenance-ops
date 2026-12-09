import { useMemo } from 'react'
import { Alert, Button, Descriptions, Drawer, Modal, Space, Table, Tag, Tooltip, Typography, message } from 'antd'
import StepProgress from '../../../components/workQueue/StepProgress'
import WorkProgressLine from './WorkProgressLine'
import {
  CheckOutlined,
  EditOutlined,
  LinkOutlined,
  PlayCircleOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { useNavigate } from 'react-router-dom'
import api from '../../../utils/api'
import SourceTaskStrip from '../../tasks/SourceTaskStrip'
import CompletionInfo from '../../../components/workCompletion/CompletionInfo'
import PlanBaselineInfo from '../../../components/workCompletion/PlanBaselineInfo'
import { ExportMenu, StatusTag } from '../../../components/ui'
import { workStatusTagColor } from '../../../constants/statusTones'
import {
  canAdvanceConstructionStatus,
  canMutateConstructionWork,
  collectEmployeeNames,
  getAssignedStaffingDates,
  getConstructionDueInfo,
  getConstructionStatusAdvanceMeta,
  getConstructionStatusLabel,
  getConstructionTimelineTooltip,
  CONSTRUCTION_STEPS,
  constructionStep,
} from '../../../utils/constructionWorkDisplayUtils'
import { canOpenProjectDocument, openProjectDocument } from '../../../utils/documentUrl'
import { formatStaffingLaborStats } from '../../assignments/staffingUtils'
import DailyLaborDetailPanel from '../../assignments/components/DailyLaborDetailPanel'
import { shiftsOverlap, useStaffingBusy } from '../../assignments/useStaffingBusy'
import { useModulePermission } from '../../../hooks/useModulePermission'
import { isProjectManagerRole } from '../../../utils/permissions'

const { Text } = Typography

const DATE_TIME_FMT = 'DD/MM/YYYY HH:mm'
const formatDateTime = (value) =>
  value && dayjs(value).isValid() ? dayjs(value).format(DATE_TIME_FMT) : null

/** (userId, ngày, ca) đã xếp trên lưới của hạng mục, từ hôm nay */
function futureStaffingCells(work) {
  const today = dayjs().format('YYYY-MM-DD')
  const cells = []
  ;(work?.daily_staffing?.days || []).forEach((day) => {
    const date = day.work_date && dayjs(day.work_date).format('YYYY-MM-DD')
    if (!date || date < today) return
    const people = Array.isArray(day.assignments) && day.assignments.length
      ? day.assignments.map((a) => ({ uid: a.user_id ?? a.user ?? a.id, shift: a.shift, name: a.user_name || a.name }))
      : (day.user_ids || []).map((uid) => ({ uid, shift: 'full' }))
    people.forEach((p) => p.uid != null && cells.push({ ...p, date }))
  })
  return cells
}

const ConstructionWorkViewModal = ({
  open,
  viewingWork,
  users,
  files = [],
  filesLoading = false,
  onClose,
  onEdit,
  onAdvance,
  onConvertToWarranty,
  onPrint,
  onExportExcel,
  onExportPDF,
  isMobile = false,
  isProjectManager = false,
}) => {
  const navigate = useNavigate()
  const { canEdit, canDelete, user } = useModulePermission('assignments_construction')
  const isPm = isProjectManager || isProjectManagerRole(user)
  const work = viewingWork
  const canShowEdit = canMutateConstructionWork(work, { canEdit, canDelete, isProjectManager: isPm })
  const advanceMeta = work ? getConstructionStatusAdvanceMeta(work.status) : null
  const canAdvance = canAdvanceConstructionStatus(work, { canEdit }) && Boolean(advanceMeta)
  const canWarranty = canShowEdit && work?.status === 'completed' && !work?.converted_to_warranty

  const employeeNames = work ? collectEmployeeNames(work, users) : []
  const poolSize = employeeNames.length || (work?.employee ? 1 : 0)
  const labor = work
    ? formatStaffingLaborStats(work.daily_staffing, {
        startDate: work.start_date,
        endDate: work.end_date,
        poolSize,
      })
    : null
  const due = getConstructionDueInfo(work)
  const step = work ? constructionStep(work) : 0
  const isOpenWork = work && ['pending', 'in_progress'].includes(work.status)

  // Trùng lịch các ngày sắp tới của chính hạng mục này (bỏ chính nó khi tra)
  const cells = useMemo(() => (isOpenWork ? futureStaffingCells(work) : []), [work, isOpenWork])
  const busy = useStaffingBusy({
    userIds: cells.map((c) => c.uid),
    startDate: cells[0]?.date,
    endDate: cells.reduce((max, c) => (c.date > max ? c.date : max), cells[0]?.date || ''),
    exclude: work?.id ? { kind: 'construction', id: work.id } : null,
    enabled: open && cells.length > 0,
  })
  const clashes = useMemo(
    () => cells
      .map((c) => ({ ...c, jobs: (busy[`${c.uid}|${c.date}`] || []).filter((j) => shiftsOverlap(c.shift, j.shift)) }))
      .filter((c) => c.jobs.length),
    [cells, busy],
  )

  const nameOf = (uid, fallback) =>
    fallback || users?.find((u) => Number(u.id) === Number(uid))?.full_name || `#${uid}`

  const warnings = []
  if (isOpenWork && due?.kind === 'overdue') {
    warnings.push({ type: 'error', text: `Đã quá thời gian kết thúc ${due.days} ngày nhưng chưa hoàn thành. Cập nhật trạng thái hoặc gia hạn.` })
  }
  if (due?.kind === 'late_start') {
    warnings.push({ type: 'warning', text: `Đã qua thời gian bắt đầu ${due.days} ngày nhưng vẫn "Chờ thực hiện".` })
  }
  if (isOpenWork && !work?.end_date) {
    warnings.push({ type: 'info', text: 'Chưa có thời gian kết thúc — không tính được quá hạn / sắp hết hạn.' })
  }
  if (isOpenWork && getAssignedStaffingDates(work?.daily_staffing).length === 0) {
    warnings.push({ type: 'warning', text: 'Chưa phân công nhân sự theo ngày — sẽ không hiện ở Lịch công tác, Bảng công việc, Telegram.' })
  }

  const runAdvance = () => (advanceMeta?.opensDialog
    ? onAdvance?.(work)
    : Modal.confirm({
      title: advanceMeta.title,
      content: advanceMeta.description,
      okText: advanceMeta.okText,
      cancelText: 'Hủy',
      onOk: () => onAdvance?.(work),
    }))
  const advanceLabel = advanceMeta?.okText === 'Đang làm' ? 'Bắt đầu thực hiện' : 'Xác nhận hoàn thành'
  const exportMenu = (
    <ExportMenu
      items={[
        { key: 'excel', label: 'Xuất Excel', onClick: onExportExcel },
        { key: 'pdf', label: 'Xuất PDF', onClick: onExportPDF },
        { key: 'print', label: 'In', onClick: onPrint },
      ]}
    />
  )
  // Mobile = cùng kiểu chi tiết Sự cố (2026-11-19): «Sửa» + «Xuất» ở góc trên, chân chỉ một nút chính theo bước —
  // chưa có người trên lưới → Phân công (mở form), có người → Bắt đầu / Xác nhận hoàn thành, đã xong → Chuyển BH.
  const needsStaff = canShowEdit && isOpenWork && getAssignedStaffingDates(work?.daily_staffing).length === 0
  const bigButton = { type: 'primary', block: true, size: 'large' }
  const mobileFooter = !work ? null : needsStaff ? (
    <Button {...bigButton} icon={<TeamOutlined />} onClick={() => onEdit?.(work)}>Phân công</Button>
  ) : canAdvance ? (
    <Button {...bigButton} icon={work.status === 'pending' ? <PlayCircleOutlined /> : <CheckOutlined />} onClick={runAdvance}>
      {advanceLabel}
    </Button>
  ) : canWarranty ? (
    <Button {...bigButton} icon={<SafetyCertificateOutlined />} onClick={() => onConvertToWarranty?.(work)}>
      Chuyển bảo hành
    </Button>
  ) : null

  return (
    <Drawer
      className={`construction-work-detail-drawer${isMobile ? ' project-mobile-form-drawer' : ''}`}
      title="Chi tiết Công việc Thi công"
      open={open}
      onClose={onClose}
      destroyOnClose
      placement={isMobile ? 'bottom' : 'right'}
      height={isMobile ? '94%' : undefined}
      width={isMobile ? '100%' : 'min(760px, 96vw)'}
      extra={isMobile ? (
        work ? (
          <Space size={6}>
            {canShowEdit && (
              <Button size="small" icon={<EditOutlined />} onClick={() => onEdit?.(work)}>Sửa</Button>
            )}
            {exportMenu}
          </Space>
        ) : null
      ) : (
        canShowEdit && work ? (
          <Button icon={<EditOutlined />} onClick={() => onEdit?.(work)}>Sửa</Button>
        ) : null
      )}
      footer={isMobile ? mobileFooter : (
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>Đóng</Button>
          {exportMenu}
          {canWarranty && (
            <Button icon={<SafetyCertificateOutlined />} onClick={() => onConvertToWarranty?.(work)}>
              Chuyển bảo hành
            </Button>
          )}
          {canAdvance && (
            <Button type="primary" icon={work.status === 'pending' ? <PlayCircleOutlined /> : <CheckOutlined />} onClick={runAdvance}>
              {advanceLabel}
            </Button>
          )}
        </Space>
      )}
    >
      {work && (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <div className="cw-detail-summary">
            <div className="cw-detail-summary-head">
              <div className="cw-detail-title">
                <strong>{work.building_name || '—'}</strong>
                <Text type="secondary">{[work.name, work.system].filter(Boolean).join(' · ')}</Text>
              </div>
              <Space size={4} wrap>
                {step < 0 && (
                  <Tag color={workStatusTagColor(work.status)} style={{ margin: 0 }}>
                    {getConstructionStatusLabel(work.status)}
                  </Tag>
                )}
                {due?.label && <StatusTag tone={due.tone}>{due.label}</StatusTag>}
                {work.converted_to_warranty && (
                  <Tag
                    color="success"
                    style={{ margin: 0, cursor: 'pointer' }}
                    onClick={() =>
                      navigate(`/maintenance/warranty-projects${work.warranty_project_id ? `?id=${work.warranty_project_id}` : ''}`)
                    }
                  >
                    Đã chuyển bảo hành
                  </Tag>
                )}
              </Space>
            </div>
            <Tooltip
              title={getConstructionTimelineTooltip(work.start_date, work.end_date, work.status, work.excluded_dates, work.daily_staffing)}
            >
              <div className="cw-detail-steps">
                {step >= 0 && <StepProgress steps={CONSTRUCTION_STEPS} current={step} showLabels />}
                <WorkProgressLine progress={work.progress} />
                <div className="cw-detail-steps-dates">
                  <span>{formatDateTime(work.start_date) || 'Chưa có ngày bắt đầu'}</span>
                  <span>→</span>
                  <span>{formatDateTime(work.end_date) || 'Chưa có hạn'}</span>
                </div>
              </div>
            </Tooltip>
            <div className="cw-detail-facts">
              <div>
                <span>Người phụ trách</span>
                <strong>{work.leader_name || '—'}</strong>
              </div>
              <div>
                <span>Nhân sự</span>
                <strong>{employeeNames.length} người</strong>
              </div>
              <div>
                <span>Ngày công</span>
                <strong>{labor?.totalLabel || '—'}</strong>
              </div>
              <div>
                <span>Nhân sự/ngày</span>
                <strong>{labor?.headcountDisplay || '—'}</strong>
              </div>
            </div>
          </div>

          {warnings.map((w) => (
            <Alert key={w.text} type={w.type} showIcon message={w.text} />
          ))}

          {clashes.length > 0 && (
            <Alert
              type="warning"
              showIcon
              message={`Trùng lịch ${clashes.length} ngày-người với việc khác cùng ca`}
              description={
                <ul className="cw-detail-clashes">
                  {clashes.slice(0, 8).map((c) => (
                    <li key={`${c.uid}-${c.date}`}>
                      <strong>{dayjs(c.date).format('DD/MM')}</strong> · {nameOf(c.uid, c.name)}:{' '}
                      {c.jobs.map((j, i) => (
                        <a key={`${j.kind}-${j.id}-${i}`} onClick={() => navigate(j.link)} role="button">
                          {i > 0 ? ', ' : ''}{j.kind_label} {j.title}
                        </a>
                      ))}
                    </li>
                  ))}
                  {clashes.length > 8 && <li>… và {clashes.length - 8} ngày-người khác</li>}
                </ul>
              }
            />
          )}

          {work.id ? <SourceTaskStrip sourceType="construction" sourceId={work.id} /> : null}
          {work.id ? <PlanBaselineInfo kind="construction" id={work.id} /> : null}
          {work.id && work.status === 'completed' ? <CompletionInfo kind="construction" id={work.id} /> : null}

          <Descriptions bordered size="small" column={isMobile ? 1 : 2} className="construction-work-detail-descriptions">
            <Descriptions.Item label="Mã Công Trình">{work.name || '-'}</Descriptions.Item>
            <Descriptions.Item label="Hệ thống">{work.system || '-'}</Descriptions.Item>
            <Descriptions.Item label="Địa chỉ" span={2}>{work.address || '-'}</Descriptions.Item>
            <Descriptions.Item label="Người liên hệ">{work.contact_person || '-'}</Descriptions.Item>
            <Descriptions.Item label="Số điện thoại">
              {work.contact_phone ? <a href={`tel:${work.contact_phone}`}>{work.contact_phone}</a> : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Nhân viên" span={2}>
              {employeeNames.length ? (
                <Space size={[4, 4]} wrap>
                  {employeeNames.map((n) => (
                    <Tag key={n} style={{ margin: 0 }}>{n}</Tag>
                  ))}
                </Space>
              ) : (
                '-'
              )}
            </Descriptions.Item>
            {labor?.note ? (
              <Descriptions.Item label="Ghi chú ngày công" span={2}>
                <Text type="secondary">{labor.note}</Text>
              </Descriptions.Item>
            ) : null}
            <Descriptions.Item label="Mô tả" span={2}>
              <span style={{ whiteSpace: 'pre-wrap' }}>{work.description || '-'}</span>
            </Descriptions.Item>
            <Descriptions.Item label="Người tạo">{work.created_by_name || '—'}</Descriptions.Item>
            <Descriptions.Item label="Tạo lúc">{formatDateTime(work.created_at) || '-'}</Descriptions.Item>
            <Descriptions.Item label="Cập nhật" span={2}>{formatDateTime(work.updated_at) || '-'}</Descriptions.Item>
          </Descriptions>

          <DailyLaborDetailPanel record={work} users={users} />

          <div>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>Tài liệu đính kèm ({files.length})</div>
            <Table
              size="small"
              rowKey="id"
              loading={filesLoading}
              dataSource={files}
              pagination={files.length > 5 ? { pageSize: 5 } : false}
              locale={{ emptyText: 'Chưa có tài liệu' }}
              columns={[
                { title: 'Tên file', dataIndex: 'name', ellipsis: true },
                {
                  title: 'Ngày',
                  dataIndex: 'created_at',
                  width: 100,
                  render: (v) => (v ? dayjs(v).format('DD/MM/YYYY') : '—'),
                },
                {
                  title: 'Mở',
                  width: 80,
                  render: (_, row) =>
                    canOpenProjectDocument(row) ? (
                      <Button
                        type="link"
                        size="small"
                        icon={<LinkOutlined />}
                        style={{ padding: 0 }}
                        onClick={() => openProjectDocument(row, api, message)}
                      >
                        Mở
                      </Button>
                    ) : (
                      '—'
                    ),
                },
              ]}
            />
          </div>
        </Space>
      )}
    </Drawer>
  )
}

export default ConstructionWorkViewModal
