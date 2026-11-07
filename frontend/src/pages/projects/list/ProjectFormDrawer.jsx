import { AutoComplete, Button, Col, Drawer, Form, Input, Row, Select, Space, Typography, Upload } from 'antd'
import { PaperClipOutlined } from '@ant-design/icons'
import DateTimeField from '../../../components/ui/DateTimeField'
import { projectStatusOptionsFor } from '../constants'

const { TextArea } = Input
const { Text } = Typography

/**
 * Form thêm / sửa dự án. Trạng thái chỉ cho chọn bước hợp lệ (backend kiểm tra lại);
 * Nghiệm thu / Đóng nên làm từ bảng tiến độ hoặc thẻ trạng thái để có xác nhận.
 */
const ProjectFormDrawer = ({
  open,
  form,
  editingProject,
  isMobile,
  lockOwnManager,
  projectManagerOptions,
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
}) => (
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
      <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
        <Button onClick={onClose}>Đóng</Button>
        <Button type="primary" loading={submitting} onClick={() => form.submit()}>
          Lưu
        </Button>
      </Space>
    }
  >
    <Form form={form} layout="vertical" onFinish={onSubmit}>
      <Row gutter={16}>
        <Col span={isMobile ? 24 : 12}>
          <Form.Item name="code" label="Mã dự án" rules={[{ required: true, whitespace: true, message: 'Nhập mã dự án' }]}>
            <Input placeholder="VD: DA-2026-001" />
          </Form.Item>
        </Col>
        <Col span={isMobile ? 24 : 12}>
          <Form.Item name="name" label="Tên dự án" rules={[{ required: true, whitespace: true, message: 'Nhập tên dự án' }]}>
            <Input placeholder="Tên công trình dự án" />
          </Form.Item>
        </Col>
      </Row>

      <Form.Item name="building_name" label="Tên công trình">
        <AutoComplete
          options={buildingSuggestOptions}
          placeholder="Tìm hoặc nhập tên công trình"
          allowClear
          filterOption={(inputValue, option) =>
            String(option?.value ?? '').toLowerCase().includes(String(inputValue || '').toLowerCase().trim())
          }
          onSelect={onBuildingSelect}
          onChange={onBuildingChange}
        />
      </Form.Item>

      <Form.Item name="address" label="Địa chỉ" extra="Công trình có sẵn: tự lấy địa chỉ. Công trình mới: nhập tay.">
        <Input placeholder="Địa chỉ công trình" />
      </Form.Item>

      <Row gutter={16}>
        <Col span={isMobile ? 24 : 12}>
          <Form.Item name="contact_person" label="Người liên hệ">
            <Input placeholder="Nhập tên người liên hệ" />
          </Form.Item>
        </Col>
        <Col span={isMobile ? 24 : 12}>
          <Form.Item name="contact_phone" label="Số điện thoại">
            <Input placeholder="Nhập số điện thoại" />
          </Form.Item>
        </Col>
      </Row>

      <Row gutter={16}>
        <Col span={isMobile ? 24 : 12}>
          <Form.Item name="start_date" label="Ngày bắt đầu">
            <DateTimeField style={{ width: '100%' }} format="DD/MM/YYYY" />
          </Form.Item>
        </Col>
        <Col span={isMobile ? 24 : 12}>
          <Form.Item
            name="planned_end_date"
            label="Ngày kết thúc dự kiến"
            dependencies={['start_date']}
            rules={[
              ({ getFieldValue }) => ({
                validator(_, value) {
                  const start = getFieldValue('start_date')
                  if (!value || !start || !value.isBefore(start, 'day')) return Promise.resolve()
                  return Promise.reject(new Error('Ngày kết thúc dự kiến không được nhỏ hơn ngày bắt đầu'))
                },
              }),
            ]}
          >
            <DateTimeField style={{ width: '100%' }} format="DD/MM/YYYY" />
          </Form.Item>
        </Col>
      </Row>

      <Row gutter={16}>
        <Col span={isMobile ? 24 : 12}>
          <Form.Item
            name="status"
            label="Trạng thái"
            extra={editingProject ? 'Chỉ hiện các bước chuyển hợp lệ' : null}
          >
            <Select options={projectStatusOptionsFor(editingProject?.status)} />
          </Form.Item>
        </Col>
        <Col span={isMobile ? 24 : 12}>
          <Form.Item name="project_manager" label="Quản lý dự án">
            <Select
              placeholder="Chọn người quản lý"
              allowClear={!lockOwnManager}
              disabled={lockOwnManager}
              showSearch
              optionFilterProp="label"
              options={projectManagerOptions}
            />
          </Form.Item>
        </Col>
      </Row>

      <Form.Item name="work_scope" label="Phạm vi công việc">
        <TextArea rows={2} placeholder="Mô tả phạm vi thi công / triển khai" />
      </Form.Item>

      <Form.Item name="description" label="Mô tả">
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
    </Form>
  </Drawer>
)

export default ProjectFormDrawer
