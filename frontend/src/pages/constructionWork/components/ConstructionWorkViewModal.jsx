import { Drawer, Button, Descriptions, Tag, Table, Space, Typography, message } from 'antd'
import {
  LinkOutlined,
  PrinterOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  EditOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../../utils/api'
import SourceTaskStrip from '../../tasks/SourceTaskStrip'
import {
  getEmployeeNamesText,
  getConstructionStatusColor,
  getConstructionStatusLabel,
  canMutateConstructionWork,
} from '../../../utils/constructionWorkDisplayUtils'
import { canOpenProjectDocument, openProjectDocument } from '../../../utils/documentUrl'
import { formatStaffingLaborStats } from '../../assignments/staffingUtils'
import DailyLaborDetailPanel from '../../assignments/components/DailyLaborDetailPanel'
import { useModulePermission } from '../../../hooks/useModulePermission'
import { isProjectManagerRole } from '../../../utils/permissions'

const { Text } = Typography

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
  onEdit,
  onPrint,
  onExportExcel,
  onExportPDF,
  isMobile = false,
  isProjectManager = false,
}) => {
  const { canEdit, canDelete, user } = useModulePermission('assignments_construction')
  const isPm = isProjectManager || isProjectManagerRole(user)
  const canShowEdit = canMutateConstructionWork(viewingWork, {
    canEdit,
    canDelete,
    isProjectManager: isPm,
  })

  const startText = formatDateTime(viewingWork?.start_date)
  const endText = formatDateTime(viewingWork?.end_date)

  const poolFromIds = Array.isArray(viewingWork?.employee_ids)
    ? viewingWork.employee_ids.filter(Boolean).length
    : 0
  const poolFromAssignments = Array.isArray(viewingWork?.assignments)
    ? viewingWork.assignments.length
    : 0
  const poolSize = poolFromAssignments || poolFromIds || (viewingWork?.employee ? 1 : 0)
  const labor = viewingWork
    ? formatStaffingLaborStats(viewingWork.daily_staffing, {
        startDate: viewingWork.start_date,
        endDate: viewingWork.end_date,
        poolSize,
      })
    : null

  return (
    <Drawer
      className={`construction-work-detail-drawer${isMobile ? ' project-mobile-form-drawer' : ''}`}
      title="Chi tiết Công việc Thi công"
      open={open}
      onClose={onClose}
      destroyOnClose
      placement={isMobile ? 'bottom' : 'right'}
      height={isMobile ? '94%' : undefined}
      width={isMobile ? '100%' : 'min(720px, 96vw)'}
      extra={
        canShowEdit && viewingWork ? (
          <Button
            type="primary"
            size={isMobile ? 'small' : 'middle'}
            icon={<EditOutlined />}
            onClick={() => onEdit?.(viewingWork)}
          >
            {isMobile ? '' : 'Sửa'}
          </Button>
        ) : null
      }
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>Đóng</Button>
          <Button className="export-button-hover" icon={<PrinterOutlined />} onClick={onPrint}>
            In
          </Button>
          <Button className="export-button-hover" icon={<FileExcelOutlined />} onClick={onExportExcel}>
            Xuất Excel
          </Button>
          <Button className="export-button-hover" icon={<FilePdfOutlined />} onClick={onExportPDF}>
            Xuất PDF
          </Button>
        </Space>
      }
    >
      {viewingWork && (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          {viewingWork?.id ? <SourceTaskStrip sourceType="construction" sourceId={viewingWork.id} /> : null}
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

            <Descriptions.Item label="Địa chỉ" span={2}>{viewingWork.address || '-'}</Descriptions.Item>
            <Descriptions.Item label="Người liên hệ">{viewingWork.contact_person || '-'}</Descriptions.Item>
            <Descriptions.Item label="Số điện thoại">{viewingWork.contact_phone || '-'}</Descriptions.Item>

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

            {labor && (
              <>
                <Descriptions.Item label="Tổng ngày công">
                  <div>
                    {labor.totalLabel}
                    {labor.note ? (
                      <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                        {labor.note}
                      </Text>
                    ) : null}
                  </div>
                </Descriptions.Item>
                <Descriptions.Item label="Nhân sự/ngày">
                  {labor.headcountDisplay}
                </Descriptions.Item>
              </>
            )}

            <Descriptions.Item label="Mô tả" span={2}>
              {viewingWork.description || '-'}
            </Descriptions.Item>
          </Descriptions>

          <DailyLaborDetailPanel record={viewingWork} users={users} />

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
    </Drawer>
  )
}

export default ConstructionWorkViewModal
