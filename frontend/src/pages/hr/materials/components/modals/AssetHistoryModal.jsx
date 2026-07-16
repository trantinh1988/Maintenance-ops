import { Modal, Table } from 'antd'
import { assetHistoryColumns } from '../historyColumns'

const AssetHistoryModal = ({ open, asset, rows, loading, onCancel }) => (
  <Modal
    rootClassName="materials-modal"
    title={`Lịch sử — ${asset?.asset_code || ''} ${asset?.name || ''}`}
    open={open}
    onCancel={onCancel}
    footer={null}
    width={720}
    destroyOnClose
    styles={{ body: { overflowX: 'hidden' } }}
  >
    <Table
      className="materials-table"
      rowKey="id"
      loading={loading}
      columns={assetHistoryColumns}
      dataSource={rows}
      size="small"
      pagination={{ pageSize: 10, hideOnSinglePage: true }}
      scroll={{ y: 360 }}
      tableLayout="fixed"
      locale={{ emptyText: 'Chưa có lịch sử' }}
    />
  </Modal>
)

export default AssetHistoryModal
