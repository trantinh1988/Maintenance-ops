import { useMemo } from 'react'
import { Button, Drawer, Form, Input, InputNumber, Select, Space } from 'antd'
import { KeyOutlined } from '@ant-design/icons'
import { foldSearch } from '../constants'

export default function SystemConfigDrawer({
  open,
  editing,
  buildings = [],
  systems = [],
  form,
  saving = false,
  isMobile = false,
  onClose,
  onSubmit,
}) {
  const systemOptions = useMemo(
    () => systems.map((item) => ({
      value: item.id,
      label: item.code ? `${item.name} (${item.code})` : item.name,
    })),
    [systems],
  )

  return (
    <Drawer
      className="mnt-form-drawer"
      title={
        <Space>
          <KeyOutlined />
          <span>{editing ? 'Sửa cấu hình thiết bị' : 'Thêm cấu hình thiết bị'}</span>
        </Space>
      }
      open={open}
      onClose={onClose}
      width={isMobile ? '100%' : 'min(640px, 96vw)'}
      destroyOnClose
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>Đóng</Button>
          {!editing && (
            <Button loading={saving} onClick={() => onSubmit({ keepOpen: true })}>
              Thêm mới
            </Button>
          )}
          <Button type="primary" loading={saving} onClick={() => onSubmit({ keepOpen: false })}>
            Lưu
          </Button>
        </Space>
      }
    >
      <Form form={form} layout="vertical" preserve={false}>
        <Form.Item
          name="site_name"
          label="Công trình"
          rules={[{ required: true, message: 'Vui lòng chọn công trình' }]}
        >
          <Select
            showSearch
            placeholder="Chọn công trình"
            options={buildings.map((item) => ({ value: item.name, label: item.name }))}
            filterOption={(input, option) => foldSearch(option?.label).includes(foldSearch(input))}
          />
        </Form.Item>
        <Form.Item
          name="system_type"
          label="Hệ thống"
          rules={[{ required: true, message: 'Vui lòng chọn hệ thống' }]}
        >
          <Select
            showSearch
            optionFilterProp="label"
            placeholder="Chọn hệ thống"
            options={systemOptions}
            filterOption={(input, option) => foldSearch(option?.label).includes(foldSearch(input))}
          />
        </Form.Item>
        <Form.Item
          name="device_name"
          label="Thiết bị"
          rules={[{ required: true, message: 'Vui lòng nhập thiết bị' }]}
        >
          <Input placeholder="Ví dụ: Đầu ghi tầng 1" maxLength={255} />
        </Form.Item>
        <Form.Item
          name="host"
          label="IP / Tên miền"
          rules={[{ required: true, message: 'Vui lòng nhập IP hoặc tên miền' }]}
        >
          <Input placeholder="192.168.1.10 hoặc nvr.example.com" maxLength={255} />
        </Form.Item>
        <Form.Item name="port" label="Port">
          <InputNumber
            min={1}
            max={65535}
            precision={0}
            placeholder="Không bắt buộc"
            style={{ width: '100%' }}
          />
        </Form.Item>
        <Form.Item
          name="username"
          label="Tên đăng nhập"
          rules={[{ required: true, message: 'Vui lòng nhập tên đăng nhập' }]}
        >
          <Input placeholder="admin" maxLength={255} autoComplete="off" />
        </Form.Item>
        <Form.Item
          name="password"
          label="Mật khẩu"
          rules={editing ? [] : [{ required: true, message: 'Vui lòng nhập mật khẩu' }]}
          extra={editing ? 'Để trống nếu không đổi mật khẩu.' : null}
        >
          <Input.Password
            placeholder={editing ? 'Để trống nếu không đổi' : 'Nhập mật khẩu'}
            autoComplete="new-password"
          />
        </Form.Item>
        <Form.Item name="note" label="Ghi chú">
          <Input.TextArea
            placeholder="Không bắt buộc"
            maxLength={2000}
            autoSize={{ minRows: 2, maxRows: 6 }}
          />
        </Form.Item>
      </Form>
    </Drawer>
  )
}
