import { Badge, Button, Popconfirm, Space, Table, Tag, Typography, message } from 'antd'
import { DeleteOutlined, PrinterOutlined, WarningOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import {
  CONDITION_LABELS,
  DEST_TYPE_COLORS,
  DEST_TYPE_LABELS,
  MOVEMENT_STATUS_LABELS,
} from '../constants'

const { Text } = Typography

export const overdueColumns = [
  {
    title: 'Phiếu',
    dataIndex: 'code',
    width: 120,
    render: (v) => <span className="materials-slip-link">{v || '—'}</span>,
  },
  {
    title: 'Vật tư',
    key: 'a',
    render: (_, r) => (
      <Space direction="vertical" size={0}>
        <span className="materials-asset-name">{r.asset_name}</span>
        <span className="materials-asset-code">{r.asset_code}</span>
      </Space>
    ),
  },
  {
    title: 'Người mượn',
    dataIndex: 'borrower_name',
    render: (v) => <Text strong>{v || '—'}</Text>,
  },
  {
    title: 'Hạn trả',
    dataIndex: 'expected_return_at',
    render: (v) => (
      <Text type="danger" strong>
        {v ? dayjs(v).format('DD/MM/YYYY HH:mm') : '—'}
      </Text>
    ),
  },
  {
    title: 'Cảnh báo',
    key: 'badge',
    width: 110,
    render: () => <Tag color="error" icon={<WarningOutlined />}>Quá hạn</Tag>,
  },
]

/** Cột gọn cho modal lịch sử 1 thiết bị — tránh cuộn ngang */
export const assetHistoryColumns = [
  {
    title: 'Phiếu',
    key: 'display_slip',
    width: '18%',
    ellipsis: true,
    render: (_, r) => {
      if (r.status === 'closed' && r.return_slip_code) {
        return (
          <div>
            <div>{r.return_slip_code}</div>
            <Text type="secondary" style={{ fontSize: 11 }}>
              Mượn: {r.slip_code || r.code || '—'}
            </Text>
          </div>
        )
      }
      return r.slip_code || r.code || '—'
    },
  },
  {
    title: 'Loại xuất',
    dataIndex: 'destination_type',
    width: '12%',
    ellipsis: true,
    render: (v, r) => (
      <Space size={4} wrap>
        <span>{DEST_TYPE_LABELS[v] || v || '—'}</span>
        {r.location_locked ? <Tag color="gold">Cố định</Tag> : null}
      </Space>
    ),
  },
  {
    title: 'Người mượn',
    dataIndex: 'borrower_name',
    width: '16%',
    ellipsis: true,
    render: (v) => v || '—',
  },
  {
    title: 'Nơi / Dự án',
    key: 'place',
    width: '22%',
    ellipsis: true,
    render: (_, r) => r.building_name || r.project_name || r.purpose_label || '—',
  },
  {
    title: 'Mượn',
    dataIndex: 'checkout_at',
    width: '14%',
    render: (v) => (v ? dayjs(v).format('DD/MM/YY HH:mm') : '—'),
  },
  {
    title: 'Trả / Hạn',
    key: 'ret',
    width: '14%',
    render: (_, r) =>
      r.actual_return_at
        ? dayjs(r.actual_return_at).format('DD/MM/YY HH:mm')
        : r.expected_return_at
          ? `Hạn ${dayjs(r.expected_return_at).format('DD/MM/YY')}`
          : '—',
  },
  {
    title: 'TT',
    dataIndex: 'status',
    width: '10%',
    render: (s, r) => (
      <Space size={4} wrap>
        <Tag color={s === 'open' ? 'blue' : s === 'closed' ? 'green' : 'red'} style={{ marginInlineEnd: 0 }}>
          {MOVEMENT_STATUS_LABELS[s] || s}
        </Tag>
        {r.is_overdue && <Badge status="error" />}
      </Space>
    ),
  },
]

/** Cột task phiếu Xuất / Trả — nhóm theo số phiếu */
export function buildHistoryTaskColumns({
  canDelete,
  onOpenSlip,
  onDeleteTask,
  hideTypeColumn = false,
}) {
  const cols = [
    {
      title: 'Loại',
      dataIndex: 'task_type',
      width: 88,
      render: (t) =>
        t === 'return' ? (
          <Tag color="green">Trả</Tag>
        ) : (
          <Tag color="blue">Xuất</Tag>
        ),
    },
    {
      title: 'Số phiếu',
      dataIndex: 'slip_code',
      width: 130,
      render: (v, r) => (
        <Space direction="vertical" size={0}>
          <span
            className={
              r.task_type === 'return'
                ? 'materials-slip-link materials-slip-link--return'
                : 'materials-slip-link materials-slip-link--borrow'
            }
          >
            {v}
          </span>
          {r.task_type === 'return' && r.borrow_slip_code ? (
            <Text type="secondary" style={{ fontSize: 11 }}>
              Mượn: {r.borrow_slip_code}
            </Text>
          ) : null}
        </Space>
      ),
    },
    {
      title: 'Công trình / Nơi',
      dataIndex: 'place',
      width: 160,
      ellipsis: true,
      render: (v, r) => (
        <span className="materials-loc-one-line" title={v || ''}>
          <span className="materials-loc-main">{v || '—'}</span>
          {r.location_locked ? (
            <Tag color="gold" style={{ marginInlineStart: 6 }}>
              Cố định
            </Tag>
          ) : null}
        </span>
      ),
    },
    {
      title: 'Loại xuất',
      dataIndex: 'destination_type',
      width: 100,
      render: (v) => (
        <Tag color={DEST_TYPE_COLORS[v] || 'default'}>
          {DEST_TYPE_LABELS[v] || v || '—'}
        </Tag>
      ),
    },
    {
      title: 'Người mượn',
      dataIndex: 'borrower_name',
      width: 180,
      ellipsis: true,
      render: (v) => (
        <Text strong ellipsis className="materials-loc-one-line">
          {v || '—'}
        </Text>
      ),
    },
    {
      title: 'Ngày',
      dataIndex: 'date',
      width: 150,
      render: (v) => (
        <Text type="secondary" className="materials-loc-one-line">
          {v ? dayjs(v).format('DD/MM/YY HH:mm') : '—'}
        </Text>
      ),
    },
    {
      title: 'Số TB',
      key: 'counts',
      width: 100,
      render: (_, r) => (
        <Space direction="vertical" size={0}>
          <Text strong>{r.item_count} TB</Text>
          {r.task_type === 'borrow' && r.closed_count > 0 ? (
            <Text type="secondary" style={{ fontSize: 11 }}>
              Đã trả {r.closed_count}/{r.item_count}
            </Text>
          ) : null}
        </Space>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status_label',
      width: 150,
      render: (label, r) => (
        <Space size={4}>
          <Tag
            color={
              r.task_status === 'open'
                ? 'blue'
                : r.task_status === 'partial'
                  ? 'orange'
                  : 'green'
            }
          >
            {label}
          </Tag>
          {r.has_overdue && <Badge status="error" />}
        </Space>
      ),
    },
    {
      title: '',
      key: 'actions',
      width: 100,
      fixed: 'right',
      render: (_, r) => {
        const isReturn = r.task_type === 'return'
        const confirmTitle = isReturn
          ? `Xóa phiếu trả ${r.slip_code}? ${r.item_count} thiết bị sẽ mở lại trạng thái đang mượn.`
          : r.task_status === 'partial'
            ? `Phiếu ${r.slip_code} còn thiết bị đã trả — không thể xóa task xuất.`
            : `Xóa phiếu mượn ${r.slip_code}? ${r.item_count} thiết bị sẽ về kho.`
        const partialBlocked = !isReturn && r.task_status === 'partial'
        return (
          <Space size={4}>
            <Button
              size="small"
              type="text"
              title={isReturn ? 'Xuất phiếu trả' : 'Xuất phiếu mượn'}
              icon={
                <PrinterOutlined
                  style={{ color: isReturn ? '#389e0d' : '#1677ff', fontSize: 16 }}
                />
              }
              onClick={() => onOpenSlip(r.slip_code, isReturn ? 'return' : 'borrow')}
            />
            {canDelete && (
              <Popconfirm
                title={confirmTitle}
                okText="Xóa"
                cancelText="Hủy"
                okButtonProps={{ danger: true, disabled: partialBlocked }}
                onConfirm={() => {
                  if (partialBlocked) {
                    message.warning('Không thể xóa phiếu mượn khi còn thiết bị đã trả')
                    return
                  }
                  return onDeleteTask(r)
                }}
              >
                <Button
                  size="small"
                  type="text"
                  danger
                  title="Xóa task"
                  icon={<DeleteOutlined />}
                  disabled={partialBlocked}
                />
              </Popconfirm>
            )}
          </Space>
        )
      },
    },
  ]
  return hideTypeColumn ? cols.filter((c) => c.dataIndex !== 'task_type') : cols
}

/** Bảng con thiết bị bên trong 1 task (expandedRowRender) */
export function renderTaskEquipment(task, { canEdit, onOpenCheckin } = {}) {
  const isReturn = task.task_type === 'return'
  const cols = isReturn
    ? [
        { title: 'STT', width: 50, render: (_, __, i) => i + 1 },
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
          width: 130,
          render: (v) => (v ? dayjs(v).format('DD/MM/YY HH:mm') : '—'),
        },
      ]
    : [
        { title: 'STT', width: 50, render: (_, __, i) => i + 1 },
        { title: 'Mã TB', dataIndex: 'asset_code', width: 110 },
        { title: 'Tên thiết bị', dataIndex: 'asset_name' },
        {
          title: 'Loại VT',
          dataIndex: 'category_name',
          width: 110,
          render: (v) => v || '—',
        },
        {
          title: 'Ngày mượn',
          dataIndex: 'checkout_at',
          width: 130,
          render: (v) => (v ? dayjs(v).format('DD/MM/YY HH:mm') : '—'),
        },
        {
          title: 'Hạn / Trả',
          key: 'ret',
          width: 130,
          render: (_, r) =>
            r.actual_return_at
              ? `Trả ${dayjs(r.actual_return_at).format('DD/MM/YY')}`
              : r.expected_return_at
                ? `Hạn ${dayjs(r.expected_return_at).format('DD/MM/YY')}`
                : '—',
        },
        {
          title: 'TT',
          dataIndex: 'status',
          width: 140,
          render: (s, r) => (
            <Space size={6} wrap={false}>
              <Tag
                color={s === 'open' ? 'blue' : s === 'closed' ? 'green' : 'red'}
                style={{ marginInlineEnd: 0 }}
              >
                {s === 'closed' ? 'Đã trả' : s === 'open' ? 'Đang mượn' : MOVEMENT_STATUS_LABELS[s] || s}
              </Tag>
              {canEdit && s === 'open' && onOpenCheckin && (
                <Button type="link" size="small" style={{ padding: 0, height: 'auto' }} onClick={() => onOpenCheckin(r)}>
                  Trả
                </Button>
              )}
            </Space>
          ),
        },
      ]
  return (
    <Table
      className="materials-table"
      rowKey="id"
      size="small"
      pagination={false}
      columns={cols}
      dataSource={task.items || []}
      locale={{ emptyText: 'Không có thiết bị' }}
    />
  )
}
