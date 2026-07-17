import { Modal, Form, Input, Select, Row, Col, DatePicker, AutoComplete, Upload, Button, Typography } from 'antd'
import { PaperClipOutlined } from '@ant-design/icons'

const { TextArea } = Input
const { Text } = Typography

const filterSuggestOption = (inputValue, option) =>
  String(option?.value ?? '')
    .toLowerCase()
    .includes(String(inputValue || '').toLowerCase().trim())

const userSelectOptions = (users) =>
  users.map((user) => {
    const codePart = user.employee_code ? ` [${user.employee_code}]` : ''
    const deptPart = user.department ? ` (${user.department})` : ''
    const label = `${user.full_name || user.username || `User ${user.id}`}${codePart}${deptPart}`.trim()
    return {
      label,
      value: user.id,
      searchText: `${user.full_name || ''} ${user.employee_code || ''}`,
    }
  })

const ConstructionWorkFormModal = ({
  open,
  editingWork,
  form,
  users,
  buildingOptions = [],
  systemOptions = [],
  pendingFiles = [],
  existingFiles = [],
  filesToDelete = [],
  onPendingFilesChange,
  onMarkFileDelete,
  onCancel,
  onSubmit,
}) => (
  <Modal
    className="construction-work-form-modal"
    title={editingWork ? 'Chỉnh sửa Công việc Thi công' : 'Thêm Công việc Thi công Mới'}
    open={open}
    onCancel={onCancel}
    onOk={() => form.submit()}
    width={720}
    centered
    destroyOnClose
    okText="Lưu"
    cancelText="Hủy"
    styles={{ body: { overflow: 'auto', maxHeight: '70vh', padding: '12px 20px 8px' } }}
  >
    <Form form={form} layout="vertical" size="small" onFinish={onSubmit}>
      <Row gutter={12}>
        <Col span={12}>
          <Form.Item
            name="name"
            label="Mã Công Trình"
            rules={[{ required: true, message: 'Vui lòng nhập mã công trình' }]}
          >
            <Input placeholder="Nhập mã công trình" />
          </Form.Item>
        </Col>
        <Col span={12}>
          <Form.Item
            name="building_name"
            label="Công trình"
            rules={[{ required: true, message: 'Vui lòng chọn hoặc nhập tên công trình' }]}
          >
            <AutoComplete
              options={buildingOptions.map((name) => ({ value: name }))}
              placeholder="Tìm hoặc nhập công trình"
              filterOption={filterSuggestOption}
              allowClear
            />
          </Form.Item>
        </Col>
      </Row>

      <Row gutter={12}>
        <Col span={12}>
          <Form.Item name="system" label="Hệ thống">
            <AutoComplete
              options={systemOptions.map((name) => ({ value: name }))}
              placeholder="Tìm hoặc nhập hệ thống"
              filterOption={filterSuggestOption}
              allowClear
            />
          </Form.Item>
        </Col>
        <Col span={12}>
          <Form.Item name="status" label="Trạng thái" initialValue="pending">
            <Select
              options={[
                { label: 'Chưa bắt đầu', value: 'pending' },
                { label: 'Đang thực hiện', value: 'in_progress' },
                { label: 'Hoàn thành', value: 'completed' },
                { label: 'Đã hủy', value: 'cancelled' },
              ]}
            />
          </Form.Item>
        </Col>
      </Row>

      <Row gutter={12}>
        <Col span={12}>
          <Form.Item name="leader" label="Người phụ trách">
            <Select
              allowClear
              placeholder="Tìm theo tên hoặc mã NV"
              showSearch
              optionFilterProp="label"
              filterOption={(input, option) =>
                (option?.searchText ?? '').toLowerCase().includes(input.toLowerCase().trim())
              }
              options={userSelectOptions(users)}
            />
          </Form.Item>
        </Col>
        <Col span={12}>
          <Form.Item name="employee" label="Nhân viên">
            <Select
              mode="multiple"
              allowClear
              maxTagCount="responsive"
              placeholder="Tìm theo tên hoặc mã NV"
              showSearch
              optionFilterProp="label"
              filterOption={(input, option) =>
                (option?.searchText ?? '').toLowerCase().includes(input.toLowerCase().trim())
              }
              options={userSelectOptions(users)}
            />
          </Form.Item>
        </Col>
      </Row>

      <Row gutter={12}>
        <Col span={12}>
          <Form.Item name="start_date" label="Ngày bắt đầu">
            <DatePicker
              style={{ width: '100%' }}
              format="DD/MM/YYYY HH:mm"
              showTime={{ format: 'HH:mm', minuteStep: 15 }}
              needConfirm={false}
              placeholder="DD/MM/YYYY HH:mm"
            />
          </Form.Item>
        </Col>
        <Col span={12}>
          <Form.Item name="end_date" label="Ngày kết thúc">
            <DatePicker
              style={{ width: '100%' }}
              format="DD/MM/YYYY HH:mm"
              showTime={{ format: 'HH:mm', minuteStep: 15 }}
              needConfirm={false}
              placeholder="DD/MM/YYYY HH:mm"
            />
          </Form.Item>
        </Col>
      </Row>

      <Form.Item name="description" label="Mô tả" style={{ marginBottom: 8 }}>
        <TextArea rows={2} placeholder="Nhập mô tả công việc" />
      </Form.Item>

      <Form.Item label="Tài liệu đính kèm" style={{ marginBottom: 4 }}>
        {editingWork && existingFiles.length > 0 && (
          <div style={{ marginBottom: 8 }}>
            {existingFiles
              .filter((file) => !filesToDelete.includes(file.id))
              .map((file) => (
                <div
                  key={file.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 4,
                    padding: '4px 8px',
                    background: '#fafafa',
                    borderRadius: 6,
                  }}
                >
                  <Text ellipsis style={{ flex: 1, marginRight: 8 }}>
                    {file.name}
                  </Text>
                  <Button type="link" danger size="small" onClick={() => onMarkFileDelete?.(file.id)}>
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
          onChange={({ fileList }) => onPendingFilesChange?.(fileList)}
        >
          <Button icon={<PaperClipOutlined />} size="small">
            {editingWork ? 'Thêm file' : 'Chọn file'}
          </Button>
        </Upload>
      </Form.Item>
    </Form>
  </Modal>
)

export default ConstructionWorkFormModal
