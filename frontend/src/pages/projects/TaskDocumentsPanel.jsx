import { useCallback, useEffect, useState } from 'react'
import { Table, Button, Space, Modal, Form, Input, Select, Upload, message, Popconfirm, Tag } from 'antd'
import { PlusOutlined, LinkOutlined, DeleteOutlined, PaperClipOutlined } from '@ant-design/icons'
import api, { getResponseData } from '../../utils/api'
import { canOpenProjectDocument, openProjectDocument, resolveDocumentHref } from '../../utils/documentUrl'
import { DOC_TYPE_OPTIONS, getOptionLabel } from './constants'

const TaskDocumentsPanel = ({ taskId, canEdit = true }) => {
  const [docs, setDocs] = useState([])
  const [loading, setLoading] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [form] = Form.useForm()

  const fetchDocs = useCallback(async () => {
    if (!taskId) return
    try {
      setLoading(true)
      const res = await api.get('/project-task-documents/', { params: { task: taskId } })
      setDocs(getResponseData(res) || [])
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }
  }, [taskId])

  useEffect(() => {
    fetchDocs()
  }, [fetchDocs])

  const handleAddLink = async (values) => {
    try {
      await api.post('/project-task-documents/', {
        task: taskId,
        doc_type: values.doc_type,
        name: values.name,
        url: values.url,
        notes: values.notes || '',
      })
      message.success('Đã thêm tài liệu')
      setModalOpen(false)
      form.resetFields()
      fetchDocs()
    } catch (e) {
      message.error('Không thêm được tài liệu')
    }
  }

  const handleUpload = async ({ file, onSuccess, onError }) => {
    try {
      const fd = new FormData()
      fd.append('task', taskId)
      fd.append('doc_type', 'file')
      fd.append('name', file.name)
      fd.append('file', file)
      await api.post('/project-task-documents/', fd)
      message.success('Tải file thành công')
      onSuccess?.()
      fetchDocs()
    } catch (e) {
      message.error('Tải file thất bại')
      onError?.(e)
    }
  }

  const handleDelete = async (docId) => {
    try {
      await api.delete(`/project-task-documents/${docId}/`)
      message.success('Đã xóa')
      fetchDocs()
    } catch (e) {
      message.error('Không xóa được')
    }
  }

  if (!taskId) return null

  return (
    <div style={{ marginTop: 16 }}>
      <Space style={{ marginBottom: 8 }}>
        {canEdit && (
          <>
            <Button size="small" icon={<PlusOutlined />} onClick={() => setModalOpen(true)}>
              Thêm link / biên bản
            </Button>
            <Upload customRequest={handleUpload} showUploadList={false}>
              <Button size="small" icon={<PaperClipOutlined />}>
                Tải file
              </Button>
            </Upload>
          </>
        )}
      </Space>
      <Table
        size="small"
        rowKey="id"
        loading={loading}
        pagination={false}
        dataSource={docs}
        columns={[
          {
            title: 'Loại',
            dataIndex: 'doc_type',
            width: 110,
            render: (t) => getOptionLabel(DOC_TYPE_OPTIONS, t),
          },
          { title: 'Tên', dataIndex: 'name', ellipsis: true },
          {
            title: 'Liên kết',
            key: 'link',
            render: (_, row) => {
              if (!canOpenProjectDocument(row)) return '-'
              const href = resolveDocumentHref(row)
              if (href) {
                return (
                  <a href={href} target="_blank" rel="noreferrer">
                    <LinkOutlined /> Mở
                  </a>
                )
              }
              return (
                <Button
                  type="link"
                  size="small"
                  icon={<LinkOutlined />}
                  style={{ padding: 0 }}
                  onClick={() => openProjectDocument(row, api, message)}
                >
                  Mở
                </Button>
              )
            },
          },
          {
            title: '',
            width: 50,
            render: (_, row) =>
              canEdit ? (
                <Popconfirm title="Xóa?" onConfirm={() => handleDelete(row.id)}>
                  <Button type="text" size="small" danger icon={<DeleteOutlined />} />
                </Popconfirm>
              ) : null,
          },
        ]}
      />

      <Modal
        title="Thêm tài liệu"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        destroyOnClose
      >
        <Form form={form} layout="vertical" onFinish={handleAddLink} initialValues={{ doc_type: 'link' }}>
          <Form.Item name="doc_type" label="Loại" rules={[{ required: true }]}>
            <Select options={DOC_TYPE_OPTIONS} />
          </Form.Item>
          <Form.Item name="name" label="Tên" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="url" label="URL" rules={[{ required: true, message: 'Nhập URL' }]}>
            <Input placeholder="https://..." />
          </Form.Item>
          <Form.Item name="notes" label="Ghi chú">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}

export default TaskDocumentsPanel
