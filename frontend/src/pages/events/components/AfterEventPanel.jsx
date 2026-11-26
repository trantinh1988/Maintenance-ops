import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Empty, Input, Popconfirm, Skeleton, Upload, message } from 'antd'
import { DeleteOutlined, EyeOutlined, InboxOutlined } from '@ant-design/icons'
import useModulePermission from '../../../hooks/useModulePermission'
import { getApiErrorMessage } from '../../../utils/api'
import { eventApi } from '../eventApi'

/** Sau sự kiện: album ảnh hiện trên trang cảm ơn (link hết hiệu lực tự chuyển sang trang này). */
export default function AfterEventPanel({ event }) {
  const perm = useModulePermission('events')
  const [data, setData] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [queue, setQueue] = useState([])
  const [preview, setPreview] = useState(null)

  const load = useCallback(() => {
    eventApi.album(event.id).then(setData).catch((err) => { setData({ photos: [], max: 40 }); message.error(getApiErrorMessage(err, 'Không tải được album')) })
  }, [event.id])
  useEffect(() => { load() }, [load])
  useEffect(() => { eventApi.previewLink(event.id).then(setPreview).catch(() => setPreview(null)) }, [event.id])

  // Gom các file chọn cùng lúc thành một lần tải
  useEffect(() => {
    if (!queue.length) return undefined
    const t = setTimeout(async () => {
      const files = queue
      setQueue([])
      setUploading(true)
      try {
        const res = await eventApi.uploadAlbum(event.id, files)
        setData((d) => ({ ...d, photos: res.photos }))
        if (res.added) message.success(`Đã thêm ${res.added} ảnh`)
        res.errors.forEach((e) => message.warning(e))
      } catch (err) {
        message.error(getApiErrorMessage(err, 'Chưa tải được ảnh'))
      } finally {
        setUploading(false)
      }
    }, 150)
    return () => clearTimeout(t)
  }, [queue, event.id])

  const origin = preview ? new URL(preview.url).origin : ''
  const remove = async (pid) => {
    setData((d) => ({ ...d, photos: d.photos.filter((p) => p.id !== pid) }))
    try { await eventApi.removeAlbumPhoto(event.id, pid) } catch { load() }
  }
  const caption = async (pid, value) => {
    try { await eventApi.updateAlbumPhoto(event.id, pid, value) } catch { message.error('Chưa lưu được chú thích') }
  }

  return (
    <div className="af">
      <Alert type="info" showIcon
        message="Khi thiệp hết hiệu lực («Hết hiệu lực» ở tab Giao diện & hiệu lực), mọi link tự chuyển thành trang cảm ơn: lời cảm ơn, album ảnh dưới đây và link album (nếu có). Khách đã check-in thấy lời cảm ơn theo tên."
        description={<span>Lời cảm ơn và link album Google Photos / Drive sửa ở tab <b>Nội dung thiệp</b> → «Trước ngày mở & trang cảm ơn».</span>} />
      <div className="af-head">
        <div className="ev-field-label" style={{ margin: 0 }}>Album ảnh ({data?.photos.length || 0}/{data?.max || 40})</div>
        {preview ? <Button icon={<EyeOutlined />} href={`${preview.url}&as=ended`} target="_blank" rel="noreferrer">Xem trang cảm ơn</Button> : null}
      </div>
      {perm.canEdit ? (
        <Upload.Dragger multiple accept="image/png,image/jpeg,image/webp" showUploadList={false} disabled={uploading}
          beforeUpload={(file) => { setQueue((qq) => [...qq, file]); return false }}>
          <p className="ant-upload-drag-icon"><InboxOutlined /></p>
          <p>{uploading ? 'Đang tải ảnh…' : 'Kéo thả ảnh hoặc bấm để chọn (nhiều ảnh một lần)'}</p>
          <p className="ev-hint">PNG / JPG / WEBP ≤ 10 MB mỗi ảnh. Ảnh được nén lại (≤ 1600 px) và lưu cùng dữ liệu app (có trong backup).</p>
        </Upload.Dragger>
      ) : null}
      {!data ? <Skeleton active /> : data.photos.length ? (
        <div className="af-grid">
          {data.photos.map((p) => (
            <figure key={p.id} className="af-item">
              <img src={`${origin}${p.thumb_url}`} alt={p.caption || ''} loading="lazy" />
              <figcaption>
                <Input size="small" placeholder="Chú thích" defaultValue={p.caption} maxLength={200} disabled={!perm.canEdit}
                  onBlur={(e) => { if (e.target.value !== p.caption) caption(p.id, e.target.value) }} />
                {perm.canEdit ? (
                  <Popconfirm title="Xóa ảnh này?" okText="Xóa" cancelText="Hủy" onConfirm={() => remove(p.id)}>
                    <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label="Xóa ảnh" />
                  </Popconfirm>
                ) : null}
              </figcaption>
            </figure>
          ))}
        </div>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có ảnh. Sau sự kiện, tải ảnh đẹp nhất lên đây." />}
    </div>
  )
}
