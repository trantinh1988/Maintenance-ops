import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Button, Dropdown, Empty, List, Modal, Popover, Select, Space, Table, Tooltip, message } from 'antd'
import {
  DeleteOutlined, EditOutlined, EllipsisOutlined, EyeOutlined, FileExcelOutlined, LinkOutlined, MergeCellsOutlined, PhoneOutlined, PlusOutlined, TagsOutlined,
  UploadOutlined,
} from '@ant-design/icons'
import FilterBar from '../../components/filters/FilterBar'
import { BulkBar, ExportMenu, PageToolbar, ReloadButton, RowActions, StatCards } from '../../components/ui'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useModulePermission } from '../../hooks/useModulePermission'
import { getApiErrorMessage } from '../../utils/api'
import { exportStyledListExcel } from '../../utils/listReportKit'
import { customerApi } from './customerApi'
import {
  ATTENTION, EXPORT_COLUMNS, KIND_OPTIONS, NO_GROUP, STATUS_OPTIONS, STAT_KINDS,
  cardCounts, contactPhone, exportRow, filterCustomers, groupOptions, jobCount, primaryContact,
} from './customerModel'
import LinkRecordsDrawer from './components/LinkRecordsDrawer'
import { forgetCustomerOptions } from '../../components/customers/customerOptions'
import CustomerFormDrawer from './components/CustomerFormDrawer'
import GroupTag from './components/GroupTag'
import GroupsModal from './components/GroupsModal'
import ImportCustomersModal from './components/ImportCustomersModal'
import MergeModal from './components/MergeModal'
import './customers.css'

const EMPTY_FILTERS = { search: '', group: null, kind: null, status: null, attention: null }

/**
 * Khách hàng (GĐ1) — Nhóm → Khách hàng → Công trình. Nạp cả danh sách rồi lọc ở trình duyệt.
 * Deep link: ?id=<id> mở khách hàng, ?create=1 mở form thêm.
 */
export default function CustomersPage() {
  const isMobile = useIsMobile()
  const navigate = useNavigate()
  const { canCreate, canEdit, canDelete } = useModulePermission('customers')
  const [searchParams, setSearchParams] = useSearchParams()
  const [list, setList] = useState([])
  const [groups, setGroups] = useState([])
  const [loading, setLoading] = useState(true)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [selected, setSelected] = useState([])
  const [drawer, setDrawer] = useState({ open: false, customer: null })
  const [groupsOpen, setGroupsOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [linksOpen, setLinksOpen] = useState(false)
  const [mergeList, setMergeList] = useState(null)
  const [bulkGroup, setBulkGroup] = useState(undefined)
  const [exporting, setExporting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [rows, gs] = await Promise.all([customerApi.list(), customerApi.groups()])
      setList(rows)
      setGroups(gs)
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không tải được danh sách khách hàng'))
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => { load() }, [load])

  const reloadGroups = useCallback(async () => {
    try {
      setGroups(await customerApi.groups())
      setList(await customerApi.list())
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không tải được nhóm'))
    }
  }, [])

  // Deep link ?create=1 / ?id=
  useEffect(() => {
    if (searchParams.get('create') === '1' && canCreate) {
      setDrawer({ open: true, customer: null })
    }
    const id = Number(searchParams.get('id'))
    if (id && !loading) {
      const found = list.find((c) => c.id === id)
      if (found) setDrawer({ open: true, customer: found })
    }
  }, [searchParams, list, loading, canCreate])

  const closeDrawer = () => {
    setDrawer({ open: false, customer: null })
    if (searchParams.get('create') || searchParams.get('id')) {
      const next = new URLSearchParams(searchParams)
      next.delete('create')
      next.delete('id')
      setSearchParams(next, { replace: true })
    }
  }

  const onSaved = (saved, { keepOpen }) => {
    forgetCustomerOptions() // ô «Khách hàng» ở các form khác tải lại danh sách
    setList((prev) => {
      const rest = prev.filter((c) => c.id !== saved.id)
      return [...rest, saved].sort((a, b) => a.name.localeCompare(b.name, 'vi'))
    })
    if (!keepOpen) closeDrawer()
    customerApi.groups().then(setGroups).catch(() => {})
  }

  const filtered = useMemo(() => filterCustomers(list, filters), [list, filters])
  const counts = useMemo(() => cardCounts(list), [list])
  const setFilter = (key, value) => setFilters((prev) => ({ ...prev, [key]: value ?? null }))

  const remove = async (ids) => {
    try {
      for (const id of ids) await customerApi.remove(id)
      message.success(ids.length > 1 ? `Đã xóa ${ids.length} khách hàng` : 'Đã xóa khách hàng')
      setList((prev) => prev.filter((c) => !ids.includes(c.id)))
      setSelected((prev) => prev.filter((id) => !ids.includes(id)))
      customerApi.groups().then(setGroups).catch(() => {})
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa xóa được'))
      load()
    }
  }

  const applyBulkGroup = async () => {
    try {
      const group = bulkGroup === NO_GROUP ? null : bulkGroup
      const res = await customerApi.bulkGroup(selected, group)
      message.success(`Đã đổi nhóm ${res.updated} khách hàng`)
      setBulkGroup(undefined)
      setSelected([])
      reloadGroups()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa đổi được nhóm'))
    }
  }

  const exportExcel = async () => {
    setExporting(true)
    try {
      const res = await exportStyledListExcel({
        title: 'DANH SÁCH KHÁCH HÀNG',
        filenamePrefix: 'Khach_hang',
        metaItems: [{ label: 'Số khách hàng', value: filtered.length }],
        columns: EXPORT_COLUMNS,
        rows: filtered.map(exportRow),
        boldKeys: ['name'],
      })
      if (!res.ok) message.info('Không có dòng nào để xuất')
    } catch (err) {
      message.error(err?.message || 'Không xuất được Excel')
    } finally {
      setExporting(false)
    }
  }

  const statItems = [
    { key: 'all', label: 'Khách hàng', value: counts.total, tone: 'info', hint: `${counts.company} doanh nghiệp · ${counts.person} cá nhân` },
    ...Object.entries(ATTENTION).map(([key, a]) => ({
      key, label: a.label, value: counts[key], tone: counts[key] ? 'warning' : 'neutral',
    })),
    { key: 'inactive', label: 'Ngừng hợp tác', value: counts.inactive, tone: 'neutral' },
  ]
  const activeCard = filters.attention || (filters.status === 'inactive' ? 'inactive' : null)
  const onCard = (key) => {
    if (key === 'all') return setFilters(EMPTY_FILTERS)
    if (key === 'inactive') return setFilter('status', filters.status === 'inactive' ? null : 'inactive')
    return setFilter('attention', filters.attention === key ? null : key)
  }

  const groupOpts = useMemo(() => groupOptions(groups, list), [groups, list])
  const openCustomer = (c) => setDrawer({ open: true, customer: c })

  const rowActions = (c) => [
    { key: 'view', label: 'Xem chi tiết', icon: <EyeOutlined />, onClick: () => navigate(`/customers/${c.id}`) },
    canEdit && { key: 'edit', label: 'Sửa', icon: <EditOutlined />, onClick: () => openCustomer(c) },
    canDelete && {
      key: 'delete', label: 'Xóa', icon: <DeleteOutlined />, danger: true,
      confirm: `Xóa ${c.code} · ${c.name}?`, onClick: () => remove([c.id]),
    },
  ].filter(Boolean)

  const columns = [
    { title: 'Mã', dataIndex: 'code', width: 96, fixed: 'left', sorter: (a, b) => a.code.localeCompare(b.code) },
    {
      title: 'Khách hàng', key: 'name', sorter: (a, b) => a.name.localeCompare(b.name, 'vi'), defaultSortOrder: 'ascend',
      render: (_, c) => (
        <div>
          <span className="cus-name">{c.name}</span>
          {c.status === 'inactive' && <span className="cus-sub"> · Ngừng hợp tác</span>}
          {c.aliases?.length ? (
            <Tooltip title={<div>{c.aliases.map((a) => <div key={a}>{a}</div>)}</div>}>
              <div className="cus-sub">Tên khác: {c.aliases.slice(0, 2).join(' · ')}{c.aliases.length > 2 ? ` +${c.aliases.length - 2}` : ''}</div>
            </Tooltip>
          ) : null}
        </div>
      ),
    },
    {
      title: 'Nhóm', key: 'group', width: 210,
      sorter: (a, b) => String(a.group_name || 'zz').localeCompare(String(b.group_name || 'zz'), 'vi'),
      render: (_, c) => <GroupTag name={c.group_name} color={c.group_color} />,
    },
    {
      title: 'Liên hệ', key: 'contact', width: 220,
      render: (_, c) => {
        const p = primaryContact(c)
        const phone = contactPhone(c)
        if (!p && !phone) return <span className="cus-sub">—</span>
        return (
          <div>
            {p ? <div>{p.name}{p.position ? <span className="cus-sub"> · {p.position}</span> : null}</div> : null}
            {phone ? <a href={`tel:${phone}`} onClick={(e) => e.stopPropagation()} className="cus-sub">{phone}</a> : null}
            {c.contacts?.length > 1 ? <span className="cus-sub"> · +{c.contacts.length - 1} người</span> : null}
          </div>
        )
      },
    },
    {
      title: 'Công trình · việc', key: 'stats', width: 150,
      sorter: (a, b) => jobCount(a.stats) - jobCount(b.stats),
      render: (_, c) => {
        const s = c.stats || {}
        const jobs = jobCount(s)
        if (!s.building && !jobs) return <span className="cus-sub">—</span>
        return (
          <Tooltip title={STAT_KINDS.filter((k) => s[k.key]).map((k) => <div key={k.key}>{k.label}: {s[k.key]}</div>)}>
            <span>
              {s.building ? <span>{s.building} công trình</span> : null}
              {jobs ? <div className="cus-sub">{jobs} việc</div> : null}
            </span>
          </Tooltip>
        )
      },
    },
    { title: 'Địa chỉ', dataIndex: 'address', ellipsis: true, render: (v) => v || <span className="cus-sub">—</span> },
    { title: '', key: 'act', width: 112, fixed: 'right', render: (_, c) => <RowActions actions={rowActions(c)} /> },
  ]

  const selectedRows = list.filter((c) => selected.includes(c.id))

  return (
    <div className="cus-page">
      <StatCards items={statItems} activeKey={activeCard} onItemClick={onCard} loading={loading} />

      {isMobile ? (
        // Điện thoại: một hàng — nút chính, Làm mới, «Khác» gom thao tác phụ
        <PageToolbar
          left={
            <Space>
              {canCreate && (
                <Button type="primary" icon={<PlusOutlined />} onClick={() => setDrawer({ open: true, customer: null })}>Thêm khách hàng</Button>
              )}
              <ReloadButton onClick={load} loading={loading} />
              <Dropdown
                trigger={['click']}
                menu={{
                  items: [
                    { key: 'links', icon: <LinkOutlined />, label: 'Gắn phiếu cũ', onClick: () => setLinksOpen(true) },
                    { key: 'groups', icon: <TagsOutlined />, label: 'Nhóm khách hàng', onClick: () => setGroupsOpen(true) },
                    canCreate && { key: 'import', icon: <UploadOutlined />, label: 'Nhập Excel', onClick: () => setImportOpen(true) },
                    { key: 'export', icon: <FileExcelOutlined />, label: 'Xuất Excel', disabled: exporting, onClick: exportExcel },
                  ].filter(Boolean),
                }}
              >
                <Button icon={<EllipsisOutlined />}>Khác</Button>
              </Dropdown>
            </Space>
          }
        />
      ) : (
      <PageToolbar
        left={canCreate ? (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setDrawer({ open: true, customer: null })}>Thêm khách hàng</Button>
        ) : null}
        right={
          <Space wrap>
            <Button icon={<LinkOutlined />} onClick={() => setLinksOpen(true)}>Gắn phiếu cũ</Button>
            <Button icon={<TagsOutlined />} onClick={() => setGroupsOpen(true)}>Nhóm khách hàng</Button>
            {canCreate && <Button icon={<UploadOutlined />} onClick={() => setImportOpen(true)}>Nhập Excel</Button>}
            <ReloadButton onClick={load} loading={loading} />
            <ExportMenu loading={exporting} items={[{ key: 'excel', label: 'Xuất Excel', onClick: exportExcel }]} />
          </Space>
        }
      />
      )}

      <FilterBar
        isMobile={isMobile}
        search={{
          value: filters.search,
          options: [],
          placeholder: 'Mã, tên, SĐT, người liên hệ, địa chỉ',
          onChange: (v) => setFilter('search', v || ''),
        }}
        fields={[
          { key: 'group', label: 'Nhóm', width: 200, value: filters.group, options: groupOpts, onChange: (v) => setFilter('group', v) },
          { key: 'kind', label: 'Loại', width: 150, value: filters.kind, options: KIND_OPTIONS, onChange: (v) => setFilter('kind', v) },
          { key: 'status', label: 'Trạng thái', width: 150, value: filters.status, options: STATUS_OPTIONS, onChange: (v) => setFilter('status', v), more: true },
        ]}
        tags={[filters.attention ? { key: 'attention', label: ATTENTION[filters.attention].label, onClear: () => setFilter('attention', null) } : null]}
        onReset={() => setFilters(EMPTY_FILTERS)}
        summary={`${filtered.length} khách hàng`}
      />

      {canEdit && (
        <BulkBar count={selected.length} onClear={() => setSelected([])}>
          <Popover
            trigger="click"
            content={(
              <Space>
                <Select style={{ width: 240 }} placeholder="Chọn nhóm" value={bulkGroup} onChange={setBulkGroup}
                  showSearch optionFilterProp="label"
                  options={[...groups.map((g) => ({ value: g.id, label: g.name })), { value: NO_GROUP, label: 'Bỏ nhóm' }]} />
                <Button type="primary" disabled={bulkGroup === undefined} onClick={applyBulkGroup}>Đổi</Button>
              </Space>
            )}
          >
            <Button icon={<TagsOutlined />}>Đổi nhóm</Button>
          </Popover>
          {canDelete && selected.length >= 2 && (
            <Button icon={<MergeCellsOutlined />} onClick={() => setMergeList(selectedRows)}>Gộp thành một</Button>
          )}
          {canDelete && (
            <Button danger icon={<DeleteOutlined />}
              onClick={() => Modal.confirm({
                title: `Xóa ${selected.length} khách hàng đã chọn?`,
                okText: 'Xóa', okButtonProps: { danger: true }, onOk: () => remove([...selected]),
              })}>
              Xóa
            </Button>
          )}
        </BulkBar>
      )}

      {isMobile ? (
        <List
          className="cus-mobile-list"
          loading={loading}
          dataSource={filtered}
          locale={{ emptyText: <Empty description="Không có khách hàng" /> }}
          pagination={filtered.length > 30 ? { pageSize: 30, size: 'small', showSizeChanger: false } : false}
          renderItem={(c) => {
            const p = primaryContact(c)
            const phone = contactPhone(c)
            return (
              <div className="cus-card" role="button" tabIndex={0} onClick={() => navigate(`/customers/${c.id}`)}>
                <div className="cus-card-head">
                  <span className="cus-name">{c.name}</span>
                  <span className="cus-sub">{c.code}</span>
                </div>
                <GroupTag name={c.group_name} color={c.group_color} />
                {(p || phone) && (
                  <div className="cus-card-line">
                    {p?.name}
                    {phone ? (
                      <a href={`tel:${phone}`} onClick={(e) => e.stopPropagation()}><PhoneOutlined /> {phone}</a>
                    ) : null}
                  </div>
                )}
                {c.address ? <div className="cus-sub cus-card-line">{c.address}</div> : null}
              </div>
            )
          }}
        />
      ) : (
        <Table
          size="middle"
          rowKey="id"
          loading={loading}
          dataSource={filtered}
          columns={columns}
          scroll={{ x: 1000 }}
          rowSelection={canEdit ? { selectedRowKeys: selected, onChange: (keys) => setSelected(keys) } : undefined}
          onRow={(c) => ({ onClick: () => navigate(`/customers/${c.id}`), className: 'cus-row' })}
          pagination={{ pageSize: 50, showSizeChanger: true, pageSizeOptions: [20, 50, 100, 200], showTotal: (t) => `${t} khách hàng` }}
          locale={{ emptyText: <Empty description="Không có khách hàng" /> }}
        />
      )}

      <CustomerFormDrawer
        open={drawer.open}
        customer={drawer.customer}
        groups={groups}
        isMobile={isMobile}
        readOnly={drawer.customer ? !canEdit : !canCreate}
        onClose={closeDrawer}
        onSaved={onSaved}
        onSitesChanged={() => customerApi.list().then(setList).catch(() => {})}
      />
      <GroupsModal
        open={groupsOpen}
        groups={groups}
        canCreate={canCreate}
        canEdit={canEdit}
        canDelete={canDelete}
        onClose={() => setGroupsOpen(false)}
        onChanged={reloadGroups}
      />
      <LinkRecordsDrawer
        open={linksOpen}
        isMobile={isMobile}
        canEdit={canEdit}
        onClose={() => setLinksOpen(false)}
        onChanged={() => customerApi.list().then(setList).catch(() => {})}
      />
      <ImportCustomersModal open={importOpen} onClose={() => setImportOpen(false)} onDone={() => { setImportOpen(false); load() }} />
      <MergeModal
        open={!!mergeList}
        customers={mergeList || []}
        onClose={() => setMergeList(null)}
        onDone={() => { setMergeList(null); setSelected([]); load() }}
      />
    </div>
  )
}
