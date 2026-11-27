// Dải thông báo nghỉ lễ trên trang Hôm nay (trang Thông báo GĐ4): thông báo «Đã chốt» từ 10 ngày trước kỳ nghỉ tới
// hết ngày nghỉ cuối (backend announcements.banner_rows). Ai đăng nhập cũng thấy; ẩn từng thông báo theo người
// dùng (localStorage). «Xem poster» = ảnh bản nhân viên.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Modal, Spin } from 'antd'
import { CloseOutlined, NotificationOutlined, PictureOutlined } from '@ant-design/icons'
import api from '../../../utils/api'
import { useAuthStore } from '../../../store/authStore'

const CACHE_KEY = 'mo_ann_current'
const CACHE_MS = 10 * 60 * 1000

function readCache() {
  try {
    const raw = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null')
    return raw && Date.now() - raw.at < CACHE_MS ? raw.data : null
  } catch {
    return null
  }
}

const hiddenKey = (userId) => `mo_ann_hidden:${userId || 'x'}`
function readHidden(userId) {
  try {
    return new Set(JSON.parse(localStorage.getItem(hiddenKey(userId)) || '[]'))
  } catch {
    return new Set()
  }
}

function PosterModal({ item, onClose }) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    if (!item) return undefined
    let url = null
    let alive = true
    setSrc(null)
    api.get(`/announcements-current/${item.id}/poster/`, { responseType: 'blob' })
      .then((r) => { url = URL.createObjectURL(r.data); if (alive) setSrc(url) })
      .catch(() => { if (alive) setSrc('') })
    return () => { alive = false; if (url) URL.revokeObjectURL(url) }
  }, [item])
  return (
    <Modal open={Boolean(item)} onCancel={onClose} footer={null} title={item?.title} width={520} destroyOnHidden centered>
      {src === null ? <div className="dash-ann-loading"><Spin /></div> : null}
      {src ? <img src={src} alt={item?.title} className="dash-ann-poster" /> : null}
      {src === '' ? <p>Chưa có ảnh poster cho thông báo này.</p> : null}
    </Modal>
  )
}

export default function AnnouncementStrip() {
  const navigate = useNavigate()
  const userId = useAuthStore((s) => s.user?.id)
  const [data, setData] = useState(readCache)
  const [hidden, setHidden] = useState(() => readHidden(userId))
  const [viewing, setViewing] = useState(null)

  useEffect(() => {
    if (data) return
    api.get('/announcements-current/').then((r) => {
      setData(r.data)
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data: r.data })) } catch { /* bỏ qua */ }
    }).catch(() => setData({ items: [] }))
  }, [data])

  const hide = (id) => {
    const next = new Set(hidden)
    next.add(id)
    setHidden(next)
    try { localStorage.setItem(hiddenKey(userId), JSON.stringify([...next].slice(-30))) } catch { /* bỏ qua */ }
  }

  const items = (data?.items || []).filter((it) => !hidden.has(it.id))
  if (!items.length) return null
  return (
    <div className="dash-ann" role="region" aria-label="Thông báo nghỉ lễ">
      {items.map((it) => (
        <div key={it.id} className="dash-ann-item">
          <NotificationOutlined className="dash-ann-icon" aria-hidden />
          <div className="dash-ann-body">
            <div className="dash-ann-title">{it.title}</div>
            <div className="dash-ann-span">{it.span}</div>
            {it.duty || it.note ? <div className="dash-ann-sub">{[it.duty && `Trực sự cố: ${it.duty}`, it.note].filter(Boolean).join(' · ')}</div> : null}
          </div>
          <div className="dash-ann-actions">
            {it.has_poster ? <Button size="small" icon={<PictureOutlined />} onClick={() => setViewing(it)}>Xem poster</Button> : null}
            {data.can_open ? (
              <Button size="small" type="link" onClick={() => navigate(`/announcements?year=${(it.start_date || '').slice(0, 4) || ''}&id=${it.id}`)}>Mở</Button>
            ) : null}
            <Button size="small" type="text" icon={<CloseOutlined />} aria-label="Ẩn thông báo này" title="Ẩn thông báo này" onClick={() => hide(it.id)} />
          </div>
        </div>
      ))}
      <PosterModal item={viewing} onClose={() => setViewing(null)} />
    </div>
  )
}
