import { useEffect, useState } from 'react'
import { Button, Modal, Space, Typography } from 'antd'
import { useNavigate } from 'react-router-dom'
import api from '../../utils/api'

/**
 * Sau «Xác nhận hoàn thành» (web, cùng ý tin Telegram «Tiếp theo?»): đội còn ở công trình của việc vừa xong →
 * hỏi người phụ trách bước tiếp. 🏠 Về công ty / 🚐 Đi tiếp việc khác = mở Bảng công việc đúng việc với hộp
 * «Ghi giờ di chuyển» mở sẵn chiều đó (?travel=back|out). Chặng về ghi được trong ngày hoàn thành.
 * source = { kind, id } (kind = loại việc của Bảng công việc). Không có ai ở ngoài → không hiện gì.
 */
export default function TravelNextModal({ source, onClose }) {
  const navigate = useNavigate()
  const [data, setData] = useState(null)

  useEffect(() => {
    setData(null)
    if (!source?.kind || !source?.id) return undefined
    let alive = true
    api.get('/staff-tasks/overtime/travel-next/', { params: { source_type: source.kind, source_id: source.id } })
      .then((response) => {
        if (!alive) return
        if (response.data?.here?.length) setData(response.data)
        else onClose()
      })
      .catch(() => alive && onClose())
    return () => { alive = false }
  }, [source?.kind, source?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const go = (sourceType, sourceId, direction) => {
    onClose()
    navigate(`/tasks?source_type=${sourceType}&source_id=${sourceId}&travel=${direction}`)
  }

  return (
    <Modal
      open={Boolean(data)}
      title="🚐 Đội còn ở công trình — tiếp theo đi đâu?"
      onCancel={onClose}
      footer={<Button onClick={onClose}>Để sau</Button>}
      destroyOnClose
    >
      {data ? (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Typography.Text>
            Đang ở công trình: <b>{data.here.join(', ')}</b>
          </Typography.Text>
          <Button type="primary" block onClick={() => go(source.kind, source.id, 'back')}>
            🏠 Về công ty
          </Button>
          {data.next_jobs.length ? (
            <>
              <Typography.Text type="secondary">Hoặc đi tiếp tới việc khác bạn phụ trách:</Typography.Text>
              {data.next_jobs.map((job) => (
                <Button
                  key={`${job.source_type}:${job.source_id}`}
                  block
                  onClick={() => go(job.source_type, job.source_id, 'out')}
                  style={{ whiteSpace: 'normal', height: 'auto', textAlign: 'left' }}
                >
                  🚐 Đi tiếp: {job.label}
                </Button>
              ))}
            </>
          ) : null}
          <Typography.Text type="secondary">
            Bấm nút rồi chụp ảnh lúc khởi hành. Chặng về chỉ ghi được trong ngày hoàn thành; chỉ tính phần ngoài giờ
            hành chính, hệ số 1.
          </Typography.Text>
        </Space>
      ) : null}
    </Modal>
  )
}
