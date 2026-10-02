import { useEffect, useState } from 'react'
import { Button, Input, Modal, message } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import api from '../../../utils/api'
import { apiErrorMessage } from '../constants'

export default function AddBrandButton({
  systemTypeId,
  systemName = '',
  onCreated,
  block = false,
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setOpen(false)
    setName('')
  }, [systemTypeId])

  const submit = async () => {
    const label = name.trim().replace(/\s+/g, ' ')
    if (!systemTypeId) {
      message.warning('Chọn hệ thống trước')
      return
    }
    if (!label) {
      message.warning('Nhập tên hãng')
      return
    }
    setSaving(true)
    try {
      const response = await api.post('/resource-brands/', {
        system_type: systemTypeId,
        name: label,
      })
      message.success('Đã thêm hãng')
      setOpen(false)
      setName('')
      onCreated?.(response.data)
    } catch (error) {
      message.error(apiErrorMessage(error, 'Không thêm được hãng'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Button
        icon={<PlusOutlined />}
        disabled={!systemTypeId}
        onClick={() => setOpen(true)}
        block={block}
      >
        Thêm hãng
      </Button>
      <Modal
        title={systemName ? `Thêm hãng — ${systemName}` : 'Thêm hãng'}
        open={open}
        onCancel={() => setOpen(false)}
        onOk={submit}
        confirmLoading={saving}
        okText="Thêm"
        cancelText="Hủy"
        destroyOnClose
      >
        <Input
          autoFocus
          value={name}
          maxLength={120}
          placeholder="Tên hãng"
          onChange={(event) => setName(event.target.value)}
          onPressEnter={submit}
        />
      </Modal>
    </>
  )
}
