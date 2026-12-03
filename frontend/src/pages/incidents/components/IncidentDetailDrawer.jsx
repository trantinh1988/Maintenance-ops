import { useMemo, useState } from 'react'
import {
  Button,
  Descriptions,
  Space,
  Tag,
  Tooltip,
  message,
} from 'antd'
import {
  CheckOutlined,
  EditOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  PrinterOutlined,
  TeamOutlined,
  ToolOutlined,
  UserOutlined,
} from '@ant-design/icons'
import DetailPanel from '../../../components/workQueue/DetailPanel'
import StepProgress from '../../../components/workQueue/StepProgress'
import { StatusTag } from '../../../components/ui'
import {
  colorIncidentPriority,
  labelIncidentPriority,
  labelIncidentStatus,
} from '../../../constants/incidentRepairLabels'
import { formatDateTime, resolveIncidentHandlerName } from '../utils'
import { openIncidentConfirmationPdf } from '../openConfirmationPdf'
import { printIncidentDetail, exportIncidentDetailExcel } from '../exportHelpers'
import IncidentAssignmentTimeline from './IncidentAssignmentTimeline'
import IncidentTransferHistory from './IncidentTransferHistory'
import SourceTaskStrip from '../../tasks/SourceTaskStrip'
import { INCIDENT_STEPS, incidentStep } from '../incidentQueueModel'
import CompletionInfo from '../../../components/workCompletion/CompletionInfo'
import PlanBaselineInfo from '../../../components/workCompletion/PlanBaselineInfo'
import { CustomerValue, SiteCustomerValue, customerDiffers } from '../../../components/customers/SiteCustomerCell'

function staffNamesFromDailyPool(incident) {
  // Nhân viên = người thực hiện trên lưới Phân công theo ngày (có thể trùng Người phụ trách)
  const ids = Array.isArray(incident?.assigned_user_ids) ? incident.assigned_user_ids : []
  const names = Array.isArray(incident?.assignee_names) ? incident.assignee_names : []

  if (ids.length && names.length) {
    return ids
      .map((uid, i) => names[i] || null)
      .filter((name) => Boolean(name && String(name).trim()))
  }

  return names.filter((n) => Boolean(n && String(n).trim()))
}

export default function IncidentDetailDrawer({
  open,
  incident,
  loading = false,
  canEdit = false,
  inline = false,
  due = null,
  onClose,
  onEdit,
  onTransfer,
  onResolve,
}) {
  const [openingPdf, setOpeningPdf] = useState(false)
  const equipmentList = incident?.equipment_list || []
  const handlerName = resolveIncidentHandlerName(incident)
    || incident?.leader_name
  const assigneeNames = useMemo(
    () => staffNamesFromDailyPool(incident),
    [incident],
  )
  const isCompleted =
    ['resolved', 'closed'].includes(incident?.status)
    || incident?.urgent_work_status === 'completed'
  const canAssign = canEdit && incident && onTransfer && !isCompleted
  const hasConfirmationPdf = Boolean(
    incident?.customer_confirmation_pdf
    || incident?.customer_confirmation_pdf_url
    || incident?.customer_confirmation_pdf_name,
  )

  const handleOpenPdf = async () => {
    setOpeningPdf(true)
    try {
      await openIncidentConfirmationPdf(incident, message)
    } finally {
      setOpeningPdf(false)
    }
  }

  // Phiếu chưa ghi liên hệ → người liên hệ tại công trình (services/customer_sites.py, API `site_contact`)
  const siteContact = incident?.site_contact || null
  const fromSite = (own, other) => (own ? own : other ? (
    <span>{other} <span style={{ color: 'var(--app-text-45)' }}>· theo công trình</span></span>
  ) : '-')
  const contactPanel = (
    <Descriptions bordered size="small" column={1}>
      <Descriptions.Item label="Người liên hệ">
        {fromSite(incident?.contact_person, siteContact?.name)}
      </Descriptions.Item>
      <Descriptions.Item label="Số điện thoại">
        {fromSite(incident?.contact_phone, siteContact?.phone)}
      </Descriptions.Item>
      <Descriptions.Item label="Địa chỉ">
        {fromSite(incident?.address, siteContact?.address)}
      </Descriptions.Item>
    </Descriptions>
  )

  const resultPanel = (
    <Descriptions bordered size="small" column={1}>
      <Descriptions.Item label="Mô tả lỗi">
        {incident?.error_description || '-'}
      </Descriptions.Item>
      <Descriptions.Item label="Nguyên nhân">
        {incident?.root_cause || '-'}
      </Descriptions.Item>
      <Descriptions.Item label="Kết quả / Giải pháp">
        {incident?.solution || '-'}
      </Descriptions.Item>
      <Descriptions.Item label="Biên bản xác nhận">
        {hasConfirmationPdf ? (
          <Button
            type="link"
            icon={<FilePdfOutlined />}
            loading={openingPdf}
            onClick={handleOpenPdf}
            style={{ padding: 0, height: 'auto' }}
          >
            {incident.customer_confirmation_pdf_name || 'Xem biên bản PDF'}
          </Button>
        ) : (
          '—'
        )}
      </Descriptions.Item>
    </Descriptions>
  )

  const step = incidentStep(incident?.status)
  // Cùng luật hàng đợi: đã có người phụ trách và chưa xong → Xác nhận hoàn thành (kể cả Chờ thực hiện)
  const canResolve = canEdit && incident && onResolve && (
    incident.status === 'in_progress'
    || (Boolean(incident.leader || incident.leader_name) && !['resolved', 'closed'].includes(incident.status))
  )

  const extra = incident ? (
    <Space wrap size={6}>
      {isCompleted && (
        <>
          <Button size="small" icon={<PrinterOutlined />} onClick={() => printIncidentDetail(incident)}>
            In
          </Button>
          <Button size="small" icon={<FileExcelOutlined />} onClick={() => exportIncidentDetailExcel(incident)}>
            Excel
          </Button>
          <Button size="small" icon={<FilePdfOutlined />} onClick={() => printIncidentDetail(incident)}>
            PDF
          </Button>
        </>
      )}
      {canEdit && (
        <Button size="small" icon={<EditOutlined />} onClick={() => onEdit?.(incident)}>
          Sửa
        </Button>
      )}
    </Space>
  ) : null

  // Nút chính theo bước: có người phụ trách → Xác nhận hoàn thành; chưa xong → Phân công (cùng handler với hàng đợi)
  const footer = canResolve || canAssign ? (
    <>
      {canResolve && (
        <Button type="primary" icon={<CheckOutlined />} onClick={() => onResolve(incident)}>Xác nhận hoàn thành</Button>
      )}
      {canAssign && (
        <Tooltip title="Phân công người phụ trách và lịch theo ngày">
          <Button type={canResolve ? 'default' : 'primary'} icon={<TeamOutlined />} onClick={() => onTransfer?.(incident)}>
            Phân công
          </Button>
        </Tooltip>
      )}
    </>
  ) : null

  return (
    <DetailPanel
      inline={inline}
      title={incident?.title ? `Chi tiết: ${incident.title}` : 'Chi tiết sự cố'}
      open={open}
      onClose={onClose}
      loading={loading}
      extra={extra}
      footer={footer}
      className="incident-detail-drawer"
    >
      {incident && (
        <>
          <div className="incident-detail-status-row">
            <StatusTag status={incident.status}>{labelIncidentStatus(incident.status)}</StatusTag>
            <Tag bordered={false} color={colorIncidentPriority(incident.priority)}>
              {labelIncidentPriority(incident.priority)}
            </Tag>
            {due && <StatusTag tone={due.tone} title={due.title}>{due.text}</StatusTag>}
            <span className="incident-detail-reported">
              Báo lúc {formatDateTime(incident.reported_at)}
            </span>
          </div>

          <StepProgress steps={INCIDENT_STEPS} current={step} showLabels />

          {incident?.id ? <SourceTaskStrip sourceType="incident" sourceId={incident.id} /> : null}

          <Descriptions bordered size="small" column={1} className="incident-detail-kv">
            <Descriptions.Item label="Công trình">
              <SiteCustomerValue name={incident.building_name} customer={incident.customer} />
            </Descriptions.Item>
            {customerDiffers(incident.customer, incident.building_name) ? (
              <Descriptions.Item label="Khách hàng">
                <CustomerValue customer={incident.customer} />
              </Descriptions.Item>
            ) : null}
            <Descriptions.Item label="Hệ thống">
              {incident.system_type_name || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Thiết bị">
              {equipmentList.length === 0 ? (
                '-'
              ) : (
                <Space wrap size={[4, 4]}>
                  {equipmentList.map((item, index) => {
                    const name =
                      item.equipment_name
                      || `Thiết bị #${item.equipment ?? item.equipment_id ?? index + 1}`
                    const label = item.equipment_model ? `${name} - ${item.equipment_model}` : name
                    return (
                      <Tag key={item.id ?? item.equipment ?? index} icon={<ToolOutlined />}>
                        {label}
                      </Tag>
                    )
                  })}
                </Space>
              )}
            </Descriptions.Item>
            <Descriptions.Item label="Người phụ trách">
              {handlerName ? (
                <span>
                  <UserOutlined /> {isCompleted ? `${handlerName} (hoàn thành)` : handlerName}
                </span>
              ) : '— (chưa phân công)'}
            </Descriptions.Item>
            <Descriptions.Item label="Nhân viên">
              {assigneeNames.length ? assigneeNames.join(', ') : '—'}
            </Descriptions.Item>
            <Descriptions.Item label="Thời gian thực hiện">
              {incident.execution_start
                ? `${formatDateTime(incident.execution_start)}${
                  incident.execution_end ? ` → ${formatDateTime(incident.execution_end)}` : ''
                }`
                : '—'}
            </Descriptions.Item>
          </Descriptions>
          {incident.id ? <PlanBaselineInfo kind="incident" id={incident.id} /> : null}
          {isCompleted ? <CompletionInfo kind="incident" id={incident.id} /> : null}

          <div className="wqp-section-title">Thông tin liên hệ</div>
          {contactPanel}

          <div className="wqp-section-title">Lỗi và kết quả xử lý</div>
          {resultPanel}

          <IncidentTransferHistory transfers={incident.transfers || []} />
          <IncidentAssignmentTimeline
            assignments={incident.assignments || []}
          />
        </>
      )}
    </DetailPanel>
  )
}
