import { useCallback, useState } from 'react'
import { Modal, message } from 'antd'
import { markWorkDay, updateStaffTaskStatus } from './api'
import { lastWorkDay } from './taskModel'

const errorText = (err, fallback) => err?.response?.data?.detail || fallback

/**
 * Thao tác nhanh trên thẻ việc (không mở chi tiết): Bắt đầu, Đã làm ngày này.
 * onChanged(updatedTask?) — trang gộp bản ghi mới hoặc tải lại nền.
 */
export default function useTaskActions(onChanged) {
  const [busyKey, setBusyKey] = useState('')

  const run = useCallback(async (key, action, success) => {
    setBusyKey(key)
    try {
      const updated = await action()
      message.success(typeof success === 'function' ? success(updated) : success)
      onChanged(updated || undefined)
    } catch (err) {
      message.error(errorText(err, 'Không cập nhật được việc'))
    } finally {
      setBusyKey('')
    }
  }, [onChanged])

  const start = useCallback((task) => run(
    `${task.id}:start`,
    () => updateStaffTaskStatus(task.id, { status: 'in_progress' }),
    'Đã chuyển sang Đang làm',
  ), [run])

  const markDay = useCallback((task, day) => {
    const closesTicket = task.source_type !== 'project' && day === lastWorkDay(task)
    const execute = () => run(
      `${task.id}:day`,
      async () => {
        const saved = await markWorkDay({
          sourceType: task.source_type,
          sourceId: task.source_id,
          workDate: day,
          done: true,
        })
        return saved?.task || null
      },
      (updated) => (updated ? 'Đã làm ngày cuối, phiếu đã hoàn thành' : 'Đã xác nhận đã làm ngày này'),
    )
    if (!closesTicket) {
      execute()
      return
    }
    Modal.confirm({
      title: 'Ngày làm cuối của phiếu',
      content: 'Xác nhận đã làm ngày này sẽ hoàn thành phiếu ở trang nguồn.',
      okText: 'Xác nhận hoàn thành',
      cancelText: 'Để sau',
      onOk: execute,
    })
  }, [run])

  return { busyKey, start, markDay }
}
