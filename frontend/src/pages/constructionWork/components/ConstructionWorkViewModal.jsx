import { Modal, Button, Descriptions, Tag } from 'antd'
import {
  formatDateRange,
  getEmployeeNamesText,
  getConstructionStatusColor,
  getConstructionStatusLabel,
} from '../../../utils/constructionWorkDisplayUtils'

const ConstructionWorkViewModal = ({ open, viewingWork, users, onClose }) => (
  <Modal
    title="Chi tiết Công việc Thi công"
    open={open}
    onCancel={onClose}
    footer={[
      <Button key="close" onClick={onClose}>
        Đóng
      </Button>,
    ]}
    width={800}
  >
    {viewingWork && (
      <Descriptions bordered column={1}>
        <Descriptions.Item label="Tên công việc">{viewingWork.name}</Descriptions.Item>
        <Descriptions.Item label="Công trình">{viewingWork.building_name}</Descriptions.Item>
        <Descriptions.Item label="Hệ thống">{viewingWork.system || '-'}</Descriptions.Item>
        <Descriptions.Item label="Người phụ trách">{viewingWork.leader_name || '-'}</Descriptions.Item>
        <Descriptions.Item label="Nhân viên">{getEmployeeNamesText(viewingWork, users)}</Descriptions.Item>
        <Descriptions.Item label="Thời gian">
          {formatDateRange(viewingWork.start_date, viewingWork.end_date)}
        </Descriptions.Item>
        <Descriptions.Item label="Trạng thái">
          <Tag color={getConstructionStatusColor(viewingWork.status)}>
            {getConstructionStatusLabel(viewingWork.status)}
          </Tag>
        </Descriptions.Item>
        <Descriptions.Item label="Mô tả">{viewingWork.description || '-'}</Descriptions.Item>
      </Descriptions>
    )}
  </Modal>
)

export default ConstructionWorkViewModal
