import { useMemo, useState } from 'react'
import { Button, Empty, Segmented, Space, Spin, Table, Tag, Tooltip, Typography } from 'antd'
import {
  ClockCircleOutlined,
  DownOutlined,
  ImportOutlined,
  RightOutlined,
  SwapOutlined,
  UserOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { useIsMobile } from '../../../../hooks/useIsMobile'
import { RowActions } from '../../../../components/ui'
import FilterBar from '../../../../components/filters/FilterBar'
import { ATTENTION_LABELS, DEST_OPTIONS, DEST_TYPE_LABELS } from '../constants'
import { DUE_SOON_DAYS, groupLoansByBorrower, isDueSoon, movementPlace } from '../utils/returnItems'

const { Text } = Typography

const fmt = (v, f = 'DD/MM/YYYY') => (v ? dayjs(v).format(f) : '—')

/** all | attention (quá hạn / việc xong / người giữ nghỉ) | overdue | due_soon */
export const LOAN_FILTERS = ['all', 'attention', 'overdue', 'due_soon']

const ATTENTION_TAG = { overdue: 'error', work_done: 'warning', holder_inactive: 'error' }

/** Đội của người mượn — cùng luật Lịch công tác (phòng ban «Đội ngoài»); phiếu không có người = Kỹ thuật. */
const TEAMS = [
  { value: 'tech', label: 'Kỹ thuật' },
  { value: 'external', label: 'Đội ngoài' },
]
const teamOf = (m) => (m.borrower_team === 'external' ? 'external' : 'tech')

/** Mở rộng / thu gọn mặc định của các nhóm người mượn — nhớ theo trình duyệt. */
const EXPAND_KEY = 'mo_loans_expand_all'
/** Lọc còn ít người (tìm / chọn Người giữ) thì tự mở rộng. */
const AUTO_OPEN_MAX = 2

const readExpandAll = () => {
  try {
    return localStorage.getItem(EXPAND_KEY) === '1'
  } catch {
    return false
  }
}

/** Tên vài thiết bị cho dòng tóm tắt khi nhóm đang thu gọn. */
const previewNames = (items, max = 4) => {
  const names = items.map((m) => m.asset_name).filter(Boolean)
  const head = names.slice(0, max).join(', ')
  return names.length > max ? `${head} … +${names.length - max}` : head
}

function DueText({ row }) {
  if (!row.expected_return_at) return <Text type="secondary">Chưa hẹn</Text>
  if (!row.is_overdue) {
    return isDueSoon(row) ? (
      <Text type="warning">{fmt(row.expected_return_at)} · sắp tới hạn</Text>
    ) : (
      <span>{fmt(row.expected_return_at)}</span>
    )
  }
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

function matches(m, search, dest, holder) {
  if (dest && m.destination_type !== dest) return false
  if (holder != null && String(m.borrower ?? 'none') !== String(holder)) return false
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
  const [holder, setHolder] = useState()
  const [selected, setSelected] = useState({})
  const [expandAll, setExpandAll] = useState(readExpandAll)
  // Nhóm người dùng tự bấm mở / gập: { key: true | false }, ghi đè mặc định.
  const [toggled, setToggled] = useState({})
  const [team, setTeam] = useState('tech')

  const counts = useMemo(() => {
    const now = new Date()
    return {
      overdue: loans.filter((m) => m.is_overdue).length,
      attention: loans.filter((m) => (m.attention || []).length).length,
      due_soon: loans.filter((m) => isDueSoon(m, now)).length,
    }
  }, [loans])
  const holderOptions = useMemo(() => {
    const map = new Map()
    loans.forEach((m) => {
      const key = String(m.borrower ?? 'none')
      const cur = map.get(key) || { value: key, name: m.borrower_name || '—', n: 0 }
      cur.n += 1
      map.set(key, cur)
    })
    return [...map.values()]
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
      .map((o) => ({ value: o.value, label: `${o.name} (${o.n})` }))
  }, [loans])
  const searchOptions = useMemo(
    () => [...new Set(loans.flatMap((m) => [m.borrower_name, m.asset_name, movementPlace(m)]).filter((v) => v && v !== '—'))],
    [loans],
  )
  const filtered = useMemo(() => {
    const now = new Date()
    return loans.filter((m) => {
      if (filterMode === 'overdue' && !m.is_overdue) return false
      if (filterMode === 'attention' && !(m.attention || []).length) return false
      if (filterMode === 'due_soon' && !isDueSoon(m, now)) return false
      return matches(m, search, dest, holder)
    })
  }, [loans, filterMode, search, dest, holder])
  // Số theo đội (theo bộ lọc đang đặt): người, thiết bị, thiết bị cần thu hồi.
  const teamStats = useMemo(() => {
    const out = {}
    TEAMS.forEach(({ value }) => {
      const rows = filtered.filter((m) => teamOf(m) === value)
      out[value] = {
        rows,
        people: new Set(rows.map((m) => String(m.borrower ?? 'none'))).size,
        flagged: rows.filter((m) => (m.attention || []).length).length,
      }
    })
    return out
  }, [filtered])
  // Đội đang chọn không còn dòng nào (vd. chọn Người giữ của đội kia) → hiện đội còn lại.
  const other = team === 'tech' ? 'external' : 'tech'
  const shownTeam = !teamStats[team].rows.length && teamStats[other].rows.length ? other : team
  const { flaggedGroups, otherGroups, rowCount } = useMemo(() => {
    const rows = teamStats[shownTeam].rows
    const groups = groupLoansByBorrower(rows)
    return {
      flaggedGroups: groups.filter((g) => g.flagged_count > 0),
      otherGroups: groups.filter((g) => !g.flagged_count),
      rowCount: rows.length,
    }
  }, [teamStats, shownTeam])
  const groups = [...flaggedGroups, ...otherGroups]

  const narrowed = Boolean(search || holder != null) && groups.length <= AUTO_OPEN_MAX
  const defaultOpen = expandAll || narrowed || groups.length === 1
  const isOpen = (group) => toggled[group.key] ?? defaultOpen
  const openCount = groups.filter(isOpen).length
  const toggleGroup = (group) => setToggled((prev) => ({ ...prev, [group.key]: !isOpen(group) }))
  const setAll = (open) => {
    setExpandAll(open)
    setToggled({})
    try {
      localStorage.setItem(EXPAND_KEY, open ? '1' : '0')
    } catch {
      /* localStorage không dùng được — chỉ giữ trong phiên */
    }
  }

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
    <FilterBar
      isMobile={isMobile}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: 'Người mượn / thiết bị / phiếu / nơi dùng',
        options: searchOptions,
      }}
      fields={[
        {
          key: 'state',
          label: 'Tình trạng',
          value: filterMode === 'all' ? null : filterMode,
          onChange: (v) => setFilterMode(v || 'all'),
          options: [
            { value: 'attention', label: `Cần thu hồi (${counts.attention})` },
            { value: 'overdue', label: `Quá hạn trả (${counts.overdue})` },
            { value: 'due_soon', label: `Sắp tới hạn ≤ ${DUE_SOON_DAYS} ngày (${counts.due_soon})` },
          ],
          width: 170,
        },
        { key: 'holder', label: 'Người giữ', value: holder, onChange: (v) => setHolder(v ?? undefined), options: holderOptions, width: 170 },
        { key: 'dest', label: 'Loại xuất', value: dest, onChange: (v) => setDest(v ?? undefined), options: DEST_OPTIONS, more: true },
      ]}
      onReset={() => {
        setSearch('')
        setDest(undefined)
        setHolder(undefined)
        setFilterMode('all')
      }}
      summary={loading ? '' : `${filtered.length} thiết bị · ${teamStats.tech.people + teamStats.external.people} người`}
    />
  )

  const renderGroup = (group) => {
    const picked = selected[group.key] || []
    const flagged = group.items.filter((m) => (m.attention || []).length).length
    const scope = picked.length ? `${picked.length} đã chọn` : 'tất cả'
    const open = isOpen(group)
    return (
      <section
        key={group.key}
        className={`materials-loan-group${flagged ? ' has-overdue' : ''}${open ? '' : ' is-collapsed'}`}
      >
        <header className="materials-loan-group-head">
          <div
            className="materials-loan-group-who is-toggle"
            role="button"
            tabIndex={0}
            aria-expanded={open}
            title={open ? 'Thu gọn' : 'Mở rộng'}
            onClick={() => toggleGroup(group)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                toggleGroup(group)
              }
            }}
          >
            {open ? <DownOutlined className="materials-loan-caret" /> : <RightOutlined className="materials-loan-caret" />}
            <UserOutlined />
            <Text strong>{group.borrower_name}</Text>
            <Tag>{group.items.length} thiết bị</Tag>
            {group.overdue_count > 0 && <Tag color="error">{group.overdue_count} quá hạn</Tag>}
            {flagged > group.overdue_count && <Tag color="warning">{flagged - group.overdue_count} cần thu hồi</Tag>}
            {group.due_soon_count > 0 && <Tag color="orange">{group.due_soon_count} sắp tới hạn</Tag>}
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
        {!open ? (
          <button type="button" className="materials-loan-preview" onClick={() => toggleGroup(group)}>
            {previewNames(group.items)}
          </button>
        ) : isMobile ? (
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
}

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
    due_soon: `Không có thiết bị tới hạn trả trong ${DUE_SOON_DAYS} ngày tới`,
  }[filterMode]

  const teamSwitch = (
    <Segmented
      className="materials-loan-teams"
      value={shownTeam}
      onChange={setTeam}
      options={TEAMS.map(({ value, label }) => {
        const st = teamStats[value]
        return {
          value,
          label: (
            <span>
              {label} · {st.people} người
              {st.flagged > 0 && <span className="materials-loan-team-flag"> · {st.flagged} cần thu hồi</span>}
            </span>
          ),
        }
      })}
    />
  )

  return (
    <>
      {filterBar}
      <div className="materials-loan-bar">
        {teamSwitch}
        {groups.length > 1 && (
          <div className="materials-loan-expand">
            <Text type="secondary">
              {rowCount} thiết bị · đang mở {openCount}/{groups.length} người
            </Text>
            <Button size="small" type="link" disabled={openCount === groups.length} onClick={() => setAll(true)}>
              Mở rộng tất cả
            </Button>
            <Button size="small" type="link" disabled={openCount === 0} onClick={() => setAll(false)}>
              Thu gọn tất cả
            </Button>
          </div>
        )}
      </div>
      {groups.length === 0 ? (
        <Empty className="materials-m-empty" description={emptyText} />
      ) : (
        <div className="materials-loan-groups">
          {flaggedGroups.length > 0 && (
            <div className="materials-loan-section is-danger">
              Cần thu hồi · {flaggedGroups.length} người
              <span>quá hạn, việc đã xong hoặc người giữ đã nghỉ</span>
            </div>
          )}
          {flaggedGroups.map(renderGroup)}
          {otherGroups.length > 0 && (
            <div className="materials-loan-section">
              Đang giữ · {otherGroups.length} người
              <span>chưa tới hạn trả</span>
            </div>
          )}
          {otherGroups.map(renderGroup)}
        </div>
      )}
    </>
  )
}

export default LoansTab
