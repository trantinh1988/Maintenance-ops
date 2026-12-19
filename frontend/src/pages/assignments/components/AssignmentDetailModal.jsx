import { Button, Drawer, Form, Image, Input, Space, Tag, Typography } from 'antd'
import { Link } from 'react-router-dom'
import { CustomerValue, customerDiffers } from '../../../components/customers/SiteCustomerCell'
import { CheckOutlined, EditOutlined, PlusOutlined, SaveOutlined, TeamOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { formatStaffingLaborStats } from '../staffingUtils'
import { MAINTENANCE_STEPS, describeMaintenanceDue, maintenanceListRow, maintenanceStep } from '../maintenanceQueueModel'
import DailyLaborDetailPanel from './DailyLaborDetailPanel'
import SourceTaskStrip from '../../tasks/SourceTaskStrip'
import StepProgress from '../../../components/workQueue/StepProgress'
import { ExportMenu, FormDrawerFooter, FormSection, StatusTag } from '../../../components/ui'
import { useMobilePhotoPreview } from '../../../components/photoPreview/MobilePhotoPreview'
import CompletionInfo from '../../../components/workCompletion/CompletionInfo'
import PlanBaselineInfo from '../../../components/workCompletion/PlanBaselineInfo'

const { Text } = Typography
const DATE_TIME_FMT = 'DD/MM/YYYY HH:mm'

/**
 * Drawer "Chi tiết phân công" (Điều phối bảo trì). Đầu drawer = công trình · hệ thống · đợt, nhãn hạn và
 * 4 bước như hàng đợi; khối Thông tin · Nhân sự & ngày công · Đề xuất. Sửa / Hoàn thành / Lưu đề xuất / Xuất
 * gọi handler của trang (không tự lưu gì khác).
 */
const AssignmentDetailModal = ({
  open,
  viewingAssignment,
  viewForm,
  buildings,
  buildingsTree,
  getWorkTypeLabel,
  getStatusColor,
  getStatusLabel,
  canEdit = false,
  onClose,
  onSave,
  onEdit,
  onComplete,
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
  isMobile = false,
}) => {
  const mobilePreview = useMobilePhotoPreview()
  const getUrl = (img) => (img ? (img.startsWith('http') ? img : `${mediaBaseUrl}${img}`) : null)
  const record = viewingAssignment

  const resolveZoneName = () => {
    if (!record) return null
    if (record.zone_name) return record.zone_name

    const building = buildings.find((b) => b.id === record.building)
    if (!building) return null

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

    return findZone(buildingsTree)
  }

  const formatDateTime = (value) =>
    value && dayjs(value).isValid() ? dayjs(value).format(DATE_TIME_FMT) : null

  const isIncident = record?.work_type === 'incident'
  const isMaintenance = record?.work_type === 'maintenance'
  const isActive = record?.status === 'in_progress' || record?.status === 'active'
  const startText = formatDateTime(record?.execution_date)
  const endText = formatDateTime(record?.end_date)
  const staff = (record?.assignments || []).filter((a) => a?.user_name)
  const labor = record
    ? formatStaffingLaborStats(record.daily_staffing, {
      startDate: record.execution_date,
      endDate: record.end_date,
      poolSize: record.assignments?.length || 0,
    })
    : null
  const due = isMaintenance && record ? describeMaintenanceDue(record) : null

  const title = record
    ? [
      record.building_name || 'Công trình',
      record.system_type_name,
      isMaintenance && record.so_thu_tu_dot
        ? `Đợt ${record.so_thu_tu_dot}${record.makeup_schedule_id ? ' (làm bù HĐ cũ)' : ''}`
        : null,
    ].filter(Boolean).join(' · ')
    : 'Chi tiết phân công'
  const subtitle = record
    ? [record.category_name, resolveZoneName(), isMaintenance ? null : getWorkTypeLabel(record.work_type)].filter(Boolean).join(' · ')
    : ''

  // Mobile = cùng kiểu chi tiết Sự cố (2026-11-19): «Sửa» ở góc trên, chân chỉ một nút chính theo bước —
  // chưa có nhân sự → Phân công (mở form để xếp lưới), đang làm có người → Xác nhận hoàn thành.
  // «Lưu đề xuất» nằm ngay dưới ô Đề xuất; đóng bằng nút × của Drawer.
  const needsStaff = canEdit && onEdit && isActive && isMaintenance && staff.length === 0
  const mobileFooter = needsStaff ? (
    <Button type="primary" block size="large" icon={<TeamOutlined />} onClick={() => onEdit(record)}>
      Phân công
    </Button>
  ) : canEdit && onComplete && isActive ? (
    <Button type="primary" block size="large" icon={<CheckOutlined />} onClick={() => onComplete(record)}>
      Xác nhận hoàn thành
    </Button>
  ) : null

  const footer = isMobile ? mobileFooter : (
    <FormDrawerFooter
      summary={record?.created_at ? (
        <Text type="secondary" style={{ fontSize: 12 }}>
          Phân công lúc {dayjs(record.created_at).format(DATE_TIME_FMT)}
        </Text>
      ) : null}
    >
      <Button onClick={onClose}>Đóng</Button>
      {canEdit && onEdit && (
        <Button icon={<EditOutlined />} onClick={() => onEdit(record)}>Sửa</Button>
      )}
      <Button icon={<SaveOutlined />} onClick={onSave}>
        {isMaintenance ? 'Lưu đề xuất' : 'Lưu'}
      </Button>
      {canEdit && onComplete && isActive && (
        // Hộp «Xác nhận hoàn thành» (giờ thực tế) do trang mở — components/workCompletion
        <Button type="primary" icon={<CheckOutlined />} onClick={() => onComplete(record)}>Xác nhận hoàn thành</Button>
      )}
    </FormDrawerFooter>
  )

  return (
    <Drawer
      className={`assignments-detail-drawer${isMobile ? ' mnt-form-drawer' : ''}`}
      title={(
        <div className="assignments-detail-title">
          <span className="assignments-detail-title-main">{title}</span>
          {subtitle && <span className="assignments-detail-title-sub">{subtitle}</span>}
        </div>
      )}
      extra={record ? (
        <Space size={6}>
          {isMobile && canEdit && onEdit && (
            <Button size="small" icon={<EditOutlined />} onClick={() => onEdit(record)}>Sửa</Button>
          )}
          <ExportMenu
            items={[
              { key: 'excel', label: 'Xuất Excel', onClick: onExportExcel },
              { key: 'pdf', label: 'Xuất PDF', onClick: onExportPDF },
              { key: 'print', label: 'In', onClick: onPrint },
            ]}
          />
        </Space>
      ) : null}
      open={open}
      onClose={onClose}
      destroyOnClose
      width={isMobile ? '100%' : 'min(720px, 96vw)'}
      footer={footer}
    >
      {record && (
        <Form form={viewForm} layout="vertical" size="small">
          <div className="assignments-detail-status">
            {isMaintenance ? (
              // Bảo trì: nhãn = bước 4 bước (status thô của việc đã điều phối luôn là «Đang làm»)
              <StatusTag tone={maintenanceListRow(record).stepTone}>{maintenanceListRow(record).stepLabel}</StatusTag>
            ) : (
              <StatusTag status={record.status === 'active' ? 'in_progress' : record.status}>
                {getStatusLabel(record.status, record.work_type)}
              </StatusTag>
            )}
            {due && <StatusTag tone={due.tone} title={due.title}>{due.text}</StatusTag>}
          </div>
          {isMaintenance && (
            <div className="assignments-detail-steps">
              <StepProgress steps={MAINTENANCE_STEPS} current={maintenanceStep(record)} showLabels />
            </div>
          )}

          {isMaintenance && record.id ? (
            <SourceTaskStrip sourceType="maintenance" sourceId={record.id} />
          ) : null}
          {record.id ? (
            isMaintenance
              ? <PlanBaselineInfo kind="maintenance" id={record.id} />
              : (record.incident_id ? <PlanBaselineInfo kind="incident" id={record.incident_id} /> : null)
          ) : null}
          {['completed', 'done'].includes(record.status) && record.id ? (
            isMaintenance
              ? <CompletionInfo kind="maintenance" id={record.id} />
              : (record.incident_id ? <CompletionInfo kind="incident" id={record.incident_id} /> : null)
          ) : null}

          <FormSection step={1} title="Thông tin">
            <div className="assignments-detail-grid">
              <div>
                <div className="assignments-detail-label">Bắt đầu</div>
                <div className="assignments-detail-value">{startText || '—'}</div>
              </div>
              <div>
                <div className="assignments-detail-label">Kết thúc</div>
                <div className="assignments-detail-value">{endText || '—'}</div>
              </div>
              {record.customer && (
                <div className="assignments-detail-wide">
                  <div className="assignments-detail-label">Khách hàng</div>
                  <div className="assignments-detail-value">
                    {/* Trùng tên công trình (tiêu đề) → chỉ mã KH */}
                    {customerDiffers(record.customer, record.building_name)
                      ? <CustomerValue customer={record.customer} />
                      : <Link to={`/customers/${record.customer.id}`}>{record.customer.code}</Link>}
                  </div>
                </div>
              )}
              {isIncident && record.incident_title && (
                <div className="assignments-detail-wide">
                  <div className="assignments-detail-label">Tiêu đề</div>
                  <div className="assignments-detail-value">{record.incident_title}</div>
                </div>
              )}
              <div className="assignments-detail-wide">
                <div className="assignments-detail-label">Mô tả</div>
                <div className="assignments-detail-text">{record.description || '—'}</div>
              </div>
            </div>
          </FormSection>

          <FormSection
            step={2}
            title="Nhân sự & ngày công"
            description={labor ? `${labor.totalLabel} · ${labor.headcountDisplay}${labor.note ? ` · ${labor.note}` : ''}` : null}
          >
            <div className="assignments-detail-grid">
              <div>
                <div className="assignments-detail-label">Người phụ trách</div>
                <div className="assignments-detail-value">{record.leader_name || '—'}</div>
              </div>
              <div>
                <div className="assignments-detail-label">Nhân viên</div>
                {staff.length > 0 ? (
                  <Space size={[4, 4]} wrap>
                    {staff.map((a) => <Tag key={a.user_id} style={{ margin: 0 }}>{a.user_name}</Tag>)}
                  </Space>
                ) : <div className="assignments-detail-value">—</div>}
              </div>
            </div>
            <DailyLaborDetailPanel record={record} />
          </FormSection>

          <FormSection step={3} title={isMaintenance ? 'Đề xuất' : 'Phương án khắc phục'}>
            <Form.Item name="phuong_an_khac_phuc" style={{ marginBottom: isIncident ? 10 : 0 }}>
              <Input.TextArea
                rows={3}
                placeholder={isMaintenance ? 'Nhập đề xuất cho công trình / hệ thống…' : 'Nhập phương án khắc phục...'}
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
                        [record.inspection_image, 0],
                        [record.inspection_image_2, 1],
                        [record.inspection_image_3, 2],
                      ]
                        .filter(([img]) => img)
                        .filter(([, slotIdx]) => !removed[slotIdx])

                      return (
                        <>
                          {serverList.map(([img, slotIdx]) => (
                            <div key={`s-${slotIdx}`} className="assignments-detail-thumb">
                              <Image
                                src={getUrl(img)}
                                alt={`Ảnh biên bản ${slotIdx + 1}`}
                                style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'pointer' }}
                                preview={{ mask: 'Xem ảnh', ...mobilePreview }}
                              />
                              <Button
                                type="text"
                                danger
                                size="small"
                                className="assignments-detail-thumb-remove"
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
                            <div key={`n-${i}`} className="assignments-detail-thumb">
                              <Image
                                src={f.preview}
                                alt={`Ảnh mới ${i + 1}`}
                                style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'pointer' }}
                                preview={{ mask: 'Xem ảnh', ...mobilePreview }}
                              />
                              <Button
                                type="text"
                                danger
                                size="small"
                                className="assignments-detail-thumb-remove"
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
                              record.inspection_image,
                              record.inspection_image_2,
                              record.inspection_image_3,
                            ].filter((img, i) => img && !removed[i]).length
                            const total = serverCount + inspectionImageFiles.length

                            return total < 3 ? (
                              <label htmlFor="detail-inspection-image-input" className="assignments-detail-thumb-add">
                                <PlusOutlined style={{ fontSize: 16 }} />
                                <span style={{ fontSize: 11 }}>Upload</span>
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
            {isMobile && (
              <Button icon={<SaveOutlined />} block style={{ marginTop: 10 }} onClick={onSave}>
                {isMaintenance ? 'Lưu đề xuất' : 'Lưu'}
              </Button>
            )}
          </FormSection>
        </Form>
      )}
    </Drawer>
  )
}

export default AssignmentDetailModal
