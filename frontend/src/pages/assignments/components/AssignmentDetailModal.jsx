import { Button, Descriptions, Divider, Form, Image, Input, Modal, Space, Tag } from 'antd'
import { EyeOutlined, FileExcelOutlined, FilePdfOutlined, PlusOutlined, PrinterOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'

const AssignmentDetailModal = ({
  open,
  viewingAssignment,
  viewForm,
  buildings,
  buildingsTree,
  getWorkTypeLabel,
  getStatusColor,
  getStatusLabel,
  onClose,
  onSave,
  onPrint,
  onExportExcel,
  onExportPDF,
  inspectionImageInputRef,
  handleInspectionImageInputChange,
  inspectionImageRemovedSlots,
  setInspectionImageRemovedSlots,
  inspectionImageFiles,
  inspectionImageFilesRef,
  setInspectionImageFiles,
  mediaBaseUrl,
}) => {
  const getUrl = (img) => (img ? (img.startsWith('http') ? img : `${mediaBaseUrl}${img}`) : null)

  const resolveZoneName = () => {
    if (!viewingAssignment) return '-'
    if (viewingAssignment.zone_name) return viewingAssignment.zone_name

    const building = buildings.find((b) => b.id === viewingAssignment.building)
    if (!building) return '-'

    const findZone = (nodes) => {
      if (!nodes || !Array.isArray(nodes)) return null
      for (const node of nodes) {
        if (node.building_type === 'zone' && node.children) {
          if (node.children.some((child) => child.id === building.id)) return node.name
        }
        if (node.children) {
          const found = findZone(node.children)
          if (found) return found
        }
      }
      return null
    }

    return findZone(buildingsTree) || '-'
  }

  return (
    <Modal
      title={
        <Space>
          <EyeOutlined style={{ color: '#667eea' }} />
          <span>Chi tiết phân công</span>
        </Space>
      }
      open={open}
      onCancel={onClose}
      footer={[
        <Button key="save" type="primary" onClick={onSave}>
          Lưu
        </Button>,
        <Button key="print" className="export-button-hover" icon={<PrinterOutlined />} onClick={onPrint}>
          In
        </Button>,
        <Button key="excel" className="export-button-hover" icon={<FileExcelOutlined />} onClick={onExportExcel}>
          Xuất Excel
        </Button>,
        <Button key="pdf" className="export-button-hover" icon={<FilePdfOutlined />} onClick={onExportPDF}>
          Xuất PDF
        </Button>,
      ]}
      width={800}
    >
      {viewingAssignment && (
        <Form form={viewForm} layout="vertical">
          <Descriptions bordered column={2}>
            <Descriptions.Item label="Ngày phân công" span={2}>
              {viewingAssignment.created_at ? dayjs(viewingAssignment.created_at).format('DD/MM/YYYY HH:mm') : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Khu vực" span={1}>
              {resolveZoneName()}
            </Descriptions.Item>
            <Descriptions.Item label="Công trình" span={1}>
              {viewingAssignment.building_name || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Loại thực hiện" span={1}>
              <Tag color="blue">{getWorkTypeLabel(viewingAssignment.work_type)}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="Hệ thống" span={1}>
              {viewingAssignment.system_type_name || '-'}
            </Descriptions.Item>
            {viewingAssignment.work_type === 'incident' && viewingAssignment.incident_title && (
              <Descriptions.Item label="Tiêu đề" span={2}>
                {viewingAssignment.incident_title}
              </Descriptions.Item>
            )}
            {viewingAssignment.work_type === 'maintenance' && viewingAssignment.so_thu_tu_dot && (
              <Descriptions.Item label="Đợt" span={1}>
                Đợt {viewingAssignment.so_thu_tu_dot}
              </Descriptions.Item>
            )}
            <Descriptions.Item label="Ngày thực hiện" span={1}>
              {viewingAssignment.execution_date ? dayjs(viewingAssignment.execution_date).format('DD/MM/YYYY HH:mm') : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Ngày kết thúc" span={1}>
              {viewingAssignment.end_date ? dayjs(viewingAssignment.end_date).format('DD/MM/YYYY HH:mm') : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Người phụ trách" span={1}>
              {viewingAssignment.leader_name || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Trạng thái" span={1}>
              <Tag color={getStatusColor(viewingAssignment.status)}>
                {getStatusLabel(viewingAssignment.status, viewingAssignment.work_type)}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="Nhân viên" span={2}>
              {viewingAssignment.assignments && viewingAssignment.assignments.length > 0 ? (
                <Space wrap>
                  {viewingAssignment.assignments.map((a) => (
                    <Tag key={a.user_id}>{a.user_name}</Tag>
                  ))}
                </Space>
              ) : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Mô tả" span={2}>
              {viewingAssignment.description || '-'}
            </Descriptions.Item>
          </Descriptions>

          <Divider />

          <Form.Item
              name="phuong_an_khac_phuc"
              label={viewingAssignment.work_type === 'maintenance' ? 'Đề xuất' : 'Phương án khắc phục'}
            >
              <Input.TextArea
                rows={4}
                placeholder={
                  viewingAssignment.work_type === 'maintenance'
                    ? 'Nhập đề xuất...'
                    : 'Nhập phương án khắc phục...'
                }
                value={viewForm.getFieldValue('phuong_an_khac_phuc') || ''}
                onChange={(e) => viewForm.setFieldsValue({ phuong_an_khac_phuc: e.target.value })}
                style={{ width: '100%', resize: 'vertical', borderColor: '#d9d9d9', borderRadius: 6, padding: 8 }}
              />
          </Form.Item>

          {viewingAssignment.work_type === 'incident' && (
            <Form.Item label="Ảnh biên bản kiểm tra sự cố (tối đa 3)">
              <div>
                <input
                  id="detail-inspection-image-input"
                  ref={inspectionImageInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  style={{ display: 'none' }}
                  onChange={handleInspectionImageInputChange}
                />

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                  {(() => {
                    const removed = inspectionImageRemovedSlots || []
                    const serverList = [
                      [viewingAssignment.inspection_image, 0],
                      [viewingAssignment.inspection_image_2, 1],
                      [viewingAssignment.inspection_image_3, 2],
                    ]
                      .filter(([img]) => img)
                      .filter(([, slotIdx]) => !removed[slotIdx])

                    return (
                      <>
                        {serverList.map(([img, slotIdx]) => (
                          <div
                            key={`s-${slotIdx}`}
                            style={{ position: 'relative', width: 80, height: 80, border: '1px solid #d9d9d9', borderRadius: 8, overflow: 'hidden' }}
                          >
                            <Image
                              src={getUrl(img)}
                              alt={`Ảnh biên bản ${slotIdx + 1}`}
                              style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'pointer' }}
                              preview={{ mask: 'Xem ảnh' }}
                            />
                            <Button
                              type="text"
                              danger
                              size="small"
                              style={{ position: 'absolute', top: 0, right: 0, minWidth: 24, height: 24, padding: 0, zIndex: 1 }}
                              onClick={(e) => {
                                e.stopPropagation()
                                setInspectionImageRemovedSlots((prev) => {
                                  const arr = [...(prev || [])]
                                  arr[slotIdx] = true
                                  return arr
                                })
                              }}
                            >
                              ×
                            </Button>
                          </div>
                        ))}

                        {inspectionImageFiles.map((f, i) => (
                          <div
                            key={`n-${i}`}
                            style={{ position: 'relative', width: 80, height: 80, border: '1px solid #d9d9d9', borderRadius: 8, overflow: 'hidden' }}
                          >
                            <Image
                              src={f.preview}
                              alt={`Ảnh mới ${i + 1}`}
                              style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'pointer' }}
                              preview={{ mask: 'Xem ảnh' }}
                            />
                            <Button
                              type="text"
                              danger
                              size="small"
                              style={{ position: 'absolute', top: 0, right: 0, minWidth: 24, height: 24, padding: 0, zIndex: 1 }}
                              onClick={(e) => {
                                e.stopPropagation()
                                if (f.preview?.startsWith?.('blob:')) URL.revokeObjectURL(f.preview)
                                inspectionImageFilesRef.current = inspectionImageFilesRef.current.filter((_, idx) => idx !== i)
                                setInspectionImageFiles([...inspectionImageFilesRef.current])
                              }}
                            >
                              ×
                            </Button>
                          </div>
                        ))}
                      </>
                    )
                  })()}
                </div>

                {(() => {
                  const removed = inspectionImageRemovedSlots || []
                  const serverCount = [
                    viewingAssignment.inspection_image,
                    viewingAssignment.inspection_image_2,
                    viewingAssignment.inspection_image_3,
                  ].filter((img, i) => img && !removed[i]).length
                  const total = serverCount + inspectionImageFiles.length

                  return total < 3 ? (
                    <label
                      htmlFor="detail-inspection-image-input"
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 104,
                        height: 104,
                        border: '1px dashed #d9d9d9',
                        borderRadius: 8,
                        cursor: 'pointer',
                        background: '#fafafa',
                        marginTop: 8,
                      }}
                    >
                      <PlusOutlined style={{ fontSize: 24, color: '#999', marginBottom: 4 }} />
                      <span style={{ fontSize: 12, color: '#999' }}>Upload</span>
                      <span style={{ fontSize: 11, color: '#bbb' }}>(tối đa {3 - total})</span>
                    </label>
                  ) : null
                })()}
              </div>
            </Form.Item>
          )}
        </Form>
      )}
    </Modal>
  )
}

export default AssignmentDetailModal
