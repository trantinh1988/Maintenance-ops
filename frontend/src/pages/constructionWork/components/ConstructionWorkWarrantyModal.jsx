import { Drawer, Form, Input, DatePicker, Row, Col, Button, Space } from 'antd'
import WarrantyMonthsField from '../../warranty/components/WarrantyMonthsField'
import { WARRANTY_MONTHS_MAX, WARRANTY_MONTHS_MIN } from '../../warranty/constants'

const { TextArea } = Input

const ConstructionWorkWarrantyModal = ({
  open,
  work,
  form,
  onCancel,
  onSubmit,
  confirming = false,
  isMobile = false,
}) => {
  const colSpan = isMobile ? 24 : 12

  return (
    <Drawer
      className={`construction-work-form-drawer${isMobile ? ' project-mobile-form-drawer' : ''}`}
      title="Chuyển sang công trình bảo hành"
      open={open}
      onClose={onCancel}
      destroyOnClose
      placement={isMobile ? 'bottom' : 'right'}
      height={isMobile ? '92%' : undefined}
      width={isMobile ? '100%' : 'min(720px, 96vw)'}
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={onCancel}>Đóng</Button>
          <Button type="primary" loading={confirming} onClick={() => form.submit()}>
            Chuyển bảo hành
          </Button>
        </Space>
      }
    >
      <Form form={form} layout="vertical" size="small" onFinish={onSubmit}>
        <Row gutter={12}>
          <Col span={colSpan}>
            <Form.Item label="Mã Công Trình">
              <Input value={work?.name || ''} disabled />
            </Form.Item>
          </Col>
          <Col span={colSpan}>
            <Form.Item label="Tên Công Trình">
              <Input value={work?.building_name || work?.name || ''} disabled />
            </Form.Item>
          </Col>
        </Row>

        <Row gutter={12}>
          <Col span={colSpan}>
            <Form.Item name="address" label="Địa chỉ">
              <Input placeholder="Địa chỉ công trình bảo hành" />
            </Form.Item>
          </Col>
          <Col span={colSpan}>
            <Form.Item name="system" label="Hệ thống">
              <Input placeholder="Hệ thống (tùy chọn)" />
            </Form.Item>
          </Col>
        </Row>

        <Row gutter={12}>
          <Col span={colSpan}>
            <Form.Item name="contact_person" label="Người liên hệ">
              <Input placeholder="Người liên hệ" />
            </Form.Item>
          </Col>
          <Col span={colSpan}>
            <Form.Item name="contact_phone" label="Số điện thoại">
              <Input placeholder="Số điện thoại" />
            </Form.Item>
          </Col>
        </Row>

        <Row gutter={12}>
          <Col span={colSpan}>
            <Form.Item
              name="warranty_months"
              label="Thời gian bảo hành"
              rules={[
                { required: true, message: 'Vui lòng chọn thời gian bảo hành' },
                {
                  type: 'number',
                  min: WARRANTY_MONTHS_MIN,
                  max: WARRANTY_MONTHS_MAX,
                  message: `Thời gian bảo hành từ ${WARRANTY_MONTHS_MIN} đến ${WARRANTY_MONTHS_MAX} tháng`,
                },
              ]}
            >
              <WarrantyMonthsField />
            </Form.Item>
          </Col>
          <Col span={colSpan}>
            <Form.Item
              name="start_date"
              label="Ngày bắt đầu bảo hành"
              rules={[{ required: true, message: 'Vui lòng chọn ngày bắt đầu' }]}
            >
              <DatePicker
                format="DD/MM/YYYY"
                style={{ width: '100%' }}
                placeholder="DD/MM/YYYY"
                inputReadOnly={isMobile}
              />
            </Form.Item>
          </Col>
        </Row>

        <Form.Item name="content" label="Nội dung bảo hành" style={{ marginBottom: 4 }}>
          <TextArea rows={2} placeholder="Phạm vi / nội dung bảo hành" />
        </Form.Item>
      </Form>
    </Drawer>
  )
}

export default ConstructionWorkWarrantyModal
