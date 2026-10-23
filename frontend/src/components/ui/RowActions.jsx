import { Button, Dropdown, Modal, Popconfirm, Tooltip } from 'antd'
import { MoreOutlined } from '@ant-design/icons'
import { TONE } from '../../theme'

/**
 * Cột thao tác của một dòng bảng — cùng hình thức ở mọi trang.
 * Hiện tối đa `max` nút icon (kèm tooltip); phần còn lại gom vào menu "⋯".
 * Thao tác `danger` luôn hỏi xác nhận; thao tác khác hỏi khi có `confirm`.
 *
 * actions: [{
 *   key, label, icon, onClick,
 *   danger?, tone? ('success' | 'warning' — tô màu icon theo ý nghĩa),
 *   confirm?      câu hỏi xác nhận (danger mặc định "Xóa mục này?"),
 *   description?  dòng giải thích dưới câu hỏi,
 *   okText?       chữ nút đồng ý (mặc định = label),
 *   hidden?, disabled?
 * }]
 */
const RowActions = ({ actions = [], max = 3 }) => {
  const list = actions.filter((a) => a && !a.hidden)
  if (list.length === 0) return null

  // Hơn `max` thao tác: giữ max-1 nút, chừa chỗ cho "⋯"
  const inlineCount = list.length > max ? max - 1 : list.length
  const inline = list.slice(0, inlineCount)
  const overflow = list.slice(inlineCount)

  const needsConfirm = (a) => a.danger || !!a.confirm
  const confirmText = (a) => a.confirm || `${a.label || 'Xóa'} mục này?`
  const toneStyle = (a) => (a.tone && !a.danger && TONE[a.tone] ? { color: TONE[a.tone].color } : undefined)

  const renderButton = (a) => {
    const button = (
      <Button
        type="text"
        size="small"
        danger={a.danger}
        disabled={a.disabled}
        icon={a.icon}
        style={toneStyle(a)}
        aria-label={a.label}
        onClick={needsConfirm(a) ? (e) => e.stopPropagation() : (e) => { e.stopPropagation(); a.onClick?.() }}
      />
    )
    if (!needsConfirm(a)) {
      return (
        <Tooltip key={a.key} title={a.label}>
          {button}
        </Tooltip>
      )
    }
    return (
      <Popconfirm
        key={a.key}
        title={confirmText(a)}
        description={a.description}
        okText={a.okText || a.label || 'Đồng ý'}
        okButtonProps={a.danger ? { danger: true } : undefined}
        cancelText="Hủy"
        onConfirm={(e) => { e?.stopPropagation(); a.onClick?.() }}
        onCancel={(e) => e?.stopPropagation()}
      >
        <Tooltip title={a.label}>{button}</Tooltip>
      </Popconfirm>
    )
  }

  const onMenuClick = ({ key, domEvent }) => {
    domEvent.stopPropagation()
    const a = overflow.find((x) => x.key === key)
    if (!a) return
    if (!needsConfirm(a)) {
      a.onClick?.()
      return
    }
    Modal.confirm({
      title: confirmText(a),
      content: a.description,
      okText: a.okText || a.label || 'Đồng ý',
      okButtonProps: a.danger ? { danger: true } : undefined,
      cancelText: 'Hủy',
      onOk: () => a.onClick?.(),
    })
  }

  return (
    <div className="ui-row-actions" onClick={(e) => e.stopPropagation()}>
      {inline.map(renderButton)}
      {overflow.length > 0 && (
        <Dropdown
          trigger={['click']}
          menu={{
            items: overflow.map((a) => ({
              key: a.key,
              label: a.label,
              icon: a.icon,
              danger: a.danger,
              disabled: a.disabled,
            })),
            onClick: onMenuClick,
          }}
        >
          <Button type="text" size="small" icon={<MoreOutlined />} aria-label="Thao tác khác" />
        </Dropdown>
      )}
    </div>
  )
}

export default RowActions
