import { useMemo, useState } from 'react'
import { Button, Empty, Input, Segmented, Select, Space, Spin, Table, Tag, Tooltip, Typography } from 'antd'
import { ClockCircleOutlined, ImportOutlined, SwapOutlined, UserOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useIsMobile } from '../../../../hooks/useIsMobile'
import { RowActions } from '../../../../components/ui'
import { ATTENTION_LABELS, DEST_OPTIONS, DEST_TYPE_LABELS } from '../constants'
import { groupLoansByBorrower, movementPlace } from '../utils/returnItems'

const { Text } = Typography

const fmt = (v, f = 'DD/MM/YYYY') => (v ? dayjs(v).format(f) : '—')

/** all | attention (quá hạn / việc xong / người giữ nghỉ) | overdue */
export const LOAN_FILTERS = ['all', 'attention', 'overdue']

const ATTENTION_TAG = { overdue: 'error', work_done: 'warning', holder_inactive: 'error' }

function DueText({ row }) {
  if (!row.expected_return_at) return <Text type="secondary">Chưa hẹn</Text>
  if (!row.is_overdue) return <span>{fmt(row.expected_return_at)}</span>
  const days = Math.max(1, dayjs().diff(dayjs(row.expected_return_at), 'day'))
  return (
    <Text type="danger" strong>
      {fmt(row.expected_return_at)} · trễ {days} ngày
    </Text>
  )
}

/** Nơi ghi trên phiếu (chính) + gợi ý nơi người giữ đang làm hôm nay theo lịch, khi khác. */
function PlaceCell({ row }) {
  return (
    <div className="materials-place-cell">
      <span title={movementPlace(row)}>
        <Text type="secondary">{DEST_TYPE_LABELS[row.destination_type] || ''} · </Text>
        {movementPlace(row)}
        {row.location_locked ? (
          <Tag color="gold" style={{ marginInlineStart: 6 }}>
            Cố định
          </Tag>
        ) : null}
      </span>
      {row.schedule_hint && (
        <Tooltip title="Lịch phân công hôm nay của người giữ khác nơi ghi trên phiếu. Bấm Chuyển nếu thiết bị đã theo người sang đó.">
          <Text type="warning" style={{ fontSize: 12 }}>
            Theo lịch hôm nay: {row.schedule_hint}
          </Text>
        </Tooltip>
      )}
    </div>
  )
}

const AttentionTags = ({ row }) =>
  (row.attention || [])
    .filter((c) => c !== 'overdue')
    .map((c) => (
      <Tag key={c} color={ATTENTION_TAG[c]} style={{ marginInlineEnd: 4 }}>
        {ATTENTION_LABELS[c]}
      </Tag>
    ))

function matches(m, search, dest) {
  if (dest && m.destination_type !== dest) return false
  if (!search) return true
  const hay = [m.asset_code, m.asset_name, m.borrower_name, m.slip_code, movementPlace(m), m.schedule_hint]
    .join(' ')
    .toLowerCase()
  return hay.includes(search.toLowerCase())
}

/**
 * Tab "Đang mượn": thiết bị đang ở ngoài, gom theo người mượn — ai giữ gì, ở đâu, khi nào phải trả.
 * "Cần chú ý" = quá hạn, việc trên phiếu đã xong mà chưa trả, người giữ đã nghỉ / ngừng.
 */
const LoansTab = ({
  loans,
  loading,
  canEdit,
  filterMode,
  setFilterMode,
  onCheckin,
  onExtend,
  onTransfer,
  onOpenSlip,
}) => {
  const isMobile = useIsMobile()
  const [search, setSearch] = useState('')
  const [dest, setDest] = useState()
  const [selected, setSelected] = useState({})

  const counts = useMemo(
    () => ({
      overdue: loans.filter((m) => m.is_overdue).length,
      attention: loans.filter((m) => (m.attention || []).length).length,
    }),
    [loans],
  )
  const groups = useMemo(() => {
    const rows = loans.filter((m) => {
      if (filterMode === 'overdue' && !m.is_overdue) return false
      if (filterMode === 'attention' && !(m.attention || []).length) return false
      return matches(m, search, dest)
    })
    return groupLoansByBorrower(rows)
  }, [loans, filterMode, search, dest])

  const pickedOf = (group) => {
    const picked = selected[group.key] || []
    return picked.length ? group.items.filter((m) => picked.includes(m.id)) : group.items
  }
  const runGroup = (group, fn) => {
    fn(pickedOf(group))
    setSelected((prev) => ({ ...prev, [group.key]: [] }))
  }

  const rowActions = (r) => [
    { key: 'return', label: 'Nhận trả', icon: <ImportOutlined />, tone: 'success', onClick: () => onCheckin([r]) },
    { key: 'extend', label: 'Gia hạn', icon: <ClockCircleOutlined />, onClick: () => onExtend([r]) },
    { key: 'transfer', label: 'Chuyển người / nơi dùng', icon: <SwapOutlined />, onClick: () => onTransfer(r) },
  ]

  const columns = [
    {
      title: 'Thiết bị',
      key: 'asset',
      render: (_, r) => (
        <div>
          <Space size={6} wrap={false}>
            <span className="materials-asset-name">{r.asset_name}</span>
            {r.asset_code && <span className="materials-asset-code">{r.asset_code}</span>}
          </Space>
          <div>
            <AttentionTags row={r} />
          </div>
        </div>
      ),
    },
    { title: 'Nơi dùng (theo phiếu)', key: 'place', render: (_, r) => <PlaceCell row={r} /> },
    {
      title: 'Phiếu',
      dataIndex: 'slip_code',
      width: 120,
      render: (v, r) => (
        <Button
          type="link"
          size="small"
          className="materials-slip-link"
          style={{ padding: 0 }}
          onClick={() => onOpenSlip(v || r.code, 'borrow')}
        >
          {v || r.code}
        </Button>
      ),
    },
    { title: 'Ngày mượn', dataIndex: 'checkout_at', width: 100, render: (v) => fmt(v) },
    { title: 'Hạn trả', key: 'due', width: 160, render: (_, r) => <DueText row={r} /> },
    ...(canEdit
      ? [{ title: '', key: 'actions', width: 104, render: (_, r) => <RowActions actions={rowActions(r)} /> }]
      : []),
  ]

  const filterBar = (
    <div className={`materials-toolbar${isMobile ? ' materials-toolbar--mobile' : ''}`}>
      <Input.Search
        allowClear
        placeholder="Người mượn / thiết bị / phiếu / nơi dùng"
        style={isMobile ? undefined : { width: 300 }}
        className={isMobile ? 'materials-m-search' : undefined}
        onSearch={setSearch}
        onChange={(e) => !e.target.value && setSearch('')}
      />
      <Segmented
        value={filterMode}
        onChange={setFilterMode}
        options={[
          { value: 'all', label: `Tất cả (${loans.length})` },
          { value: 'attention', label: `Cần chú ý (${counts.attention})` },
          { value: 'overdue', label: `Quá hạn (${counts.overdue})` },
        ]}
      />
      {!isMobile && (
        <Select allowClear placeholder="Loại xuất" style={{ width: 170 }} value={dest} onChange={setDest} options={DEST_OPTIONS} />
      )}
    </div>
  )

  if (loading && !loans.length) {
    return (
      <>
        {filterBar}
        <div className="materials-m-loading">
          <Spin />
        </div>
      </>
    )
  }

  const emptyText = {
    all: 'Không có thiết bị nào đang cho mượn',
    attention: 'Không có thiết bị nào cần chú ý',
    overdue: 'Không có thiết bị quá hạn',
  }[filterMode]

  return (
    <>
      {filterBar}
      {groups.length === 0 ? (
        <Empty className="materials-m-empty" description={emptyText} />
      ) : (
        <div className="materials-loan-groups">
          {groups.map((group) => {
            const picked = selected[group.key] || []
            const flagged = group.items.filter((m) => (m.attention || []).length).length
            const scope = picked.length ? `${picked.length} đã chọn` : 'tất cả'
            return (
              <section key={group.key} className={`materials-loan-group${flagged ? ' has-overdue' : ''}`}>
                <header className="materials-loan-group-head">
                  <div className="materials-loan-group-who">
                    <UserOutlined />
                    <Text strong>{group.borrower_name}</Text>
                    <Tag>{group.items.length} thiết bị</Tag>
                    {group.overdue_count > 0 && <Tag color="error">{group.overdue_count} quá hạn</Tag>}
                    {flagged > group.overdue_count && <Tag color="warning">{flagged - group.overdue_count} cần thu hồi</Tag>}
                    {group.next_due && !group.overdue_count && (
                      <Text type="secondary">Hạn gần nhất {fmt(group.next_due)}</Text>
                    )}
                  </div>
                  {canEdit && (
                    <Space size={6} wrap>
                      <Button size="small" icon={<ClockCircleOutlined />} onClick={() => runGroup(group, onExtend)}>
                        Gia hạn {scope}
                      </Button>
                      <Button size="small" type="primary" ghost icon={<ImportOutlined />} onClick={() => runGroup(group, onCheckin)}>
                        Nhận trả {scope}
                      </Button>
                    </Space>
                  )}
                </header>
                {isMobile ? (
                  <div className="materials-loan-items">
                    {group.items.map((r) => (
                      <div key={r.id} className={`materials-loan-item${(r.attention || []).length ? ' is-overdue' : ''}`}>
                        <div className="materials-loan-item-body">
                          <div>
                            <span className="materials-asset-name">{r.asset_name}</span>{' '}
                            {r.asset_code && <span className="materials-asset-code">{r.asset_code}</span>}
                          </div>
                          <PlaceCell row={r} />
                          <div style={{ fontSize: 12 }}>
                            Hạn trả: <DueText row={r} />
                          </div>
                          <div>
                            <AttentionTags row={r} />
                          </div>
                        </div>
                        {canEdit && <RowActions max={1} actions={rowActions(r)} />}
                      </div>
                    ))}
                  </div>
                ) : (
                  <Table
                    className="materials-table"
                    rowKey="id"
                    size="small"
                    pagination={false}
                    columns={columns}
                    dataSource={group.items}
                    rowClassName={(r) => ((r.attention || []).length ? 'materials-row-overdue' : '')}
                    rowSelection={
                      canEdit && group.items.length > 1
                        ? {
                            selectedRowKeys: picked,
                            onChange: (keys) => setSelected((prev) => ({ ...prev, [group.key]: keys })),
                          }
                        : undefined
                    }
                  />
                )}
              </section>
            )
          })}
        </div>
      )}
    </>
  )
}

export default LoansTab
