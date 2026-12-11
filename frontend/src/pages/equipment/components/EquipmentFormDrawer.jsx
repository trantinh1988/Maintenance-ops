import { useEffect, useMemo, useState } from 'react'
import { Button, Col, Drawer, Form, Input, InputNumber, Radio, Row, Select, Typography, message } from 'antd'
import api from '../../../utils/api'
import { FormDrawerFooter, FormSection } from '../../../components/ui'
import { EQUIPMENT_STATUS_OPTIONS } from '../equipmentReportData'
import { MAX_EQUIPMENT_PHOTOS } from '../equipmentPhotos'
import EquipmentPhotos, { useEquipmentPhotos } from './EquipmentPhotos'

const { Text } = Typography

/** Bỏ dấu + chữ thường để tìm "ho chi minh" khớp "Hồ Chí Minh". */
const fold = (value) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()

/**
 * Ô Công trình gom theo "Danh mục › Khu vực" (cây Danh mục → Khu vực → Công trình).
 * Tìm được theo tên công trình lẫn tên khu vực.
 */
const buildBuildingOptions = (tree = []) => {
  const groups = []
  const walk = (nodes, path) => {
    const buildings = []
    ;(nodes || []).forEach((node) => {
      if (!node) return
      if (node.building_type === 'building') {
        buildings.push(node)
      } else {
        walk(node.children, [...path, node.name])
      }
    })
    if (buildings.length) {
      const label = path.filter(Boolean).join(' › ') || 'Khác'
      groups.push({
        label,
        title: label,
        options: buildings.map((b) => ({
          value: b.id,
          label: b.name,
          search: fold(`${b.name} ${label}`),
        })),
      })
    }
  }
  walk(tree, [])
  return groups
}

const EMPTY_VALUES = { quantity: 1, status: 'active' }

const BLANK_VALUES = {
  ...EMPTY_VALUES,
  building: undefined,
  system_type: undefined,
  name: undefined,
  model: undefined,
  serial_number: undefined,
  size: undefined,
  diameter: undefined,
  notes: undefined,
}

/**
 * Drawer Thêm / Sửa thiết bị — 2 khối: Vị trí (công trình + hệ thống) và Thiết bị.
 * `defaults` = { building, system_type } điền sẵn khi thêm (theo bộ lọc đang chọn).
 */
const EquipmentFormDrawer = ({
  open,
  editing = null,
  defaults = null,
  buildingsTree = [],
  buildingIndex,
  systemTypes = [],
  isMobile = false,
  canUploadPhotos = false,
  onPhotosChanged,
  onClose,
  onSaved,
}) => {
  const [form] = Form.useForm()
  // Ảnh thiết bị: sửa = lưu ngay; thêm mới = ảnh chờ, tải lên ngay sau khi tạo thiết bị
  const photos = useEquipmentPhotos(editing?.id)
  const [saving, setSaving] = useState(false)
  const [buildingSystems, setBuildingSystems] = useState(null) // null = chưa tải
  const buildingId = Form.useWatch('building', form)
  const systemId = Form.useWatch('system_type', form)

  const buildingOptions = useMemo(() => buildBuildingOptions(buildingsTree), [buildingsTree])

  // Giá trị ban đầu: bản ghi đang sửa hoặc mặc định (thêm). Luôn đủ mọi trường (trống =
  // undefined) để lần mở sau không giữ lại giá trị của thiết bị trước.
  const initialValues = useMemo(() => {
    if (editing) {
      return {
        building: editing.building ?? editing.building_id ?? undefined,
        system_type: editing.system_type ?? editing.system_type_id ?? undefined,
        name: editing.name ?? undefined,
        model: editing.model ?? undefined,
        serial_number: editing.serial_number ?? undefined,
        quantity: editing.quantity || 1,
        size: editing.size ?? undefined,
        diameter: editing.diameter ?? undefined,
        status: editing.status || 'active',
        notes: editing.notes ?? undefined,
      }
    }
    return {
      ...BLANK_VALUES,
      building: defaults?.building ?? undefined,
      system_type: defaults?.system_type ?? undefined,
    }
  }, [editing, defaults])

  // `form` (useForm) sống qua các lần mở; khi Form dựng lại, antd gộp initialValues DƯỚI
  // giá trị cũ còn trong store → mở thiết bị thứ hai vẫn hiện thiết bị thứ nhất.
  // Mỗi lần mở / đổi bản ghi: xóa store rồi ghi đúng giá trị.
  useEffect(() => {
    if (!open) return
    form.resetFields()
    form.setFieldsValue(initialValues)
  }, [open, initialValues, form])

  // Đóng form mà chưa lưu → bỏ ảnh chờ
  useEffect(() => {
    if (!open) photos.clearPending()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // Hệ thống đang gắn với công trình (BuildingSystemType hoạt động)
  useEffect(() => {
    if (!open || !buildingId) {
      setBuildingSystems(null)
      return undefined
    }
    let cancelled = false
    setBuildingSystems(null)
    api
      .get(`/buildings/${buildingId}/`)
      .then(({ data }) => {
        if (cancelled) return
        setBuildingSystems(
          (data?.system_types || []).map((st) => ({ id: st.id, name: st.name || st.code || `#${st.id}` })),
        )
      })
      .catch(() => {
        if (!cancelled) setBuildingSystems([])
      })
    return () => {
      cancelled = true
    }
  }, [open, buildingId])

  // Công trình chưa gắn hệ thống nào → cho chọn trong danh mục hệ thống chung
  const usesAllSystems = Array.isArray(buildingSystems) && buildingSystems.length === 0
  const systemOptions = useMemo(() => {
    const base = usesAllSystems ? systemTypes : buildingSystems || []
    const list = base.map((st) => ({ value: st.id, label: st.name }))
    // Giữ hệ thống hiện tại của thiết bị đang sửa dù đã gỡ khỏi công trình
    const current = editing?.system_type ?? editing?.system_type_id
    if (current && !list.some((o) => o.value === current) && Number(buildingId) === Number(editing?.building)) {
      list.push({ value: current, label: editing.system_type_name || `#${current}` })
    }
    return list
  }, [usesAllSystems, systemTypes, buildingSystems, editing, buildingId])

  const submit = async ({ keepOpen = false } = {}) => {
    let values
    try {
      values = await form.validateFields()
    } catch {
      return
    }
    const payload = {
      building: values.building,
      system_type: values.system_type,
      name: values.name?.trim(),
      model: values.model?.trim() || null,
      serial_number: values.serial_number?.trim() || null,
      quantity: values.quantity || 1,
      size: values.size?.trim() || null,
      diameter: values.diameter?.trim() || null,
      status: values.status || 'active',
      notes: values.notes?.trim() || null,
    }
    setSaving(true)
    try {
      if (editing) {
        await api.put(`/equipment/${editing.id}/`, payload)
        message.success('Đã cập nhật thiết bị')
      } else {
        const { data } = await api.post('/equipment/', payload)
        message.success(`Đã thêm "${payload.name}"`)
        if (data?.id) await photos.flushPending(data.id)
      }
      onSaved?.()
      if (keepOpen && !editing) {
        // Giữ công trình + hệ thống để nhập tiếp thiết bị khác
        form.setFieldsValue({
          ...EMPTY_VALUES,
          name: undefined,
          model: undefined,
          serial_number: undefined,
          size: undefined,
          diameter: undefined,
          notes: undefined,
        })
        form.getFieldInstance?.('name')?.focus?.()
        return
      }
      onClose?.()
    } catch (error) {
      const data = error?.response?.data
      const detail =
        data?.detail ||
        (data && typeof data === 'object'
          ? Object.values(data).flat().filter((v) => typeof v === 'string')[0]
          : null)
      message.error(detail || 'Không lưu được thiết bị')
    } finally {
      setSaving(false)
    }
  }

  const buildingInfo = buildingId ? buildingIndex?.get(String(buildingId)) : null
  const systemName = systemOptions.find((o) => o.value === systemId)?.label
  const summary = buildingInfo ? (
    <span>
      <Text strong>{buildingInfo.name}</Text>
      {systemName ? ` · ${systemName}` : ''}
    </span>
  ) : (
    <Text type="secondary">Chưa chọn công trình</Text>
  )

  return (
    <Drawer
      className="mnt-form-drawer"
      title={editing ? 'Sửa thiết bị' : 'Thêm thiết bị'}
      open={open}
      onClose={onClose}
      width={isMobile ? '100%' : 'min(600px, 96vw)'}
      destroyOnClose
      footer={
        <FormDrawerFooter summary={summary}>
          <Button onClick={onClose}>Hủy</Button>
          {!editing && (
            <Button loading={saving} onClick={() => submit({ keepOpen: true })}>
              Lưu & thêm tiếp
            </Button>
          )}
          <Button type="primary" loading={saving} onClick={() => submit()}>
            Lưu
          </Button>
        </FormDrawerFooter>
      }
    >
      <Form
        form={form}
        layout="vertical"
        requiredMark="optional"
        initialValues={initialValues}
      >
        <FormSection title="Vị trí" step={1}>
          <Form.Item
            name="building"
            label="Công trình"
            rules={[{ required: true, message: 'Chọn công trình' }]}
            extra={buildingInfo?.zoneName ? `Khu vực: ${buildingInfo.zoneName}` : null}
          >
            <Select
              showSearch
              allowClear
              placeholder="Gõ tên công trình hoặc khu vực"
              options={buildingOptions}
              filterOption={(input, option) => (option?.search || '').includes(fold(input))}
              onChange={() => form.setFieldsValue({ system_type: undefined })}
            />
          </Form.Item>
          <Form.Item
            name="system_type"
            label="Hệ thống"
            rules={[{ required: true, message: 'Chọn hệ thống' }]}
            extra={usesAllSystems ? 'Công trình chưa gắn hệ thống nào — đang hiện danh mục hệ thống chung.' : null}
          >
            <Select
              showSearch
              optionFilterProp="label"
              disabled={!buildingId}
              loading={!!buildingId && buildingSystems === null}
              placeholder={buildingId ? 'Chọn hệ thống' : 'Chọn công trình trước'}
              options={systemOptions}
            />
          </Form.Item>
        </FormSection>

        <FormSection title="Thiết bị" step={2}>
          <Form.Item
            name="name"
            label="Tên thiết bị"
            rules={[{ required: true, whitespace: true, message: 'Nhập tên thiết bị' }]}
          >
            <Input placeholder="VD: Camera bullet ngoài trời" maxLength={255} />
          </Form.Item>
          <Row gutter={12}>
            <Col xs={24} sm={14}>
              <Form.Item name="model" label="Model">
                <Input placeholder="VD: DS-2CD2043G2" maxLength={255} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={10}>
              <Form.Item name="quantity" label="Số lượng" rules={[{ required: true, message: 'Nhập số lượng' }]}>
                <InputNumber min={1} precision={0} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="status" label="Tình trạng">
            <Radio.Group
              optionType="button"
              buttonStyle="solid"
              size={isMobile ? 'small' : 'middle'}
              options={EQUIPMENT_STATUS_OPTIONS}
            />
          </Form.Item>
        </FormSection>

        <FormSection title="Thông tin thêm" description="Không bắt buộc">
          <Row gutter={12}>
            <Col xs={24} sm={10}>
              <Form.Item name="serial_number" label="Serial">
                <Input maxLength={255} />
              </Form.Item>
            </Col>
            <Col xs={12} sm={7}>
              <Form.Item name="size" label="Kích thước">
                <Input placeholder="100x100mm" maxLength={100} />
              </Form.Item>
            </Col>
            <Col xs={12} sm={7}>
              <Form.Item name="diameter" label="Đường kính">
                <Input placeholder="50mm" maxLength={50} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="notes" label="Ghi chú" style={{ marginBottom: 0 }}>
            <Input.TextArea rows={3} placeholder="Vị trí lắp, ghi chú bảo trì…" />
          </Form.Item>
        </FormSection>

        {(canUploadPhotos || editing) && (
          <FormSection
            title="Ảnh thiết bị"
            tooltip={`Tối đa ${MAX_EQUIPMENT_PHOTOS} ảnh: ảnh tổng thể, tem nhãn / serial, vị trí lắp đặt… Chọn nhãn rồi chọn ảnh (điện thoại chụp được ngay). Sửa thiết bị: ảnh lưu ngay; thêm mới: ảnh tải lên khi bấm Lưu.`}
          >
            <EquipmentPhotos
              equipmentId={editing?.id}
              photos={photos}
              canUpload={canUploadPhotos}
              onChanged={onPhotosChanged || onSaved}
            />
          </FormSection>
        )}
      </Form>
    </Drawer>
  )
}

export default EquipmentFormDrawer
