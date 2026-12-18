import { Button, Drawer, Space, Table, Tag, Typography } from 'antd'
import { FileExcelOutlined, FilePdfOutlined, ImportOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import {
  CONDITION_LABELS,
  DEST_TYPE_COLORS,
  DEST_TYPE_LABELS,
  MOVEMENT_STATUS_LABELS,
} from '../../constants'
import { exportSlipExcel, exportSlipPdf } from '../../utils/exportMaterials'

const { Text } = Typography

/** onReturnOpen(items): nhận trả các thiết bị còn đang mượn trên phiếu mượn. */
const SlipModal = ({ open, loading, data, onCancel, canEdit = false, onReturnOpen }) => (
  <Drawer
    rootClassName="materials-drawer"
    title={
      data
        ? data.slip_type === 'return'
          ? `Phiếu trả ${data.slip_code}`
          : `Phiếu mượn ${data.slip_code}`
        : 'Phiếu công cụ - dụng cụ'
    }
    open={open}
    onClose={onCancel}
    width="min(820px, 96vw)"
    destroyOnClose
    footer={
      <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
        <Button onClick={onCancel}>Đóng</Button>
        {canEdit && onReturnOpen && data?.slip_type === 'borrow' && data?.open_count > 0 && (
          <Button
            icon={<ImportOutlined />}
            onClick={() => onReturnOpen((data.items || []).filter((m) => m.status === 'open'))}
          >
            Nhận trả {data.open_count} thiết bị còn mượn
          </Button>
        )}
        <Button
          icon={<FileExcelOutlined />}
          disabled={!data?.items?.length}
          onClick={() => exportSlipExcel(data)}
        >
          Xuất Excel
        </Button>
        <Button
          type="primary"
          icon={<FilePdfOutlined />}
          disabled={!data?.items?.length}
          onClick={() => exportSlipPdf(data)}
        >
          Xuất PDF
        </Button>
      </Space>
    }
  >
    {loading ? (
      <Text type="secondary">Đang tải phiếu…</Text>
    ) : data ? (
      <>
        <div className="materials-modal-meta">
          <div>
            <span className="mat-meta-label">
              {data.slip_type === 'return' ? 'Người trả' : 'Người mượn'}
            </span>
            <span className="mat-meta-value">{data.borrower_name || '—'}</span>
          </div>
          <div>
            <span className="mat-meta-label">Loại xuất</span>
            <span className="mat-meta-value">
              <Tag color={DEST_TYPE_COLORS[data.destination_type] || 'default'}>
                {DEST_TYPE_LABELS[data.destination_type] || data.destination_type || '—'}
              </Tag>
            </span>
          </div>
          {data.slip_type === 'return' ? (
            <>
              <div>
                <span className="mat-meta-label">Ngày trả</span>
                <span className="mat-meta-value">
                  {data.return_date ? dayjs(data.return_date).format('DD/MM/YYYY') : '—'}
                </span>
              </div>
              <div>
                <span className="mat-meta-label">Người nhận kho</span>
                <span className="mat-meta-value">{data.received_by_name || '—'}</span>
              </div>
              <div>
                <span className="mat-meta-label">Phiếu mượn gốc</span>
                <span className="mat-meta-value">{data.borrow_slip_code || '—'}</span>
              </div>
            </>
          ) : (
            <>
              <div>
                <span className="mat-meta-label">Ngày mượn</span>
                <span className="mat-meta-value">
                  {data.checkout_date ? dayjs(data.checkout_date).format('DD/MM/YYYY') : '—'}
                </span>
              </div>
              <div>
                <span className="mat-meta-label">Người xuất kho</span>
                <span className="mat-meta-value">{data.issued_by_name || '—'}</span>
              </div>
            </>
          )}
          <div>
            <span className="mat-meta-label">Nơi / Dự án</span>
            <span className="mat-meta-value">
              {data.building_name || data.project_name || data.purpose_label || '—'}
            </span>
          </div>
          <div className="mat-meta-span">
            <span className="mat-meta-label">Thiết bị</span>
            <span className="mat-meta-value">
              {data.item_count} thiết bị
              {data.slip_type === 'borrow' && data.open_count
                ? ` · ${data.open_count} đang mượn`
                : ''}
            </span>
          </div>
        </div>
        <Table
          className="materials-table"
          rowKey="id"
          size="small"
          pagination={false}
          dataSource={data.items || []}
          columns={
            data.slip_type === 'return'
              ? [
                  {
                    title: 'STT',
                    width: 50,
                    render: (_, __, i) => i + 1,
                  },
                  { title: 'Mã TB', dataIndex: 'asset_code', width: 110 },
                  { title: 'Tên thiết bị', dataIndex: 'asset_name' },
                  {
                    title: 'Loại VT',
                    dataIndex: 'category_name',
                    width: 110,
                    render: (v) => v || '—',
                  },
                  {
                    title: 'TT trả',
                    dataIndex: 'condition_in',
                    width: 90,
                    render: (v) => CONDITION_LABELS[v] || v || '—',
                  },
                  {
                    title: 'Ngày trả',
                    dataIndex: 'actual_return_at',
                    width: 120,
                    render: (v) => (v ? dayjs(v).format('DD/MM/YY HH:mm') : '—'),
                  },
                  {
                    title: 'Ghi chú',
                    key: 'flags',
                    width: 90,
                    render: (_, r) => (r.damage_flag ? 'Hư' : r.replace_flag ? 'Thay' : '—'),
                  },
                ]
              : [
                  {
                    title: 'STT',
                    width: 50,
                    render: (_, __, i) => i + 1,
                  },
                  { title: 'Mã TB', dataIndex: 'asset_code', width: 110 },
                  { title: 'Tên thiết bị', dataIndex: 'asset_name' },
                  {
                    title: 'Loại VT',
                    dataIndex: 'category_name',
                    width: 110,
                    render: (v) => v || '—',
                  },
                  {
                    title: 'TT',
                    dataIndex: 'status',
                    width: 100,
                    render: (s) => (
                      <Tag color={s === 'open' ? 'blue' : s === 'closed' ? 'green' : 'red'}>
                        {s === 'closed' ? 'Đã trả' : s === 'open' ? 'Đang mượn' : MOVEMENT_STATUS_LABELS[s] || s}
                      </Tag>
                    ),
                  },
                  {
                    title: 'Hạn trả',
                    dataIndex: 'expected_return_at',
                    width: 120,
                    render: (v) => (v ? dayjs(v).format('DD/MM/YY HH:mm') : '—'),
                  },
                ]
          }
        />
      </>
    ) : null}
  </Drawer>
)

export default SlipModal
