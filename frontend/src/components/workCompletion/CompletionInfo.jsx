import { useEffect, useState } from 'react'
import { Typography } from 'antd'
import { CheckCircleOutlined } from '@ant-design/icons'
import api from '../../utils/api'
import StatusTag from '../ui/StatusTag'
import { confirmLine, fmtDateTime, formatDelay } from './completionModel'
import './completeWork.css'

const { Text } = Typography

/**
 * Dòng «Hoàn thành … · ai xác nhận, lúc nào» trong chi tiết việc đã xong.
 * Không có bản ghi (việc xong trước khi có tính năng, hoặc chưa xong) → không hiện gì.
 */
export default function CompletionInfo({ kind, id, done = true, refreshKey }) {
  const [record, setRecord] = useState(null)

  useEffect(() => {
    let alive = true
    setRecord(null)
    if (!kind || !id || !done) return undefined
    api.get('/work-completion/info/', { params: { kind, ids: id } })
      .then(({ data }) => {
        if (alive) setRecord(data?.records?.[id] || data?.records?.[String(id)] || null)
      })
      .catch(() => {})
    return () => { alive = false }
  }, [kind, id, done, refreshKey])

  if (!record) return null
  return (
    <div className="cw-info">
      <CheckCircleOutlined />
      <Text>Hoàn thành <Text strong>{fmtDateTime(record.completed_at)}</Text></Text>
      <Text type="secondary">· {confirmLine(record)}</Text>
      {record.on_behalf ? <StatusTag tone="info">Xác nhận thay</StatusTag> : null}
      {record.late ? (
        <StatusTag tone="warning">Xác nhận trễ {formatDelay(record.delay_minutes)}</StatusTag>
      ) : null}
      {record.time_entered ? <Text type="secondary">· giờ do người xác nhận nhập</Text> : null}
      {record.note ? <Text type="secondary">· Ghi chú: {record.note}</Text> : null}
    </div>
  )
}
