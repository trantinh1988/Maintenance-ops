import CustomerSelect from '../../../components/customers/CustomerSelect'
import useCustomerSite from '../../../components/customers/useCustomerSite'
import { Alert, AutoComplete, Button, Col, Drawer, Form, Input, Row, Select, Typography, Upload, message } from 'antd'
import { PaperClipOutlined } from '@ant-design/icons'
import DateTimeField from '../../../components/ui/DateTimeField'
import { FormDrawerFooter, FormSection, StatusTag } from '../../../components/ui'
import { projectStatusOptionsFor } from '../constants'
import { statusLabel, statusTone } from './projectListModel'

const { TextArea } = Input
const { Text } = Typography

const sameText = (a, b) =>
  String(a || '').trim().replace(/\s+/g, ' ').toLowerCase() === String(b || '').trim().replace(/\s+/g, ' ').toLowerCase()

/**
 * Form thêm / sửa dự án — 3 khối: Thông tin dự án · Phụ trách & thời gian (ô Phụ trách đứng đầu,
 * cảnh báo khi người đó chưa liên kết Telegram) · Phạm vi & tài liệu.
 * Trạng thái chỉ chọn khi tạo mới; khi sửa chỉ hiện (đổi trạng thái qua thẻ trạng thái trên danh sách
 * hoặc nút trên trang dự án — có hỏi xác nhận, backend kiểm bước chuyển).
 */
const ProjectFormDrawer = ({
  open,
  form,
  editingProject,
  isMobile,
  lockOwnManager,
  projectManagerOptions,
  leadUsersById,
  buildingSuggestOptions,
  existingFiles,
  filesToDelete,
  pendingFiles,
  onPendingFilesChange,
  onMarkFileDelete,
  onBuildingSelect,
  onBuildingChange,
  onSubmit,
  onClose,
  submitting,
}) => {
  const leadId = Form.useWatch('project_manager', form)
  const customerSite = useCustomerSite(form, {
    name: 'building_name', address: 'address', contact: 'contact_person', phone: 'contact_phone',
  })
  const start = Form.useWatch('start_date', form)
  const end = Form.useWatch('planned_end_date', form)
  const scope = Form.useWatch('work_scope', form)
  const note = Form.useWatch('description', form)

  const lead = leadId ? leadUsersById?.get?.(Number(leadId)) : null
  const leadName = lead?.full_name || projectManagerOptions?.find((o) => o.value === Number(leadId))?.label
  const days = start && end && !end.isBefore(start, 'day') ? end.diff(start, 'day') + 1 : null
  const half = isMobile ? 24 : 12

  return (
    <Drawer
      className={isMobile ? 'project-mobile-form-drawer' : undefined}
      title={editingProject ? `Cập nhật dự án ${editingProject.code || ''}` : 'Thêm dự án mới'}
      open={open}
      onClose={onClose}
      placement={isMobile ? 'bottom' : 'right'}
      height={isMobile ? '94%' : undefined}
      width={isMobile ? '100%' : 'min(720px, 96vw)'}
      destroyOnClose
      footer={
        <FormDrawerFooter
          summary={
            <span>
              {days ? `${days} ngày` : 'Chưa đủ ngày bắt đầu / kết thúc'}
              {' · '}
              {leadName ? `Phụ trách: ${String(leadName).split(' · ')[0]}` : 'Chưa có người phụ trách'}
            </span>
          }
        >
          <Button onClick={onClose}>Hủy</Button>
          <Button type="primary" loading={submitting} onClick={() => form.submit()}>
            {editingProject ? 'Lưu thay đổi' : 'Tạo dự án'}
          </Button>
        </FormDrawerFooter>
      }
    >
      <Form form={form} layout="vertical" onFinish={onSubmit}>
        <FormSection title="Thông tin dự án">
          <Row gutter={16}>
            <Col span={isMobile ? 24 : 8}>
              <Form.Item name="code" label="Mã dự án" rules={[{ required: true, whitespace: true, message: 'Nhập mã dự án' }]}>
                <Input placeholder="VD: DH26/0564" />
              </Form.Item>
            </Col>
            <Col span={isMobile ? 24 : 16}>
              <Form.Item name="name" label="Tên dự án" rules={[{ required: true, whitespace: true, message: 'Nhập tên dự án' }]}>
                <Input placeholder="VD: Lắp đặt camera Coopmart Thủ Thừa" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="customer_id" label="Khách hàng (chủ đầu tư)">
            <CustomerSelect onCustomer={customerSite.onCustomer} />
          </Form.Item>
          <Row gutter={16}>
            <Col span={half}>
              <Form.Item
                name="building_name"
                label="Công trình"
                extra={customerSite.siteHint || 'Chọn công trình có sẵn để tự lấy địa chỉ'}
              >
                <AutoComplete
                  options={customerSite.current
                    ? customerSite.groupSiteOptions((buildingSuggestOptions || []).map((o) => o.value))
                    : buildingSuggestOptions}
                  placeholder="Tìm hoặc nhập tên công trình"
                  allowClear
                  filterOption={(inputValue, option) =>
                    String(option?.value ?? '').toLowerCase().includes(String(inputValue || '').toLowerCase().trim())
                  }
                  onSelect={(v, o) => {
                    onBuildingSelect?.(v, o)
                    customerSite.onSiteChosen(v)
                  }}
                  onBlur={() => customerSite.onSiteChosen(form.getFieldValue('building_name'))}
                  onChange={onBuildingChange}
                />
              </Form.Item>
            </Col>
            <Col span={half}>
              <Form.Item name="address" label="Địa chỉ">
                <Input placeholder="Địa chỉ công trình" />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={half}>
              <Form.Item name="contact_person" label="Người liên hệ (chủ đầu tư)">
                <Input placeholder="Tên người liên hệ" />
              </Form.Item>
            </Col>
            <Col span={half}>
              <Form.Item name="contact_phone" label="Số điện thoại">
                <Input placeholder="Số điện thoại" />
              </Form.Item>
            </Col>
          </Row>
        </FormSection>

        <FormSection title="Phụ trách & thời gian">
          <Form.Item
            name="project_manager"
            label="Phụ trách dự án"
            extra={lockOwnManager ? 'Bạn là người phụ trách dự án này' : 'Nhân viên chịu trách nhiệm chính — nhận việc qua Bảng công việc / Telegram, cập nhật tiến độ'}
          >
            <Select
              placeholder="Chọn người phụ trách"
              allowClear={!lockOwnManager}
              disabled={lockOwnManager}
              showSearch
              optionFilterProp="label"
              options={projectManagerOptions}
            />
          </Form.Item>
          {lead && lead.telegram_linked === false && (
            <Alert
              type="warning"
              showIcon
              className="pl-form-alert"
              message={`${lead.full_name} chưa liên kết Telegram`}
              description="Người này sẽ không nhận tin giao việc / nhắc việc qua bot. Liên kết ở trang Nhân sự → sửa hồ sơ → Liên kết Telegram."
            />
          )}
          <Row gutter={16}>
            <Col span={half}>
              <Form.Item name="start_date" label="Ngày bắt đầu">
                <DateTimeField style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
            <Col span={half}>
              <Form.Item
                name="planned_end_date"
                label="Ngày kết thúc dự kiến"
                dependencies={['start_date']}
                extra={days ? `Thời gian thực hiện: ${days} ngày` : null}
                rules={[
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      const s = getFieldValue('start_date')
                      if (!value || !s || !value.isBefore(s, 'day')) return Promise.resolve()
                      return Promise.reject(new Error('Ngày kết thúc dự kiến không được nhỏ hơn ngày bắt đầu'))
                    },
                  }),
                ]}
              >
                <DateTimeField style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
          </Row>
          {editingProject ? (
            <Form.Item label="Trạng thái" extra="Đổi trạng thái bằng thẻ trạng thái trên danh sách hoặc nút Bắt đầu / Gửi nghiệm thu / Nghiệm thu trên trang dự án.">
              <StatusTag tone={statusTone(editingProject.status)}>{statusLabel(editingProject.status)}</StatusTag>
            </Form.Item>
          ) : (
            <Form.Item name="status" label="Trạng thái ban đầu">
              <Select options={projectStatusOptionsFor(null)} />
            </Form.Item>
          )}
        </FormSection>

        <FormSection title="Phạm vi & tài liệu">
          <Form.Item name="work_scope" label="Phạm vi công việc">
            <TextArea rows={3} placeholder="Hạng mục thi công / lắp đặt (VD: Camera, cửa từ, chống sét lan truyền…)" />
          </Form.Item>
          <Form.Item
            name="description"
            label="Ghi chú nội bộ"
            extra={note && sameText(note, scope) ? 'Đang trùng nội dung với Phạm vi công việc — có thể để trống.' : 'Thông tin chỉ dùng nội bộ: điều kiện thi công, lưu ý với chủ đầu tư…'}
          >
            <TextArea rows={2} />
          </Form.Item>
          <Form.Item label="Tài liệu đính kèm" extra="File lưu riêng theo dự án, hiển thị trong tab Tài liệu">
            {editingProject && existingFiles.length > 0 && (
              <div className="pl-form-files">
                {existingFiles
                  .filter((file) => !filesToDelete.includes(file.id))
                  .map((file) => (
                    <div key={file.id} className="pl-form-file">
                      <Text ellipsis style={{ flex: 1, marginRight: 8 }}>{file.name}</Text>
                      <Button type="link" danger size="small" onClick={() => onMarkFileDelete(file.id)}>
                        Xóa
                      </Button>
                    </div>
                  ))}
              </div>
            )}
            <Upload
              multiple
              beforeUpload={() => false}
              fileList={pendingFiles}
              onChange={({ fileList }) => onPendingFilesChange(fileList)}
            >
              <Button icon={<PaperClipOutlined />}>{editingProject ? 'Thêm file' : 'Chọn file'}</Button>
            </Upload>
          </Form.Item>
        </FormSection>
      </Form>
    </Drawer>
  )
}

export default ProjectFormDrawer
