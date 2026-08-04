import { useState } from 'react'
import { Button, Dropdown, Input, Modal, Space, Tooltip, message } from 'antd'
import { HistoryOutlined, PlusOutlined, RollbackOutlined } from '@ant-design/icons'
import {
  createProjectBaseline,
  listProjectBaselines,
  restoreProjectBaseline,
} from '../api/projectApi'

const BaselineToolbar = ({ projectId, activeBaselineId, canEdit, onChanged }) => {
  const [createOpen, setCreateOpen] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  const handleCreate = async () => {
    if (!projectId || !name.trim()) return
    setBusy(true)
    try {
      await createProjectBaseline(projectId, { name: name.trim(), setActive: true })
      message.success('Đã tạo mốc chuẩn')
      setCreateOpen(false)
      setName('')
      onChanged?.()
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không tạo được mốc chuẩn')
    } finally {
      setBusy(false)
    }
  }

  const handleRestoreActive = async () => {
    if (!projectId || !activeBaselineId) {
      message.warning('Chưa có mốc chuẩn đang dùng')
      return
    }
    Modal.confirm({
      title: 'Khôi phục mốc chuẩn?',
      content:
        'Khôi phục ngày bắt đầu/kết thúc từ mốc chuẩn đang dùng. Tiến độ % không bị ghi đè. Thao tác này có thể đảo lịch hiện tại.',
      okText: 'Khôi phục ngày',
      cancelText: 'Hủy',
      onOk: async () => {
        setBusy(true)
        try {
          const result = await restoreProjectBaseline(projectId, activeBaselineId, {
            restoreDates: true,
            restoreProgress: false,
          })
          message.success(`Đã khôi phục ${result.change_count ?? 0} thay đổi từ mốc chuẩn`)
          onChanged?.()
        } catch (err) {
          message.error(err?.response?.data?.detail || 'Khôi phục mốc chuẩn thất bại')
        } finally {
          setBusy(false)
        }
      },
    })
  }

  const handleList = async () => {
    if (!projectId) return
    try {
      const data = await listProjectBaselines(projectId)
      const items = data?.baselines || []
      if (!items.length) {
        message.info('Chưa có mốc chuẩn nào')
        return
      }
      const active = items.find((b) => b.is_active)
      message.info(
        active
          ? `Đang dùng: ${active.name} (${items.length} mốc chuẩn)`
          : `${items.length} mốc chuẩn — chưa chọn đang dùng`,
      )
    } catch {
      message.error('Không tải được danh sách mốc chuẩn')
    }
  }

  const menuItems = [
    {
      key: 'create',
      icon: <PlusOutlined />,
      label: 'Tạo mốc chuẩn',
      disabled: !canEdit,
      onClick: () => {
        setName(`Mốc chuẩn ${new Date().toLocaleDateString('vi-VN')}`)
        setCreateOpen(true)
      },
    },
    {
      key: 'restore',
      icon: <RollbackOutlined />,
      label: 'Khôi phục mốc chuẩn đang dùng',
      disabled: !canEdit || !activeBaselineId,
      onClick: handleRestoreActive,
    },
    {
      key: 'list',
      icon: <HistoryOutlined />,
      label: 'Xem mốc chuẩn',
      onClick: handleList,
    },
  ]

  return (
    <>
      <Dropdown menu={{ items: menuItems }} trigger={['click']} disabled={busy}>
        <Tooltip title={activeBaselineId ? `Mốc chuẩn đang dùng #${activeBaselineId}` : 'Mốc chuẩn lịch'}>
          <Button size="small" icon={<HistoryOutlined />} loading={busy}>
            Mốc chuẩn
          </Button>
        </Tooltip>
      </Dropdown>
      <Modal
        title="Tạo mốc chuẩn"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onOk={handleCreate}
        confirmLoading={busy}
        okText="Tạo & kích hoạt"
        destroyOnClose
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Tên mốc chuẩn"
            maxLength={200}
          />
        </Space>
      </Modal>
    </>
  )
}

export default BaselineToolbar
