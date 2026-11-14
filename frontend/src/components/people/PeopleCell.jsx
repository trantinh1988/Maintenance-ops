import { useEffect, useState } from 'react'
import { Avatar, Tooltip } from 'antd'
import { avatarSrc } from '../UserAvatar'
import { useAvatarUrl } from './avatarStore'
import './peopleCell.css'

/**
 * Ô «Phụ trách · nhân viên» dùng chung cho tab Danh sách (Sự cố, Sửa chữa, Điều phối bảo trì, Hạng mục nhỏ)
 * và Hàng đợi: ảnh đại diện thật của người chính + tên, dòng dưới = người cùng làm.
 *   leaderId / leaderName  người chính (thường là người phụ trách)
 *   staff                  tên người thực hiện (đã bỏ người chính hay chưa đều được — tự bỏ trùng)
 *   staffPrefix            chữ đầu dòng phụ ('NV: ' mặc định)
 *   staffLine              ghi đè dòng phụ (null = ẩn dòng phụ)
 *   emptyStaff             { text, tone } khi chưa có người thực hiện (vd. «Chưa có nhân sự» cam)
 *   unassignedLabel        chữ khi chưa có người chính
 */
export const initialsOf = (name) => {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean)
  if (!words.length) return '?'
  return words.slice(-2).map((w) => w[0]).join('').toUpperCase()
}

/** Ảnh đại diện thật; chưa có ảnh / lỗi tải = chữ viết tắt tên; chưa có người = «?» viền đứt. */
export function PersonAvatar({ userId, name, size = 28, className = '' }) {
  const src = avatarSrc(useAvatarUrl(userId))
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [src])
  if (!name) {
    return <Avatar size={size} className={`pc-avatar is-none ${className}`}>?</Avatar>
  }
  const showImage = Boolean(src) && !broken
  return (
    <Avatar
      size={size}
      className={`pc-avatar${showImage ? ' is-image' : ''} ${className}`}
      src={showImage ? src : undefined}
      alt={name}
      onError={() => { setBroken(true); return false }}
    >
      {initialsOf(name)}
    </Avatar>
  )
}

export default function PeopleCell({
  leaderId,
  leaderName,
  staff = [],
  staffPrefix = 'NV: ',
  staffLine,
  emptyStaff,
  unassignedLabel = 'Chưa phân công',
  size = 28,
}) {
  const others = Array.from(new Set((staff || []).filter(Boolean))).filter((n) => n !== leaderName)
  const line = staffLine !== undefined ? staffLine : (others.length ? `${staffPrefix}${others.join(', ')}` : null)
  const tip = [
    leaderName ? `Phụ trách: ${leaderName}` : null,
    others.length ? `Thực hiện: ${others.join(', ')}` : null,
  ].filter(Boolean).join('\n')
  return (
    <Tooltip title={tip ? <span style={{ whiteSpace: 'pre-line' }}>{tip}</span> : null}>
      <div className="pc-person">
        <PersonAvatar userId={leaderId} name={leaderName} size={size} />
        <div className="pc-text">
          <div className={`pc-name${leaderName ? '' : ' is-none'}`}>{leaderName || unassignedLabel}</div>
          {line ? (
            <div className="pc-sub">{line}</div>
          ) : emptyStaff && staffLine === undefined ? (
            <div className={`pc-sub is-${emptyStaff.tone || 'neutral'}`}>{emptyStaff.text}</div>
          ) : null}
        </div>
      </div>
    </Tooltip>
  )
}
