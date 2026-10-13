import { useMemo, useState } from 'react'
import {
  Button,
  Collapse,
  Descriptions,
  Drawer,
  Space,
  Spin,
  Tag,
  Tooltip,
  message,
} from 'antd'
import {
  EditOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  PrinterOutlined,
  TeamOutlined,
  ToolOutlined,
  UserOutlined,
} from '@ant-design/icons'
import useIsMobile from '../../../hooks/useIsMobile'
import {
  colorIncidentPriority,
  colorIncidentStatus,
  labelIncidentPriority,
  labelIncidentStatus,
} from '../../../constants/incidentRepairLabels'
import { formatDateTime, resolveIncidentHandlerName } from '../utils'
import { openIncidentConfirmationPdf } from '../openConfirmationPdf'
import { printIncidentDetail, exportIncidentDetailExcel } from '../exportHelpers'
import IncidentAssignmentTimeline from './IncidentAssignmentTimeline'
import IncidentTransferHistory from './IncidentTransferHistory'
import SourceTaskStrip from '../../tasks/SourceTaskStrip'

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
  onClose,
  onEdit,
  onTransfer,
}) {
  const isMobile = useIsMobile()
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

  const contactPanel = (
    <Descriptions bordered size="small" column={1}>
      <Descriptions.Item label="Người liên hệ">
        {incident?.contact_person || '-'}
      </Descriptions.Item>
      <Descriptions.Item label="Số điện thoại">
        {incident?.contact_phone || '-'}
      </Descriptions.Item>
      <Descriptions.Item label="Địa chỉ">
        {incident?.address || '-'}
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

  return (
    <Drawer
      title={incident?.title ? `Chi tiết: ${incident.title}` : 'Chi tiết sự cố'}
      open={open}
      onClose={onClose}
      width={isMobile ? '100%' : 640}
      className="incident-detail-drawer mnt-form-drawer"
      extra={(
        <Space wrap>
          {isCompleted && incident && (
            <>
              <Button
                size="small"
                icon={<PrinterOutlined />}
                onClick={() => printIncidentDetail(incident)}
              >
                In
              </Button>
              <Button
                size="small"
                icon={<FileExcelOutlined />}
                onClick={() => exportIncidentDetailExcel(incident)}
              >
                Excel
              </Button>
              <Button
                size="small"
                icon={<FilePdfOutlined />}
                onClick={() => printIncidentDetail(incident)}
              >
                PDF
              </Button>
            </>
          )}
          {canEdit && incident && (
            <Tooltip title="Sửa">
              <Button icon={<EditOutlined />} onClick={() => onEdit?.(incident)}>
                Sửa
              </Button>
            </Tooltip>
          )}
          {canAssign && (
            <Tooltip title="Phân công người phụ trách và lịch theo ngày">
              <Button icon={<TeamOutlined />} onClick={() => onTransfer?.(incident)}>
                Phân công
              </Button>
            </Tooltip>
          )}
        </Space>
      )}
    >
      <Spin spinning={loading}>
        {incident && (
          <div className="incident-detail-body">
            {incident?.id ? <SourceTaskStrip sourceType="incident" sourceId={incident.id} /> : null}
            <div className="incident-detail-status-row">
              <Tag color={colorIncidentStatus(incident.status)} className="incident-status-tag">
                {labelIncidentStatus(incident.status)}
              </Tag>
              <Tag color={colorIncidentPriority(incident.priority)}>
                {labelIncidentPriority(incident.priority)}
              </Tag>
              {handlerName ? (
                <Tag icon={<UserOutlined />} color={isCompleted ? 'success' : 'processing'}>
                  {isCompleted ? `Hoàn thành bởi: ${handlerName}` : `Phụ trách: ${handlerName}`}
                </Tag>
              ) : (
                <Tag icon={<UserOutlined />}>Chưa phân công</Tag>
              )}
              <span className="incident-detail-reported">
                Báo lúc {formatDateTime(incident.reported_at)}
              </span>
            </div>

            <Descriptions
              bordered
              size="small"
              column={1}
              className="incident-detail-section"
            >
              <Descriptions.Item label="Mã Sự Cố">
                {incident.title || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Người phụ trách">
                {handlerName || '— (chưa phân công)'}
              </Descriptions.Item>
              <Descriptions.Item label="Nhân viên">
                {assigneeNames.length ? assigneeNames.join(', ') : '—'}
              </Descriptions.Item>
              <Descriptions.Item label="Công trình">
                {incident.building_name || '-'}
              </Descriptions.Item>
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
              <Descriptions.Item label="Thời gian thực hiện">
                {incident.execution_start
                  ? `${formatDateTime(incident.execution_start)}${
                    incident.execution_end ? ` → ${formatDateTime(incident.execution_end)}` : ''
                  }`
                  : '—'}
              </Descriptions.Item>
            </Descriptions>

            <Collapse
              className="incident-detail-collapse incident-detail-section"
              defaultActiveKey={[]}
              items={[
                {
                  key: 'contact',
                  label: 'Thông tin liên hệ',
                  children: contactPanel,
                },
                {
                  key: 'result',
                  label: 'Lỗi và kết quả xử lý',
                  children: resultPanel,
                },
              ]}
            />

            <IncidentTransferHistory transfers={incident.transfers || []} />
            <IncidentAssignmentTimeline
              assignments={incident.assignments || []}
            />
          </div>
        )}
      </Spin>
    </Drawer>
  )
}
