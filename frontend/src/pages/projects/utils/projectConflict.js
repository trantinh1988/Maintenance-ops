import { Modal } from 'antd'

export const isProjectVersionConflict = (error) =>
  error?.response?.status === 409 && error?.response?.data?.error === 'version_conflict'

export const showProjectVersionConflict = (error, onReload) => {
  if (!isProjectVersionConflict(error)) return false
  const data = error.response.data
  Modal.warning({
    title: 'Dữ liệu đã thay đổi',
    content:
      data?.message ||
      'Dự án đã được cập nhật bởi người khác trong lúc bạn chỉnh sửa. Vui lòng tải lại dữ liệu.',
    okText: 'Tải lại',
    onOk: () => {
      if (onReload) onReload()
    },
  })
  return true
}
