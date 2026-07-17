import { Button, Descriptions, Form, Image, Input, Modal, Space, Tag } from 'antd'
import { EyeOutlined, FileExcelOutlined, FilePdfOutlined, PlusOutlined, PrinterOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'

const DATE_TIME_FMT = 'DD/MM/YYYY HH:mm'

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

  const formatDateTime = (value) =>
    value && dayjs(value).isValid() ? dayjs(value).format(DATE_TIME_FMT) : null

  const startText = formatDateTime(viewingAssignment?.execution_date)
  const endText = formatDateTime(viewingAssignment?.end_date)
  const isIncident = viewingAssignment?.work_type === 'incident'
  const isMaintenance = viewingAssignment?.work_type === 'maintenance'

  return (
    <Modal
      className="assignments-detail-modal"
      title={
        <Space>
          <EyeOutlined style={{ color: '#667eea' }} />
          <span>Chi tiết phân công</span>
        </Space>
      }
      open={open}
      onCancel={onClose}
      centered
      destroyOnClose
      width={720}
      styles={{ body: { overflow: 'hidden', padding: '12px 20px 8px' } }}
      footer={[
        <Button key="save" type="primary" size="small" onClick={onSave}>
          Lưu
        </Button>,
        <Button key="print" size="small" className="export-button-hover" icon={<PrinterOutlined />} onClick={onPrint}>
          In
        </Button>,
        <Button key="excel" size="small" className="export-button-hover" icon={<FileExcelOutlined />} onClick={onExportExcel}>
          Xuất Excel
        </Button>,
        <Button key="pdf" size="small" className="export-button-hover" icon={<FilePdfOutlined />} onClick={onExportPDF}>
          Xuất PDF
        </Button>,
      ]}
    >
      {viewingAssignment && (
        <Form form={viewForm} layout="vertical" size="small">
          <Descriptions
            bordered
            size="small"
            column={2}
            className="assignments-detail-descriptions"
          >
            <Descriptions.Item label="Khu vực">{resolveZoneName()}</Descriptions.Item>
            <Descriptions.Item label="Công trình">{viewingAssignment.building_name || '-'}</Descriptions.Item>

            <Descriptions.Item label="Loại thực hiện">
              <Tag color="blue" style={{ margin: 0 }}>
                {getWorkTypeLabel(viewingAssignment.work_type)}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="Hệ thống">{viewingAssignment.system_type_name || '-'}</Descriptions.Item>

            {isIncident && viewingAssignment.incident_title && (
              <Descriptions.Item label="Tiêu đề" span={2}>
                {viewingAssignment.incident_title}
              </Descriptions.Item>
            )}

            <Descriptions.Item label="Người phụ trách">{viewingAssignment.leader_name || '-'}</Descriptions.Item>
            <Descriptions.Item label="Nhân viên">
              {viewingAssignment.assignments?.length > 0 ? (
                <Space size={[4, 4]} wrap>
                  {viewingAssignment.assignments.map((a) => (
                    <Tag key={a.user_id} style={{ margin: 0 }}>{a.user_name}</Tag>
                  ))}
                </Space>
              ) : (
                '-'
              )}
            </Descriptions.Item>

            <Descriptions.Item label="Thời gian">
              {startText || endText ? (
                <div className="assignments-date-range">
                  {startText ? <div>{startText}</div> : null}
                  {endText ? <div>{endText}</div> : null}
                </div>
              ) : (
                '-'
              )}
            </Descriptions.Item>
            <Descriptions.Item label="Trạng thái">
              <Tag color={getStatusColor(viewingAssignment.status)} style={{ margin: 0 }}>
                {getStatusLabel(viewingAssignment.status, viewingAssignment.work_type)}
              </Tag>
            </Descriptions.Item>

            {isMaintenance && (
              <Descriptions.Item label="Đợt">
                {viewingAssignment.so_thu_tu_dot ? `Đợt ${viewingAssignment.so_thu_tu_dot}` : '-'}
              </Descriptions.Item>
            )}
            <Descriptions.Item label="Ngày phân công" span={isMaintenance ? 1 : 2}>
              {viewingAssignment.created_at
                ? dayjs(viewingAssignment.created_at).format(DATE_TIME_FMT)
                : '-'}
            </Descriptions.Item>

            <Descriptions.Item label="Mô tả" span={2}>
              {viewingAssignment.description || '-'}
            </Descriptions.Item>
          </Descriptions>

          <Form.Item
            name="phuong_an_khac_phuc"
            label={isMaintenance ? 'Đề xuất' : 'Phương án khắc phục'}
            style={{ marginTop: 12, marginBottom: isIncident ? 10 : 4 }}
          >
            <Input.TextArea
              rows={2}
              placeholder={isMaintenance ? 'Nhập đề xuất...' : 'Nhập phương án khắc phục...'}
              value={viewForm.getFieldValue('phuong_an_khac_phuc') || ''}
              onChange={(e) => viewForm.setFieldsValue({ phuong_an_khac_phuc: e.target.value })}
            />
          </Form.Item>

          {isIncident && (
            <Form.Item label="Ảnh biên bản kiểm tra sự cố (tối đa 3)" style={{ marginBottom: 4 }}>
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

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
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
                            style={{
                              position: 'relative',
                              width: 64,
                              height: 64,
                              border: '1px solid #d9d9d9',
                              borderRadius: 6,
                              overflow: 'hidden',
                            }}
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
                              style={{ position: 'absolute', top: 0, right: 0, minWidth: 20, height: 20, padding: 0, zIndex: 1 }}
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
                            style={{
                              position: 'relative',
                              width: 64,
                              height: 64,
                              border: '1px solid #d9d9d9',
                              borderRadius: 6,
                              overflow: 'hidden',
                            }}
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
                              style={{ position: 'absolute', top: 0, right: 0, minWidth: 20, height: 20, padding: 0, zIndex: 1 }}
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

                        {(() => {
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
                                width: 64,
                                height: 64,
                                border: '1px dashed #d9d9d9',
                                borderRadius: 6,
                                cursor: 'pointer',
                                background: '#fafafa',
                              }}
                            >
                              <PlusOutlined style={{ fontSize: 16, color: '#999' }} />
                              <span style={{ fontSize: 11, color: '#999' }}>Upload</span>
                            </label>
                          ) : null
                        })()}
                      </>
                    )
                  })()}
                </div>
              </div>
            </Form.Item>
          )}
        </Form>
      )}
    </Modal>
  )
}

export default AssignmentDetailModal
