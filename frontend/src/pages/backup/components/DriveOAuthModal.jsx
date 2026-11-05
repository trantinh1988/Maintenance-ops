import { useEffect, useState } from 'react'
import { Alert, Button, Form, Input, Modal, Steps, Typography, Upload, message } from 'antd'
import { GoogleOutlined, LinkOutlined, UploadOutlined } from '@ant-design/icons'
import api, { getResponseObject } from '../../../utils/api'

const { Text, Paragraph } = Typography

/**
 * Kết nối tài khoản Google (OAuth client loại "Desktop app").
 * Google chuyển về http://127.0.0.1 — trang đó không mở được là bình thường, người dùng chép lại địa chỉ.
 */
const DriveOAuthModal = ({ open, onClose, onConnected, redirect = 'http://127.0.0.1' }) => {
  const [form] = Form.useForm()
  const [authUrl, setAuthUrl] = useState('')
  const [starting, setStarting] = useState(false)
  const [finishing, setFinishing] = useState(false)

  useEffect(() => {
    if (open) {
      form.resetFields()
      setAuthUrl('')
    }
  }, [open, form])

  const readClientFile = async (file) => {
    try {
      const parsed = JSON.parse(await file.text())
      const block = parsed?.installed
      if (!block?.client_id) {
        message.error(parsed?.web
          ? 'Cần OAuth client loại "Desktop app", không phải "Web application"'
          : 'File JSON không phải OAuth client')
        return Upload.LIST_IGNORE
      }
      form.setFieldsValue({ client_id: block.client_id, client_secret: block.client_secret })
      setAuthUrl('')
    } catch {
      message.error('File không phải JSON hợp lệ')
    }
    return Upload.LIST_IGNORE
  }

  const start = async () => {
    try {
      const values = await form.validateFields(['client_id', 'client_secret'])
      setStarting(true)
      const response = await api.post('/backup-drive/oauth/start/', values)
      setAuthUrl(getResponseObject(response)?.auth_url || '')
    } catch (error) {
      if (error?.errorFields) return
      message.error(error?.response?.data?.detail || 'Không tạo được liên kết đăng nhập')
    } finally {
      setStarting(false)
    }
  }

  const finish = async () => {
    try {
      const values = await form.validateFields()
      setFinishing(true)
      const response = await api.post('/backup-drive/oauth/finish/', values)
      const data = getResponseObject(response)
      message.success(`Đã kết nối ${data?.account_email || 'tài khoản Google'}`)
      onConnected?.(data)
      onClose?.()
    } catch (error) {
      if (error?.errorFields) return
      message.error(error?.response?.data?.detail || 'Không kết nối được tài khoản Google')
    } finally {
      setFinishing(false)
    }
  }

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={<span><GoogleOutlined /> Kết nối tài khoản Google</span>}
      okText="Hoàn tất"
      cancelText="Đóng"
      onOk={finish}
      okButtonProps={{ disabled: !authUrl, loading: finishing }}
      width={600}
      destroyOnClose
    >
      <Form form={form} layout="vertical" className="bk-compact-form">
        <Steps
          direction="vertical"
          size="small"
          current={authUrl ? 2 : 0}
          items={[
            {
              title: 'Nhập OAuth client (loại Desktop app)',
              description: (
                <>
                  <Upload accept=".json,application/json" beforeUpload={readClientFile} showUploadList={false} maxCount={1}>
                    <Button size="small" icon={<UploadOutlined />} style={{ margin: '4px 0 8px' }}>
                      Chọn file JSON của client
                    </Button>
                  </Upload>
                  <Form.Item name="client_id" label="Client ID" rules={[{ required: true, message: 'Nhập Client ID' }]}>
                    <Input placeholder="...apps.googleusercontent.com" onChange={() => setAuthUrl('')} />
                  </Form.Item>
                  <Form.Item name="client_secret" label="Client Secret" rules={[{ required: true, message: 'Nhập Client Secret' }]}>
                    <Input.Password autoComplete="off" onChange={() => setAuthUrl('')} />
                  </Form.Item>
                  <Button onClick={start} loading={starting}>Tạo liên kết đăng nhập</Button>
                </>
              ),
            },
            {
              title: 'Đăng nhập Google và bấm Cho phép',
              description: authUrl ? (
                <>
                  <Button type="primary" icon={<LinkOutlined />} href={authUrl} target="_blank" rel="noopener noreferrer" style={{ margin: '4px 0' }}>
                    Mở trang đăng nhập Google
                  </Button>
                  <Paragraph type="secondary" style={{ marginBottom: 0 }}>
                    Chọn tài khoản sẽ lưu backup, bấm Tiếp tục / Cho phép. Nếu Google báo «Google chưa xác minh ứng dụng này»,
                    bấm Nâng cao → Đi tới ứng dụng.
                  </Paragraph>
                </>
              ) : <Text type="secondary">Làm bước 1 trước.</Text>,
            },
            {
              title: 'Dán địa chỉ trang Google chuyển tới',
              description: (
                <>
                  <Alert
                    type="info"
                    showIcon
                    style={{ margin: '4px 0 8px' }}
                    message={`Sau khi cho phép, trình duyệt mở ${redirect}/?state=… và báo không truy cập được — đó là bình thường. Chép toàn bộ địa chỉ trên thanh trình duyệt dán vào đây.`}
                  />
                  <Form.Item
                    name="redirect_url"
                    rules={[{ required: true, message: 'Dán địa chỉ trình duyệt' }]}
                    style={{ marginBottom: 0 }}
                  >
                    <Input.TextArea rows={3} placeholder={`${redirect}/?state=...&code=...`} disabled={!authUrl} />
                  </Form.Item>
                </>
              ),
            },
          ]}
        />
      </Form>
    </Modal>
  )
}

export default DriveOAuthModal
