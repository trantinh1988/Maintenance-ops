import {
  Button,
  Col,
  Divider,
  Drawer,
  Form,
  Input,
  Row,
  Select,
  Space,
} from 'antd'
import { SaveOutlined } from '@ant-design/icons'
import useIsMobile from '../../../hooks/useIsMobile'
import { PRIORITY_OPTIONS } from '../utils'

const { TextArea } = Input

export default function IncidentFormDrawer({
  open,
  form,
  selectedIncident,
  categories = [],
  formFilteredZones = [],
  formFilteredBuildings = [],
  formSystemTypeOptions = [],
  equipmentOptions = [],
  selectedCategory,
  selectedZone,
  selectedBuildingInForm,
  selectedSystemTypeInForm,
  onClose,
  onSubmit,
  onCategoryChange,
  onZoneChange,
  onBuildingChange,
  onSystemChange,
}) {
  const isMobile = useIsMobile()
  const isEdit = !!selectedIncident?.id
  const title = isEdit ? 'Sửa sự cố' : 'Ghi nhận sự cố mới'

  return (
    <Drawer
      title={title}
      open={open}
      onClose={onClose}
      width={isMobile ? '100%' : 560}
      destroyOnClose={false}
      className="incident-form-drawer mnt-form-drawer"
      footer={(
        <div className="incident-drawer-footer">
          <Space>
            <Button onClick={onClose}>Hủy</Button>
            <Button type="primary" icon={<SaveOutlined />} onClick={() => form.submit()}>
              {isEdit ? 'Cập nhật' : 'Ghi nhận'}
            </Button>
          </Space>
        </div>
      )}
    >
      <Form form={form} layout="vertical" onFinish={onSubmit} className="incident-form">
        <div className="incident-drawer-section">
          <div className="incident-drawer-section-title">Vị trí & hệ thống</div>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="category_id"
                label="Danh mục"
                rules={[{ required: true, message: 'Vui lòng chọn danh mục' }]}
              >
                <Select
                  placeholder="Chọn danh mục"
                  onChange={onCategoryChange}
                  showSearch
                  optionFilterProp="label"
                  options={categories.map((c) => ({ value: c.id, label: c.name }))}
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="zone_id"
                label="Khu vực"
                rules={[{ required: true, message: 'Vui lòng chọn khu vực' }]}
              >
                <Select
                  placeholder="Chọn khu vực"
                  onChange={onZoneChange}
                  disabled={!selectedCategory}
                  showSearch
                  optionFilterProp="label"
                  options={formFilteredZones.map((z) => ({ value: z.id, label: z.name }))}
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="building_id"
                label="Công trình"
                rules={[{ required: true, message: 'Vui lòng chọn công trình' }]}
              >
                <Select
                  placeholder="Chọn công trình"
                  onChange={onBuildingChange}
                  disabled={!selectedZone}
                  showSearch
                  optionFilterProp="label"
                  options={formFilteredBuildings.map((b) => ({ value: b.id, label: b.name }))}
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="system_type_id"
                label="Hệ thống"
                rules={[{ required: true, message: 'Vui lòng chọn hệ thống' }]}
              >
                <Select
                  placeholder="Chọn hệ thống"
                  onChange={onSystemChange}
                  disabled={formSystemTypeOptions.length === 0}
                  showSearch
                  optionFilterProp="label"
                  options={formSystemTypeOptions.map((s) => ({ value: s.id, label: s.name }))}
                />
              </Form.Item>
            </Col>
            <Col span={24}>
              <Form.Item name="equipment_ids" label="Thiết bị (nếu có)">
                <Select
                  mode="multiple"
                  placeholder={
                    !selectedBuildingInForm || !selectedSystemTypeInForm
                      ? 'Chọn công trình và hệ thống trước'
                      : equipmentOptions.length === 0
                        ? 'Không có thiết bị cho hệ thống này'
                        : 'Chọn thiết bị liên quan'
                  }
                  disabled={
                    !selectedBuildingInForm
                    || !selectedSystemTypeInForm
                    || equipmentOptions.length === 0
                  }
                  options={equipmentOptions.map((eq) => ({
                    value: eq.id,
                    label: `${eq.name} - ${eq.model || 'N/A'}`,
                  }))}
                />
              </Form.Item>
            </Col>
          </Row>
        </div>

        <Divider style={{ margin: '8px 0 16px' }} />

        <div className="incident-drawer-section">
          <div className="incident-drawer-section-title">Thông tin sự cố</div>
          <Form.Item
            name="title"
            label="Mã Sự Cố"
            rules={[{ required: true, message: 'Vui lòng chọn công trình để tạo mã sự cố' }]}
            extra={
              isEdit
                ? 'Mã sự cố đã được tạo khi ghi nhận.'
                : 'Mã tự động theo công trình: [Viết tắt]-[Năm]-[STT].'
            }
          >
            <Input
              placeholder="Chọn công trình để tự tạo mã"
              readOnly
              disabled={!isEdit && !selectedBuildingInForm}
            />
          </Form.Item>
          <Form.Item
            name="error_description"
            label="Mô tả lỗi"
            rules={[{ required: true, message: 'Vui lòng mô tả lỗi' }]}
          >
            <TextArea rows={4} placeholder="Mô tả chi tiết lỗi gặp phải" />
          </Form.Item>
          <Form.Item name="priority" label="Mức độ" initialValue="medium">
            <Select options={PRIORITY_OPTIONS} />
          </Form.Item>
        </div>
      </Form>
    </Drawer>
  )
}
