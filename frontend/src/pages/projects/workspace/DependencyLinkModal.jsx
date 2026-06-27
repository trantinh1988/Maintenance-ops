import { useEffect, useState } from 'react'
import { Modal, Form, Select, InputNumber, message } from 'antd'
import { createScheduleDependency } from '../api/projectApi'

const ENTITY_TYPE_OPTIONS = [
  { value: 'phase', label: 'Giai đoạn' },
  { value: 'item', label: 'Hạng mục' },
  { value: 'task', label: 'Công việc' },
]

const buildEntityOptions = (treeData) => {
  const opts = { phase: [], item: [], task: [] }
  const walk = (nodes) => {
    nodes.forEach((n) => {
      if (n.nodeType === 'phase' && n.entityId) {
        opts.phase.push({ value: n.entityId, label: n.name })
      }
      if (n.nodeType === 'item' && n.entityId) {
        opts.item.push({ value: n.entityId, label: n.name })
      }
      if ((n.nodeType === 'task' || n.nodeType === 'subtask') && n.entityId) {
        opts.task.push({ value: n.entityId, label: n.name })
      }
      if (n.children?.length) walk(n.children)
    })
  }
  walk(treeData || [])
  return opts
}

const DependencyLinkModal = ({ open, projectId, treeData, onClose, onCreated }) => {
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [predType, setPredType] = useState('phase')
  const [succType, setSuccType] = useState('phase')
  const entityOptions = buildEntityOptions(treeData)

  useEffect(() => {
    if (open) form.resetFields()
  }, [open, form])

  const handleOk = async () => {
    try {
      const values = await form.validateFields()
      setLoading(true)
      await createScheduleDependency({
        project: projectId,
        predecessor_type: values.predecessor_type,
        predecessor_id: values.predecessor_id,
        successor_type: values.successor_type,
        successor_id: values.successor_id,
        dependency_type: 'FS',
        lag_days: values.lag_days ?? 0,
      })
      message.success('Đã tạo liên kết FS')
      onCreated?.()
      onClose?.()
    } catch (err) {
      const data = err?.response?.data
      if (data?.cycle || data?.error === 'circular_dependency') {
        message.error(data.message || 'Vòng lặp phụ thuộc — không thể tạo liên kết')
      } else if (!err?.errorFields) {
        message.error('Không tạo được liên kết')
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <Modal
      title="Thêm phụ thuộc FS"
      open={open}
      onOk={handleOk}
      onCancel={onClose}
      confirmLoading={loading}
      okText="Tạo"
      cancelText="Hủy"
      destroyOnClose
    >
      <Form form={form} layout="vertical" initialValues={{ lag_days: 0, dependency_type: 'FS' }}>
        <Form.Item name="predecessor_type" label="Trước (loại)" rules={[{ required: true }]}>
          <Select options={ENTITY_TYPE_OPTIONS} onChange={setPredType} />
        </Form.Item>
        <Form.Item name="predecessor_id" label="Trước (đối tượng)" rules={[{ required: true }]}>
          <Select showSearch optionFilterProp="label" options={entityOptions[predType] || []} />
        </Form.Item>
        <Form.Item name="successor_type" label="Sau (loại)" rules={[{ required: true }]}>
          <Select options={ENTITY_TYPE_OPTIONS} onChange={setSuccType} />
        </Form.Item>
        <Form.Item name="successor_id" label="Sau (đối tượng)" rules={[{ required: true }]}>
          <Select showSearch optionFilterProp="label" options={entityOptions[succType] || []} />
        </Form.Item>
        <Form.Item name="lag_days" label="Lag (ngày)">
          <InputNumber min={0} style={{ width: '100%' }} />
        </Form.Item>
      </Form>
    </Modal>
  )
}

export default DependencyLinkModal
