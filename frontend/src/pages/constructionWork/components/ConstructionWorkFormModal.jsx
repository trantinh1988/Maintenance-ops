import { Modal, Form, Input, Select, Row, Col, DatePicker } from 'antd'

const { TextArea } = Input

const ConstructionWorkFormModal = ({
  open,
  editingWork,
  form,
  users,
  onCancel,
  onSubmit,
}) => (
  <Modal
    title={editingWork ? 'Chỉnh sửa Công việc Thi công' : 'Thêm Công việc Thi công Mới'}
    open={open}
    onCancel={onCancel}
    onOk={() => form.submit()}
    width={800}
    destroyOnClose
  >
    <Form form={form} layout="vertical" onFinish={onSubmit}>
      <Form.Item
        name="name"
        label="Tên công việc"
        rules={[{ required: true, message: 'Vui lòng nhập tên công việc' }]}
      >
        <Input placeholder="Nhập tên công việc" />
      </Form.Item>

      <Form.Item
        name="building_name"
        label="Công trình"
        rules={[{ required: true, message: 'Vui lòng nhập tên công trình' }]}
      >
        <Input placeholder="Nhập tên công trình" allowClear />
      </Form.Item>

      <Form.Item name="system" label="Hệ thống">
        <Input placeholder="Nhập tên hệ thống" />
      </Form.Item>

      <Form.Item
        name="leader"
        label="Người phụ trách"
        rules={[{ required: true, message: 'Vui lòng chọn người phụ trách' }]}
      >
        <Select
          placeholder="Chọn người phụ trách (tìm theo tên hoặc mã NV)"
          showSearch
          optionFilterProp="label"
          filterOption={(input, option) =>
            (option?.searchText ?? '').toLowerCase().includes(input.toLowerCase().trim())
          }
          options={users.map((user) => {
            const codePart = user.employee_code ? ` [${user.employee_code}]` : ''
            const deptPart = user.department ? ` (${user.department})` : ''
            const label = `${user.full_name || user.username || `User ${user.id}`}${codePart}${deptPart}`.trim()
            return { label, value: user.id, searchText: `${user.full_name || ''} ${user.employee_code || ''}` }
          })}
        />
      </Form.Item>

      <Form.Item
        name="employee"
        label="Nhân viên"
        rules={[{ required: true, message: 'Vui lòng chọn ít nhất một nhân viên' }]}
      >
        <Select
          mode="multiple"
          placeholder="Chọn nhân viên (tìm theo tên hoặc mã NV)"
          showSearch
          optionFilterProp="label"
          filterOption={(input, option) =>
            (option?.searchText ?? '').toLowerCase().includes(input.toLowerCase().trim())
          }
          options={users.map((user) => {
            const codePart = user.employee_code ? ` [${user.employee_code}]` : ''
            const deptPart = user.department ? ` (${user.department})` : ''
            const label = `${user.full_name || user.username || `User ${user.id}`}${codePart}${deptPart}`.trim()
            return { label, value: user.id, searchText: `${user.full_name || ''} ${user.employee_code || ''}` }
          })}
        />
      </Form.Item>

      <Row gutter={16}>
        <Col span={12}>
          <Form.Item
            name="start_date"
            label="Ngày bắt đầu"
            rules={[{ required: true, message: 'Vui lòng chọn ngày bắt đầu' }]}
          >
            <DatePicker
              style={{ width: '100%' }}
              format="DD/MM/YYYY HH:mm"
              showTime={{ format: 'HH:mm', minuteStep: 15 }}
              needConfirm={false}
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
            />
          </Form.Item>
        </Col>
      </Row>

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

      <Form.Item name="description" label="Mô tả">
        <TextArea rows={4} placeholder="Nhập mô tả công việc" />
      </Form.Item>
    </Form>
  </Modal>
)

export default ConstructionWorkFormModal
