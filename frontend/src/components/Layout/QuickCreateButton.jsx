import { useMemo } from 'react'
import { Button, Dropdown } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { TONE } from '../../theme'
import { allowedQuickCreate } from './quickActions'

/**
 * "+ Tạo nhanh" trên header: mở form tạo có sẵn của module (`?create=1`), lọc theo quyền create.
 * Không có quyền tạo mục nào → không hiện nút.
 */
const QuickCreateButton = ({ user, isMobile, resolveIcon }) => {
  const navigate = useNavigate()
  const actions = useMemo(() => allowedQuickCreate(user), [user])
  if (actions.length === 0) return null

  const items = actions.map((a) => {
    const tone = TONE[a.tone] || TONE.neutral
    return {
      key: a.key,
      label: (
        <span className="app-quick-create-item">
          <span className="app-quick-create-icon" style={{ color: tone.color, background: tone.bg }}>
            {resolveIcon(a.iconName)}
          </span>
          <span className="app-quick-create-text">
            <span className="app-quick-create-label">{a.label}</span>
            <span className="app-quick-create-hint">{a.hint}</span>
          </span>
        </span>
      ),
    }
  })

  const onClick = ({ key }) => {
    const action = actions.find((a) => a.key === key)
    if (action) navigate(action.path)
  }

  return (
    <Dropdown
      menu={{ items, onClick }}
      trigger={['click']}
      placement="bottomRight"
      overlayClassName="app-quick-create-menu"
    >
      {isMobile ? (
        <Button type="primary" shape="circle" icon={<PlusOutlined />} aria-label="Tạo nhanh" />
      ) : (
        <Button type="primary" icon={<PlusOutlined />}>Tạo nhanh</Button>
      )}
    </Dropdown>
  )
}

export default QuickCreateButton
