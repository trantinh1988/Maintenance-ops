import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Drawer, Form, Input, Select, Space, Upload, message } from 'antd'
import { InboxOutlined } from '@ant-design/icons'
import { RESOURCE_ACCEPT, foldSearch, groupBrandOptions, resourceFileExt } from '../constants'
import api, { getResponseData } from '../../../utils/api'
import AddBrandButton from './AddBrandButton'

const MAX_BYTES = 25 * 1024 * 1024
const ALLOWED_EXT = new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'jpg', 'jpeg', 'png'])

const { Dragger } = Upload

export default function ResourceFormDrawer({
  open,
  editing,
  scope = 'building',
  hint = '',
  buildings = [],
  systems = [],
  form,
  saving = false,
  isMobile = false,
  canCreate = false,
  onClose,
  onSubmit,
  onBrandCreated,
}) {
  const byBrand = scope === 'brand'
  const buildingId = Form.useWatch('building', form)
  const systemTypeId = Form.useWatch('system_type', form)
  const [brands, setBrands] = useState([])

  const buildingOptions = useMemo(
    () => buildings.map((item) => ({ value: item.name, label: item.name })),
    [buildings],
  )

  const selectedSite = useMemo(
    () => buildings.find((item) => item.name === buildingId) || null,
    [buildings, buildingId],
  )

  const systemOptions = useMemo(() => {
    if (byBrand) {
      return systems.map((item) => ({ value: item.id, label: item.name }))
    }
    const linked = Array.isArray(selectedSite?.system_types) ? selectedSite.system_types : []
    if (linked.length) {
      return linked.map((item) => ({
        value: item.id,
        label: item.code ? `${item.name} (${item.code})` : item.name,
      }))
    }
    if (selectedSite && !selectedSite.in_catalog) {
      return systems.map((item) => ({ value: item.id, label: item.name }))
    }
    return []
  }, [byBrand, systems, selectedSite])

  const brandOptions = useMemo(() => groupBrandOptions(brands), [brands])

  useEffect(() => {
    if (!open || !byBrand || !systemTypeId) {
      setBrands([])
      return undefined
    }
    let cancelled = false
    setBrands([])
    api.get('/resource-brands/', { params: { system_type: systemTypeId } })
      .then((response) => {
        if (!cancelled) setBrands(getResponseData(response))
      })
      .catch(() => {
        if (!cancelled) setBrands([])
      })
    return () => {
      cancelled = true
    }
  }, [open, byBrand, systemTypeId])

  return (
    <Drawer
      className="mnt-form-drawer"
      title={editing ? 'Sửa tài liệu' : 'Thêm tài liệu'}
      open={open}
      onClose={onClose}
      width={isMobile ? '100%' : 'min(700px, 96vw)'}
      destroyOnClose
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>Đóng</Button>
          <Button type="primary" loading={saving} onClick={onSubmit}>
            Lưu
          </Button>
        </Space>
      }
    >
      <Form form={form} layout="vertical" preserve={false}>
        {!editing && hint ? <Alert type="info" showIcon message={hint} style={{ marginBottom: 16 }} /> : null}
        {editing ? (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            message="Không đổi được file đã tải lên. Cần thay file thì tải file mới rồi xóa bản cũ."
          />
        ) : null}
        {!byBrand && (
          <Form.Item
            name="building"
            label="Công trình"
            rules={[{ required: true, message: 'Vui lòng chọn công trình' }]}
          >
            <Select
              showSearch
              placeholder="Chọn công trình"
              options={buildingOptions}
              filterOption={(input, option) => foldSearch(option?.label).includes(foldSearch(input))}
              onChange={(value) => {
                // Đổi công trình: bỏ hệ thống nếu công trình mới không có hệ thống đó.
                const site = buildings.find((item) => item.name === value)
                const linked = Array.isArray(site?.system_types) ? site.system_types : []
                const current = form.getFieldValue('system_type')
                if (current && site?.in_catalog && !linked.some((item) => item.id === current)) {
                  form.setFieldValue('system_type', undefined)
                }
              }}
            />
          </Form.Item>
        )}
        <Form.Item
          name="system_type"
          label="Hệ thống"
          rules={[{ required: true, message: 'Vui lòng chọn hệ thống' }]}
          extra={
            !byBrand && selectedSite?.in_catalog && systemOptions.length === 0
              ? 'Công trình này chưa được gán hệ thống. Hãy gán hệ thống ở Công Trình Bảo Trì trước khi tải tài liệu.'
              : null
          }
        >
          <Select
            showSearch
            optionFilterProp="label"
            placeholder="Chọn hệ thống"
            options={systemOptions}
            disabled={!byBrand && !buildingId}
            onChange={() => {
              if (byBrand) form.setFieldValue('brand', undefined)
            }}
          />
        </Form.Item>
        {byBrand && (
          <Form.Item
            name="brand"
            label="Hãng"
            rules={[{ required: true, message: 'Vui lòng chọn hãng' }]}
          >
            <Select
              showSearch
              placeholder={systemTypeId ? 'Chọn hãng (A–Z)' : 'Chọn hệ thống trước'}
              options={brandOptions}
              disabled={!systemTypeId}
              filterOption={(input, option) => foldSearch(option?.label).includes(foldSearch(input))}
            />
          </Form.Item>
        )}
        {byBrand && canCreate && (
          <div style={{ marginTop: -8, marginBottom: 16 }}>
            <AddBrandButton
              systemTypeId={systemTypeId}
              systemName={systems.find((item) => item.id === systemTypeId)?.name || ''}
              onCreated={(brand) => {
                setBrands((current) => {
                  const next = current.filter((item) => item.id !== brand.id)
                  next.push(brand)
                  next.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi'))
                  return next
                })
                form.setFieldValue('brand', brand.id)
                onBrandCreated?.(brand)
              }}
            />
          </div>
        )}
        <Form.Item name="name" label="Tên tài liệu">
          <Input placeholder={editing ? '' : 'Để trống sẽ lấy tên file'} maxLength={255} />
        </Form.Item>
        <Form.Item name="notes" label="Ghi chú">
          <Input.TextArea rows={3} maxLength={2000} />
        </Form.Item>
        {!editing && (
          <Form.Item
            name="files"
            label="File"
            valuePropName="fileList"
            getValueFromEvent={(event) => event?.fileList || []}
            rules={[{ required: true, message: 'Vui lòng chọn ít nhất một file' }]}
            tooltip="PDF, Word, Excel, JPG, PNG. Tối đa 25 MB mỗi file. Có thể chọn nhiều file."
          >
            <Dragger
              multiple
              accept={RESOURCE_ACCEPT}
              beforeUpload={(file) => {
                const ext = resourceFileExt(file.name)
                if (!ALLOWED_EXT.has(ext)) {
                  message.error(`${file.name}: chỉ nhận PDF, Word, Excel, JPG, PNG`)
                  return Upload.LIST_IGNORE
                }
                if (file.size > MAX_BYTES) {
                  message.error(`${file.name}: mỗi file tối đa 25 MB`)
                  return Upload.LIST_IGNORE
                }
                return false
              }}
              maxCount={20}
            >
              <p className="ant-upload-drag-icon">
                <InboxOutlined />
              </p>
              <p className="ant-upload-text">Chọn hoặc kéo file vào đây</p>
            </Dragger>
          </Form.Item>
        )}
      </Form>
    </Drawer>
  )
}
