import { Badge, Button, Drawer, Empty, Space, Spin, Table, Tag, Typography } from 'antd'
import dayjs from 'dayjs'
import { useIsMobile } from '../../../../../hooks/useIsMobile'
import { DEST_TYPE_COLORS, DEST_TYPE_LABELS, MOVEMENT_STATUS_LABELS } from '../../constants'
import { assetHistoryColumns } from '../historyColumns'
import MovementTimeline from '../MovementTimeline'

const { Text } = Typography

function AssetHistoryCardList({ rows, loading }) {
  if (loading) {
    return (
      <div className="materials-m-loading">
        <Spin />
      </div>
    )
  }

  if (!rows?.length) {
    return <Empty description="Chưa có lịch sử" className="materials-m-empty" />
  }

  return (
    <div className="materials-m-card-list materials-m-asset-history">
      {rows.map((r) => {
        const place = r.building_name || r.project_name || r.purpose_label || '—'
        const slipPrimary =
          r.status === 'closed' && r.return_slip_code
            ? r.return_slip_code
            : r.slip_code || r.code || '—'
        const slipBorrow =
          r.status === 'closed' && r.return_slip_code
            ? r.slip_code || r.code || null
            : null
        const returnOrDue = r.actual_return_at
          ? dayjs(r.actual_return_at).format('DD/MM/YY HH:mm')
          : r.expected_return_at
            ? `Hạn ${dayjs(r.expected_return_at).format('DD/MM/YY')}`
            : '—'

        return (
          <div
            key={r.id}
            className={`materials-m-card${r.is_overdue ? ' is-overdue' : ''}`}
          >
            <div className="materials-m-card-title-row">
              <span className="materials-slip-link">{slipPrimary}</span>
              <Space size={4} wrap>
                <Tag
                  color={
                    r.status === 'open' ? 'blue' : r.status === 'closed' ? 'green' : 'red'
                  }
                >
                  {MOVEMENT_STATUS_LABELS[r.status] || r.status}
                </Tag>
                {r.is_overdue && <Badge status="error" />}
              </Space>
            </div>
            {slipBorrow ? (
              <Text type="secondary" style={{ fontSize: 12 }}>
                Mượn: {slipBorrow}
              </Text>
            ) : null}
            <div className="materials-m-card-meta">
              <div className="materials-m-history-row">
                <span className="materials-m-history-label">Loại xuất</span>
                <Space size={4} wrap>
                  <Tag color={DEST_TYPE_COLORS[r.destination_type] || 'default'}>
                    {DEST_TYPE_LABELS[r.destination_type] || r.destination_type || '—'}
                  </Tag>
                  {r.location_locked ? <Tag color="gold">Cố định</Tag> : null}
                </Space>
              </div>
              <div className="materials-m-history-row">
                <span className="materials-m-history-label">Người mượn</span>
                <Text strong>{r.borrower_name || '—'}</Text>
              </div>
              <div className="materials-m-history-row">
                <span className="materials-m-history-label">Nơi / Dự án</span>
                <span className="materials-loc-main">{place}</span>
              </div>
              <div className="materials-m-history-row">
                <span className="materials-m-history-label">Mượn</span>
                <span>
                  {r.checkout_at ? dayjs(r.checkout_at).format('DD/MM/YY HH:mm') : '—'}
                </span>
              </div>
              <div className="materials-m-history-row">
                <span className="materials-m-history-label">Trả / Hạn</span>
                <span>{returnOrDue}</span>
              </div>
            </div>
            {r.events?.length > 0 && (
              <details className="materials-m-timeline">
                <summary>Nhật ký phiếu ({r.events.length})</summary>
                <MovementTimeline events={r.events} />
              </details>
            )}
          </div>
        )
      })}
    </div>
  )
}

const AssetHistoryModal = ({ open, asset, rows, loading, onCancel }) => {
  const isMobile = useIsMobile()

  return (
    <Drawer
      rootClassName="materials-drawer"
      title={`Lịch sử — ${asset?.asset_code || ''} ${asset?.name || ''}`}
      open={open}
      onClose={onCancel}
      width={isMobile ? '100%' : 'min(720px, 96vw)'}
      destroyOnClose
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={onCancel}>Đóng</Button>
        </Space>
      }
    >
      {isMobile ? (
        <AssetHistoryCardList rows={rows} loading={loading} />
      ) : (
        <Table
          className="materials-table"
          rowKey="id"
          loading={loading}
          columns={assetHistoryColumns}
          dataSource={rows}
          size="small"
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ y: 420 }}
          expandable={{
            expandedRowRender: (r) => <MovementTimeline events={r.events || []} />,
            rowExpandable: () => true,
          }}
          tableLayout="fixed"
          locale={{ emptyText: 'Chưa có lịch sử' }}
        />
      )}
    </Drawer>
  )
}

export default AssetHistoryModal
