import useCustomerSite from '../../../components/customers/useCustomerSite'
import CustomerSelect from '../../../components/customers/CustomerSelect'
import { Button, Col, Drawer, Form, Input, Row, Select, Space } from 'antd'
import { FormDrawerFooter, FormSection } from '../../../components/ui'
import {
  EnvironmentOutlined,
  FolderOutlined,
  HomeOutlined,
} from '@ant-design/icons'
import { getTypeLabel } from '../utils/typeHelpers'
import {
  getCategoriesFromTree,
  getZonesByCategoryFromTree,
} from '../utils/treeHelpers'
import { NODE_TYPE_COLOR } from '../../../theme'

const BuildingFormModal = ({
  open,
  formType,
  editingBuilding,
  parentForForm,
  buildingForm,
  organizations = [],
  buildings = [],
  buildingsTree = [],
  selectedCategoryInModal,
  onSelectedCategoryChange,
  systemTypeOptions = [],
  onCancel,
  onOk,
  saving = false,
  isMobile = false,
}) => {
  const categories = getCategoriesFromTree(buildingsTree)
  // Tên công trình trùng tên / tên khác của một khách hàng → tự chọn khách hàng khi ô còn trống
  const customerSite = useCustomerSite(buildingForm, { name: 'name', address: 'address' }, { fillSite: false, warnMismatch: false })

  const categoryField = (
    <Form.Item
      name="category"
      label="Danh mục"
      rules={[{ required: true, message: 'Vui lòng chọn danh mục' }]}
    >
      <Select
        placeholder="Chọn danh mục"
        onChange={(value) => {
          onSelectedCategoryChange(value)
          buildingForm.setFieldsValue({ parent: undefined })
        }}
      >
        {categories.map((cat) => (
          <Select.Option key={cat.id} value={cat.id}>
            {cat.name}
          </Select.Option>
        ))}
      </Select>
    </Form.Item>
  )

  const parentField = formType === 'category' ? null : (
    <Form.Item
      name="parent"
      label={formType === 'building' ? 'Khu vực' : 'Cấp cha'}
      rules={
        formType === 'building'
          ? [{ required: true, message: 'Vui lòng chọn khu vực' }]
          : []
      }
    >
      <Select
        placeholder={formType === 'building' ? 'Chọn khu vực' : 'Chọn cấp cha'}
        showSearch
        optionFilterProp="children"
        disabled={
          !editingBuilding &&
          (!!parentForForm || (formType === 'building' && !selectedCategoryInModal))
        }
      >
        {buildings
          .filter((b) => {
            if (formType === 'zone' && b.building_type === 'category') {
              return true
            }
            if (formType === 'building' && b.building_type === 'zone') {
              if (selectedCategoryInModal) {
                const zones = getZonesByCategoryFromTree(
                  buildingsTree,
                  selectedCategoryInModal
                )
                return zones.some((z) => String(z.id) === String(b.id))
              }
              return true
            }
            return false
          })
          .map((b) => (
            <Select.Option key={b.id} value={b.id}>
              {b.name}
            </Select.Option>
          ))}
      </Select>
    </Form.Item>
  )

  const nameField = (
    <Form.Item
      name="name"
      label={formType === 'building' ? 'Tên công trình' : 'Tên'}
      rules={[
        {
          required: true,
          message:
            formType === 'building' ? 'Vui lòng nhập tên công trình' : 'Vui lòng nhập tên',
        },
      ]}
    >
      <Input
        placeholder={
          formType === 'building'
            ? 'VD: Co.opmart Phú Lâm'
            : `Nhập tên ${getTypeLabel(formType).toLowerCase()}`
        }
        onBlur={(e) => formType === 'building' && customerSite.onSiteChosen(e.target.value)}
      />
    </Form.Item>
  )

  return (
    <Drawer
      className="mnt-form-drawer"
      title={
        <Space>
          {formType === 'category' && <FolderOutlined style={{ color: NODE_TYPE_COLOR.category }} />}
          {formType === 'zone' && <EnvironmentOutlined style={{ color: NODE_TYPE_COLOR.zone }} />}
          {formType === 'building' && <HomeOutlined style={{ color: NODE_TYPE_COLOR.building }} />}
          <span>
            {editingBuilding ? 'Sửa' : 'Thêm mới'} {getTypeLabel(formType)}
          </span>
        </Space>
      }
      open={open}
      onClose={onCancel}
      width={isMobile ? '100%' : 'min(700px, 96vw)'}
      destroyOnClose
      footer={
        <FormDrawerFooter>
          <Button onClick={onCancel}>Đóng</Button>
          <Button type="primary" onClick={onOk} loading={saving}>
            Lưu
          </Button>
        </FormDrawerFooter>
      }
    >
      <Form form={buildingForm} layout="vertical">
        {!parentForForm && (
          <Form.Item
            name="organization"
            label="Tổ chức"
            rules={[{ required: true, message: 'Vui lòng chọn tổ chức' }]}
          >
            <Select placeholder="Chọn tổ chức">
              {organizations
                .filter((org) => org.name === 'Công Ty Gia Bảo')
                .map((org) => (
                  <Select.Option key={org.id} value={org.id}>
                    {org.name}
                  </Select.Option>
                ))}
            </Select>
          </Form.Item>
        )}

        {formType === 'building' ? (
          <>
            {/* Bố cục 2026-11-28: Công trình (tên, khách hàng, địa chỉ) · Vị trí trên cây · Bảo trì */}
            <FormSection title="Công trình" step={1}>
              {nameField}
              <Form.Item
                name="customer_id"
                label="Khách hàng"
                tooltip="Sự cố và việc bảo trì của công trình này tính cho khách hàng đã chọn."
              >
                <CustomerSelect onCustomer={customerSite.onCustomer} />
              </Form.Item>
              <Form.Item name="address" label="Địa chỉ">
                <Input.TextArea autoSize={{ minRows: 2, maxRows: 4 }} placeholder="Số nhà, đường, phường / xã, tỉnh / thành" />
              </Form.Item>
            </FormSection>

            <FormSection title="Vị trí trên cây" step={2}>
              <Row gutter={12}>
                <Col xs={24} sm={12}>{categoryField}</Col>
                <Col xs={24} sm={12}>{parentField}</Col>
              </Row>
              <Form.Item name="region" label="Vùng (ghi chú)" tooltip="Không bắt buộc — vd. HCM, Miền Tây.">
                <Input placeholder="VD: HCM, Miền Tây..." />
              </Form.Item>
            </FormSection>

            <FormSection title="Bảo trì" step={3}>
              <Form.Item
                name="system_type_ids"
                label="Hệ thống kỹ thuật đang bảo trì"
                tooltip="Chọn các hệ thống kỹ thuật đang được bảo trì tại công trình này. Dashboard sẽ chỉ hiển thị các hệ thống được chọn."
                rules={[
                  { required: true, message: 'Vui lòng chọn ít nhất một hệ thống kỹ thuật' },
                ]}
              >
                <Select
                  mode="multiple"
                  placeholder="Chọn hệ thống kỹ thuật"
                  showSearch
                  filterOption={(input, option) =>
                    option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
                  }
                >
                  {systemTypeOptions.map((st) => (
                    <Select.Option key={st.id} value={st.id}>
                      {st.name || st.code || `Hệ thống ${st.id}`}
                      {st.code ? ` (${st.code})` : ''}
                    </Select.Option>
                  ))}
                </Select>
              </Form.Item>
              <Row gutter={12}>
                <Col xs={24} sm={14}>
                  <Form.Item name="responsible_user" label="Nhân viên phụ trách">
                    <Input placeholder="Nhập tên nhân viên phụ trách" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={10}>
                  <Form.Item name="status" label="Trạng thái" initialValue="active">
                    <Select>
                      <Select.Option value="active">Hoạt động</Select.Option>
                      <Select.Option value="inactive">Ngừng</Select.Option>
                    </Select>
                  </Form.Item>
                </Col>
              </Row>
            </FormSection>
          </>
        ) : (
          <>
            {parentField}
            <Form.Item
              name="code"
              label="Mã"
              rules={[{ required: true, message: 'Vui lòng nhập mã' }]}
            >
              <Input placeholder="Nhập mã" />
            </Form.Item>
            {nameField}
            {formType !== 'category' && (
              <Form.Item name="region" label="Vùng (ghi chú)">
                <Input placeholder="VD: HCM, Miền Tây..." />
              </Form.Item>
            )}
          </>
        )}
      </Form>
    </Drawer>
  )
}

export default BuildingFormModal
