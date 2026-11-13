import { useEffect, useState } from 'react'
import { Avatar } from 'antd'
import { UserOutlined } from '@ant-design/icons'
import { getApiBaseURL } from '../utils/api'

/**
 * URL ảnh đại diện từ `avatar_url` của API (`/api/public/avatar/<id>/<version>/`).
 * Ghép với gốc API hiện tại (dev: http://localhost:8000/api) — backend trả đường dẫn bắt đầu bằng /api.
 */
export function avatarSrc(avatarUrl) {
  if (!avatarUrl || typeof avatarUrl !== 'string') return null
  const path = avatarUrl.replace(/^\/api(?=\/)/, '')
  return `${getApiBaseURL()}${path}`
}

/** Avatar của một người: có ảnh thì hiện ảnh, lỗi tải / chưa có ảnh = biểu tượng người. */
export default function UserAvatar({ user, className, ...props }) {
  const src = avatarSrc(user?.avatar_url)
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [src])
  const showImage = Boolean(src) && !broken
  return (
    <Avatar
      {...props}
      className={[className, showImage ? 'app-user-avatar--image' : ''].filter(Boolean).join(' ')}
      src={showImage ? src : undefined}
      icon={showImage ? undefined : <UserOutlined />}
      alt={user?.full_name || user?.username || ''}
      onError={() => {
        setBroken(true)
        return false
      }}
    />
  )
}
