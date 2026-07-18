import { Modal, Button, Descriptions, Tag, Table, Space, message } from 'antd'
import { LinkOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../../utils/api'
import {
  getEmployeeNamesText,
  getConstructionStatusColor,
  getConstructionStatusLabel,
} from '../../../utils/constructionWorkDisplayUtils'
import { canOpenProjectDocument, openProjectDocument } from '../../../utils/documentUrl'

const DATE_TIME_FMT = 'DD/MM/YYYY HH:mm'

const formatDateTime = (value) =>
  value && dayjs(value).isValid() ? dayjs(value).format(DATE_TIME_FMT) : null

const ConstructionWorkViewModal = ({
  open,
  viewingWork,
  users,
  files = [],
  filesLoading = false,
  onClose,
  isMobile = false,
}) => {
  const startText = formatDateTime(viewingWork?.start_date)
  const endText = formatDateTime(viewingWork?.end_date)

  return (
    <Modal
      className="construction-work-detail-modal"
      title="Chi tiết Công việc Thi công"
      open={open}
      onCancel={onClose}
      centered
      destroyOnClose
      width={isMobile ? '100%' : 720}
      styles={{
        body: {
          overflow: 'auto',
          maxHeight: isMobile ? '75vh' : '70vh',
          padding: isMobile ? '12px 14px 8px' : '12px 20px 8px',
        },
      }}
      footer={[
        <Button key="close" size="small" onClick={onClose}>
          Đóng
        </Button>,
      ]}
    >
      {viewingWork && (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Descriptions
            bordered
            size="small"
            column={isMobile ? 1 : 2}
            className="construction-work-detail-descriptions"
          >
            <Descriptions.Item label="Mã Công Trình">{viewingWork.name || '-'}</Descriptions.Item>
            <Descriptions.Item label="Công trình">{viewingWork.building_name || '-'}</Descriptions.Item>

            <Descriptions.Item label="Hệ thống">{viewingWork.system || '-'}</Descriptions.Item>
            <Descriptions.Item label="Trạng thái">
              <Tag color={getConstructionStatusColor(viewingWork.status)} style={{ margin: 0 }}>
                {getConstructionStatusLabel(viewingWork.status)}
              </Tag>
            </Descriptions.Item>

            <Descriptions.Item label="Người phụ trách">{viewingWork.leader_name || '-'}</Descriptions.Item>
            <Descriptions.Item label="Nhân viên">
              {getEmployeeNamesText(viewingWork, users) || '-'}
            </Descriptions.Item>

            <Descriptions.Item label="Thời gian" span={2}>
              {startText || endText ? (
                <div className="construction-work-date-range">
                  {startText ? <div>{startText}</div> : null}
                  {endText ? <div>{endText}</div> : null}
                </div>
              ) : (
                '-'
              )}
            </Descriptions.Item>

            <Descriptions.Item label="Ngày tạm ngưng" span={2}>
              {Array.isArray(viewingWork.excluded_dates) && viewingWork.excluded_dates.length > 0
                ? viewingWork.excluded_dates
                    .map((d) => (dayjs(d).isValid() ? dayjs(d).format('DD/MM/YYYY') : d))
                    .join(', ')
                : '-'}
            </Descriptions.Item>

            <Descriptions.Item label="Mô tả" span={2}>
              {viewingWork.description || '-'}
            </Descriptions.Item>
          </Descriptions>

          <div>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>Tài liệu đính kèm</div>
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
    </Modal>
  )
}

export default ConstructionWorkViewModal
