import { Drawer, Empty, Typography } from 'antd'
import dayjs from 'dayjs'
import { StatusTag } from '../../../../components/ui'
import { formatDay } from '../otSettingsModel'

const { Text } = Typography

/** Lịch sử sửa Cài đặt OT: ai, khi nào, áp dụng từ ngày nào, trường cũ → mới. */
export default function HistoryDrawer({ open, onClose, items }) {
  return (
    <Drawer title="Lịch sử thay đổi Cài đặt OT" open={open} onClose={onClose} width={520}>
      {items?.length ? items.map((row) => (
        <div className="ot-history" key={row.id}>
          <div className="ot-history-head">
            <StatusTag tone={row.kind === 'pay' ? 'warning' : 'info'}>{row.kind_label}</StatusTag>
            <Text strong>{row.changed_by || 'Hệ thống'}</Text>
            <Text type="secondary">{dayjs(row.changed_at).format('HH:mm DD/MM/YYYY')}</Text>
          </div>
          <Text type="secondary">
            {row.action === 'delete' ? 'Xóa bản' : 'Áp dụng'} từ {formatDay(row.effective_from)}
          </Text>
          {(row.changes || []).map(([field, label, before, after]) => (
            <div className="ot-history-line" key={field}>
              <span>{label}:</span> <Text delete type="secondary">{before}</Text> → <Text>{after}</Text>
            </div>
          ))}
        </div>
      )) : <Empty description="Chưa có thay đổi" />}
    </Drawer>
  )
}
