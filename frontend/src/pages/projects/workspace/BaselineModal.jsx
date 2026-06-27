import { useCallback, useEffect, useState } from 'react'
import { Modal, Form, Input, Table, Button, Space, Tag, message } from 'antd'
import {
  activateProjectBaseline,
  createProjectBaseline,
  fetchProjectBaselines,
  recalculateCriticalPath,
} from '../api/projectApi'

const BaselineModal = ({ open, projectId, activeBaselineId, onClose, onChanged }) => {
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [listLoading, setListLoading] = useState(false)
  const [baselines, setBaselines] = useState([])
  const [activeId, setActiveId] = useState(activeBaselineId)

  const loadBaselines = useCallback(async () => {
    if (!projectId) return
    setListLoading(true)
    try {
      const data = await fetchProjectBaselines(projectId)
      setBaselines(data?.baselines || [])
      setActiveId(data?.active_baseline_id ?? null)
    } catch {
      message.error('Không tải được danh sách baseline')
    } finally {
      setListLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    if (open) {
      form.resetFields()
      loadBaselines()
    }
  }, [open, form, loadBaselines])

  useEffect(() => {
    setActiveId(activeBaselineId)
  }, [activeBaselineId])

  const handleCreate = async () => {
    try {
      const values = await form.validateFields()
      setLoading(true)
      await createProjectBaseline(projectId, {
        name: values.name,
        description: values.description || '',
        set_active: true,
      })
      message.success('Đã tạo baseline')
      form.resetFields()
      await loadBaselines()
      onChanged?.()
    } catch (err) {
      if (!err?.errorFields) message.error('Không tạo được baseline')
    } finally {
      setLoading(false)
    }
  }

  const handleActivate = async (baselineId) => {
    try {
      setLoading(true)
      await activateProjectBaseline(projectId, baselineId)
      message.success('Đã kích hoạt baseline')
      await loadBaselines()
      onChanged?.()
    } catch {
      message.error('Không kích hoạt được baseline')
    } finally {
      setLoading(false)
    }
  }

  const handleRecalculateCpm = async () => {
    try {
      setLoading(true)
      const result = await recalculateCriticalPath(projectId)
      message.success(`Đã tính đường găng — ${result?.critical_count ?? 0} hoạt động`)
      onChanged?.()
    } catch {
      message.error('Không tính được đường găng')
    } finally {
      setLoading(false)
    }
  }

  const columns = [
    {
      title: 'Tên',
      dataIndex: 'name',
      key: 'name',
      render: (name, row) => (
        <Space size={4}>
          {name}
          {row.is_active && <Tag color="blue">Đang dùng</Tag>}
        </Space>
      ),
    },
    {
      title: 'Ngày tạo',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 170,
      render: (v) => (v ? new Date(v).toLocaleString('vi-VN') : '—'),
    },
    {
      title: 'Mục',
      dataIndex: 'item_count',
      key: 'item_count',
      width: 70,
    },
    {
      title: '',
      key: 'actions',
      width: 120,
      render: (_, row) =>
        row.is_active ? null : (
          <Button size="small" onClick={() => handleActivate(row.id)} disabled={loading}>
            Kích hoạt
          </Button>
        ),
    },
  ]

  return (
    <Modal
      title="Baseline & Đường găng"
      open={open}
      onCancel={onClose}
      footer={null}
      width={720}
      destroyOnClose
    >
      <Form form={form} layout="inline" style={{ marginBottom: 16 }} onFinish={handleCreate}>
        <Form.Item
          name="name"
          rules={[{ required: true, message: 'Nhập tên baseline' }]}
          style={{ flex: 1, minWidth: 180 }}
        >
          <Input placeholder="Tên baseline mới" />
        </Form.Item>
        <Form.Item name="description" style={{ flex: 1, minWidth: 160 }}>
          <Input placeholder="Mô tả (tuỳ chọn)" />
        </Form.Item>
        <Form.Item>
          <Button type="primary" htmlType="submit" loading={loading}>
            Chụp baseline
          </Button>
        </Form.Item>
      </Form>

      <Space style={{ marginBottom: 12 }}>
        <Button size="small" onClick={handleRecalculateCpm} loading={loading}>
          Tính lại đường găng (CPM)
        </Button>
        {activeId && <Tag color="processing">Baseline #{activeId} đang so sánh trên Gantt</Tag>}
      </Space>

      <Table
        rowKey="id"
        size="small"
        loading={listLoading}
        columns={columns}
        dataSource={baselines}
        pagination={false}
      />
    </Modal>
  )
}

export default BaselineModal
