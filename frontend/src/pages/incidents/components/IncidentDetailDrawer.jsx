import {
  Alert,
  Button,
  Descriptions,
  Drawer,
  Space,
  Spin,
  Tag,
  Tooltip,
} from 'antd'
import {
  EditOutlined,
  SwapOutlined,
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
import IncidentAssignmentTimeline from './IncidentAssignmentTimeline'
import IncidentTransferHistory from './IncidentTransferHistory'

export default function IncidentDetailDrawer({
  open,
  incident,
  loading = false,
  canEdit = false,
  transferNotice = null,
  onClose,
  onEdit,
  onTransfer,
  onClearTransferNotice,
}) {
  const isMobile = useIsMobile()
  const equipmentList = incident?.equipment_list || []
  const handlerName = resolveIncidentHandlerName(incident)
  const isCompleted =
    ['resolved', 'closed'].includes(incident?.status)
    || incident?.urgent_work_status === 'completed'
  const canTransfer = canEdit && incident && onTransfer && !isCompleted

  return (
    <Drawer
      title={incident?.title ? `Chi tiết: ${incident.title}` : 'Chi tiết sự cố'}
      open={open}
      onClose={onClose}
      width={isMobile ? '100%' : 640}
      className="incident-detail-drawer mnt-form-drawer"
      extra={(
        <Space>
          {canEdit && incident && (
            <Tooltip title="Sửa">
              <Button icon={<EditOutlined />} onClick={() => onEdit?.(incident)}>
                Sửa
              </Button>
            </Tooltip>
          )}
          {canTransfer && (
            <Tooltip title="Chuyển giao cho nhân viên khác">
              <Button icon={<SwapOutlined />} onClick={() => onTransfer?.(incident)}>
                Chuyển giao
              </Button>
            </Tooltip>
          )}
        </Space>
      )}
    >
      <Spin spinning={loading}>
        {incident && (
          <div className="incident-detail-body">
            {transferNotice ? (
              <Alert
                type="success"
                showIcon
                closable
                onClose={onClearTransferNotice}
                className="incident-transfer-notice"
                message={`Đã chuyển cho ${transferNotice.toUserName}`}
                description={(
                  <div>
                    Task đã đồng bộ sang <strong>Điều phối → Công việc sự cố</strong> (có Thời gian thực hiện).
                    Đồng thời vẫn ở <strong>Sự cố - Sửa chữa → Sự cố</strong>, trạng thái{' '}
                    <Tag color="blue" style={{ marginInline: 4 }}>Đang xử lý</Tag>.
                  </div>
                )}
              />
            ) : null}

            <div className="incident-detail-status-row">
              <Tag color={colorIncidentStatus(incident.status)} className="incident-status-tag">
                {labelIncidentStatus(incident.status)}
              </Tag>
              <Tag color={colorIncidentPriority(incident.priority)}>
                {labelIncidentPriority(incident.priority)}
              </Tag>
              {handlerName ? (
                <Tag icon={<UserOutlined />} color={isCompleted ? 'success' : 'processing'}>
                  {isCompleted ? `Đã xử lý bởi: ${handlerName}` : `Đang giữ: ${handlerName}`}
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
              <Descriptions.Item label={isCompleted ? 'Người xử lý' : 'Người đang xử lý'}>
                {handlerName || '— (chưa có người nhận)'}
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
              <Descriptions.Item label="Mô tả lỗi">
                {incident.error_description || '-'}
              </Descriptions.Item>
              {incident.root_cause ? (
                <Descriptions.Item label="Nguyên nhân">
                  {incident.root_cause}
                </Descriptions.Item>
              ) : null}
              {incident.solution ? (
                <Descriptions.Item label="Giải pháp">
                  {incident.solution}
                </Descriptions.Item>
              ) : null}
            </Descriptions>

            <IncidentTransferHistory transfers={incident.transfers || []} />
            <IncidentAssignmentTimeline assignments={incident.assignments || []} />
          </div>
        )}
      </Spin>
    </Drawer>
  )
}
