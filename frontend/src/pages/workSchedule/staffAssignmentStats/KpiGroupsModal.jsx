import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Modal, Select, Spin, Typography, message } from 'antd'
import { UserSwitchOutlined } from '@ant-design/icons'
import { fetchKpiGroups, saveKpiGroups } from './api'

const { Text } = Typography

/**
 * Nút + hộp "Quản lý (không chấm KPI)": chọn người như Trưởng phòng kỹ thuật — vẫn hiện số việc,
 * không chấm điểm / xếp loại / không vào KPI trung bình. Sửa cần quyền Sửa Nhân viên.
 * employees = dòng của bảng hiện tại (để chọn nhanh), userOptions = danh sách nhân viên của nhóm.
 */
export default function KpiGroupsModal({ employees = [], userOptions = [], onSaved }) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [state, setState] = useState({ items: [], can_edit: false, ready: true })
  const [value, setValue] = useState([])

  useEffect(() => {
    if (!open) return undefined
    let cancelled = false
    setLoading(true)
    fetchKpiGroups()
      .then((data) => {
        if (cancelled) return
        setState(data || { items: [] })
        setValue((data?.items || []).map((i) => i.user_id))
      })
      .catch(() => !cancelled && message.error('Không tải được danh sách quản lý'))
      .finally(() => !cancelled && setLoading(false))
    return () => { cancelled = true }
  }, [open])

  const options = useMemo(() => {
    const map = new Map()
    ;(employees || []).forEach((e) => map.set(e.user_id, [e.employee_code, e.full_name].filter(Boolean).join(' · ')))
    ;(userOptions || []).forEach((o) => {
      if (!map.has(o.value)) map.set(o.value, o.label)
    })
    ;(state.items || []).forEach((i) => {
      if (!map.has(i.user_id)) map.set(i.user_id, [i.employee_code, i.full_name].filter(Boolean).join(' · '))
    })
    return [...map.entries()].map(([v, label]) => ({ value: v, label: label || `#${v}` }))
  }, [employees, userOptions, state.items])

  const save = async () => {
    setSaving(true)
    try {
      await saveKpiGroups(value)
      message.success('Đã lưu danh sách quản lý')
      setOpen(false)
      onSaved?.()
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không lưu được')
    } finally {
      setSaving(false)
    }
  }

  const count = (state.items || []).length

  return (
    <>
      <Button icon={<UserSwitchOutlined />} onClick={() => setOpen(true)}>
        Quản lý không chấm KPI
      </Button>
      <Modal
        title="Quản lý — không chấm KPI"
        open={open}
        onCancel={() => setOpen(false)}
        onOk={save}
        okText="Lưu"
        cancelText="Đóng"
        okButtonProps={{ disabled: !state.can_edit || !state.ready, loading: saving }}
        destroyOnClose
      >
        <Spin spinning={loading}>
          <p>
            Người trong danh sách (vd. Trưởng phòng kỹ thuật) vẫn hiện số việc, ngày và công trên bảng
            nhưng <b>không chấm điểm, không xếp loại</b> và không tính vào KPI trung bình. Họ được xếp cuối bảng.
          </p>
          {!state.ready ? (
            <Alert type="warning" showIcon style={{ marginBottom: 12 }} message="Máy chủ chưa cập nhật dữ liệu (cần chạy migrate)." />
          ) : null}
          {!state.can_edit ? (
            <Alert type="info" showIcon style={{ marginBottom: 12 }} message="Chỉ xem — cần quyền Sửa Nhân viên để thay đổi." />
          ) : null}
          <Select
            mode="multiple"
            style={{ width: '100%' }}
            placeholder="Chọn nhân viên quản lý"
            value={value}
            onChange={setValue}
            options={options}
            optionFilterProp="label"
            disabled={!state.can_edit || !state.ready}
            allowClear
          />
          <Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
            Hiện có {count} người.
          </Text>
        </Spin>
      </Modal>
    </>
  )
}
