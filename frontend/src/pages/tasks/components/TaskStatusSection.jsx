import { useEffect, useState } from 'react'
import { Button, Dropdown, Form, Input, Modal, Popconfirm } from 'antd'
import {
  CheckOutlined,
  MoreOutlined,
  PlayCircleOutlined,
  RollbackOutlined,
  SwapOutlined,
  UndoOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../../utils/api'

/**
 * Trạng thái việc (không phải Dự án) — người dùng chốt 2026-11-27: thay ba nút bấm qua lại tự do bằng
 * dải bước chỉ xem + MỘT nút chính theo bước (Bắt đầu → Xác nhận hoàn thành) + menu ⋯:
 * Chuyển giao · Lùi về Chờ thực hiện (khi chưa có ảnh / «Đã làm» / phiếu OT) · Mở lại việc (bắt buộc lý do;
 * quyền Sửa trang nguồn, hoặc người phụ trách trong 30 phút sau khi bấm). Luật ở máy chủ
 * (staff_task_service.status_options / set_task_status), ở đây chỉ hiện nút được phép.
 */
const STEPS = [
  { value: 'assigned', label: 'Chờ thực hiện' },
  { value: 'in_progress', label: 'Đang làm' },
  { value: 'done', label: 'Hoàn thành' },
]

export default function TaskStatusSection({ task, saving, openTask, onApply, onComplete, onHandover }) {
  const [options, setOptions] = useState(null)
  const [reopening, setReopening] = useState(false)
  const [form] = Form.useForm()

  useEffect(() => {
    let alive = true
    setOptions(null)
    if (task.status !== 'in_progress' && task.status !== 'done') return undefined
    api.get(`/staff-tasks/${task.id}/status-options/`)
      .then(({ data }) => { if (alive) setOptions(data) })
      .catch(() => { if (alive) setOptions(null) })
    return () => { alive = false }
  }, [task.id, task.status, task.completed_at])

  const at = STEPS.findIndex((step) => step.value === task.status)
  const busy = Boolean(saving)
  const back = options?.back
  const reopen = options?.reopen

  let primary = null
  if (task.status === 'assigned') {
    primary = (
      <Popconfirm title="Bắt đầu làm việc này?" okText="Bắt đầu" cancelText="Để sau" onConfirm={() => onApply('in_progress')}>
        <Button type="primary" icon={<PlayCircleOutlined />} loading={saving === 'status:in_progress'} disabled={busy}>
          Bắt đầu
        </Button>
      </Popconfirm>
    )
  } else if (task.status === 'in_progress') {
    primary = (
      <Button type="primary" icon={<CheckOutlined />} loading={saving === 'status:done'} disabled={busy} onClick={onComplete}>
        Xác nhận hoàn thành
      </Button>
    )
  }

  const menu = []
  if (openTask) {
    menu.push({ key: 'handover', icon: <SwapOutlined />, label: 'Chuyển giao…', onClick: onHandover })
  }
  if (task.status === 'in_progress') {
    menu.push({
      key: 'back',
      icon: <RollbackOutlined />,
      disabled: !back?.allowed,
      label: back?.allowed ? 'Lùi về Chờ thực hiện…' : (
        <span title={back?.reason || ''}>Lùi về Chờ thực hiện{back?.reason ? ' — không được' : ''}</span>
      ),
      onClick: () => Modal.confirm({
        title: 'Lùi việc về Chờ thực hiện?',
        content: 'Dùng khi lỡ bấm Bắt đầu mà việc chưa làm. Phiếu nguồn cũng về Chờ thực hiện.',
        okText: 'Lùi về Chờ thực hiện',
        cancelText: 'Đóng',
        onOk: () => onApply('assigned'),
      }),
    })
  }
  if (task.status === 'done') {
    menu.push({
      key: 'reopen',
      icon: <UndoOutlined />,
      danger: true,
      disabled: !reopen?.allowed,
      label: reopen?.allowed ? 'Mở lại việc…' : <span title={reopen?.reason || ''}>Mở lại việc — không được</span>,
      onClick: () => { form.resetFields(); setReopening(true) },
    })
  }

  const submitReopen = async () => {
    const { reason } = await form.validateFields()
    const ok = await onApply('in_progress', { reason: reason.trim() })
    if (ok) setReopening(false)
  }

  const hint = task.status === 'in_progress' && back && !back.allowed ? back.reason
    : task.status === 'done' && reopen && !reopen.allowed ? reopen.reason
      : task.status === 'done' && reopen?.until ? `Lỡ bấm nhầm: bạn mở lại được tới ${dayjs(reopen.until).format('HH:mm')} (⋯ → Mở lại việc).`
        : null

  return (
    <section className="task-drawer__section">
      <div className="task-drawer__label">Trạng thái</div>
      <div className="task-drawer__project-steps">
        {STEPS.map((step, index) => {
          const state = index < at ? 'is-done' : index === at ? 'is-current' : ''
          return <span key={step.value} className={`task-drawer__project-step ${state}`}>{step.label}</span>
        })}
      </div>
      {primary || menu.length ? (
        <div className="task-drawer__status-actions">
          {primary}
          {menu.length ? (
            <Dropdown menu={{ items: menu }} trigger={['click']} placement="bottomRight" disabled={busy}>
              <Button icon={<MoreOutlined />} aria-label="Thao tác khác">{primary ? null : 'Thao tác'}</Button>
            </Dropdown>
          ) : null}
        </div>
      ) : null}
      {hint ? <div className="task-drawer__project-hint">{hint}</div> : null}

      <Modal
        title="Mở lại việc đã hoàn thành"
        open={reopening}
        onCancel={() => setReopening(false)}
        onOk={submitReopen}
        okText="Mở lại (về Đang làm)"
        okButtonProps={{ danger: true }}
        cancelText="Đóng"
        confirmLoading={saving === 'status:in_progress'}
        destroyOnClose
      >
        <p style={{ marginTop: 0 }}>
          Việc về <b>Đang làm</b>, phiếu nguồn mở lại theo. Giờ hoàn thành đã xác nhận bị xóa — khi xong phải
          «Xác nhận hoàn thành» lại; KPI và tiến độ tính lại. Thao tác được ghi nhật ký kèm lý do.
        </p>
        <Form form={form} layout="vertical">
          <Form.Item name="reason" label="Lý do mở lại" rules={[{ required: true, whitespace: true, message: 'Nhập lý do mở lại' }]}>
            <Input.TextArea rows={2} maxLength={255} placeholder="Ví dụ: bấm nhầm, khách báo còn lỗi, chưa xong hạng mục" />
          </Form.Item>
        </Form>
      </Modal>
    </section>
  )
}
