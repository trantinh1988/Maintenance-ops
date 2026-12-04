import { useEffect, useMemo, useState } from 'react'
import {
  Button, Input, Pagination, Select, Spin, Table, Tag, Tooltip, Typography, message,
} from 'antd'
import {
  ApartmentOutlined,
  ClearOutlined,
  DeleteOutlined,
  EditOutlined,
  ExclamationCircleOutlined,
  PlusOutlined,
  SearchOutlined,
  SendOutlined,
  StopOutlined,
  TeamOutlined,
  UndoOutlined,
  UserOutlined,
  UserSwitchOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getApiErrorMessage, getResponseObject } from '../../../utils/api'
import useIsMobile from '../../../hooks/useIsMobile'
import {
  ExportMenu, FilterButton, PageToolbar, ReloadButton, RowActions, StatCards, StatusTag,
} from '../../../components/ui'
import MaintenanceFilterDrawer from '../../Maintenance/components/mobile/MaintenanceFilterDrawer'
import EmployeesMobileList from '../components/mobile/EmployeesMobileList'
import UserAvatar from '../../../components/UserAvatar'
import TerminateModal from '../modals/TerminateModal'
import { exportEmployeeExcel, exportEmployeePDF } from '../utils/exportEmployeeReport'
import {
  CONTRACT_TYPE_LABELS,
  QUICK_FILTERS,
  STATUS_OPTIONS,
  contractState,
  countQuick,
  filterEmployees,
  formatDayCount,
} from '../employeeModel'
import '../../Maintenance/maintenance.css'
import '../hr.css'

const { Text } = Typography

const QUICK_CARDS = [
  { key: 'active', tone: 'info', icon: <TeamOutlined /> },
  { key: 'probation', tone: 'warning', icon: <UserSwitchOutlined /> },
  { key: 'contract_expiring', tone: 'danger', icon: <ExclamationCircleOutlined />, hideZero: true },
  { key: 'no_telegram', tone: 'neutral', icon: <SendOutlined />, hideZero: true },
  { key: 'no_department', tone: 'neutral', icon: <ApartmentOutlined />, hideZero: true },
  { key: 'inactive', tone: 'neutral', icon: <UserOutlined />, hideZero: true },
  { key: 'terminated', tone: 'neutral', icon: <StopOutlined /> },
]

const statusTag = (r) => {
  if (r.is_terminated) return <StatusTag tone="neutral">Đã nghỉ việc</StatusTag>
  if (r.status === 'active') return <StatusTag tone="success">Đang làm</StatusTag>
  return <StatusTag tone="warning">Tạm ngưng</StatusTag>
}

/**
 * Danh sách hồ sơ nhân viên (một tab: Nhân viên hoặc Đội ngoài).
 * Thẻ số liệu là bộ lọc nhanh; `initialQuick` nhận từ `?quick=` (link "Cần xử lý" ở Tổng quan Nhân sự).
 */
const HREmployeeTab = ({
  users = [],
  loading,
  departments = [],
  onAdd,
  onEdit,
  onDelete,
  onRefresh,
  tabLabel = 'Nhân viên',
  showYearAttendance = false,
  initialQuick = null,
  canCreate = true,
  canEdit = true,
  canDelete = true,
}) => {
  const isMobile = useIsMobile()
  const [filterOpen, setFilterOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [dept, setDept] = useState('')
  const [status, setStatus] = useState('')
  const [contract, setContract] = useState('')
  const [quick, setQuick] = useState(initialQuick && QUICK_FILTERS[initialQuick] ? initialQuick : null)
  const [terminating, setTerminating] = useState(null)
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20 })
  const [yearAttendance, setYearAttendance] = useState(null)
  const [attendanceLoading, setAttendanceLoading] = useState(false)

  useEffect(() => {
    if (initialQuick && QUICK_FILTERS[initialQuick]) setQuick(initialQuick)
  }, [initialQuick])

  useEffect(() => {
    if (!showYearAttendance || loading) return undefined
    let cancelled = false
    setAttendanceLoading(true)
    api.get('/hr/timesheets/year-to-date/')
      .then((res) => {
        if (!cancelled) setYearAttendance(getResponseObject(res)?.by_employee || {})
      })
      .catch(() => {
        if (!cancelled) {
          setYearAttendance({})
          message.error('Không tải được số ngày công trong năm')
        }
      })
      .finally(() => {
        if (!cancelled) setAttendanceLoading(false)
      })
    return () => { cancelled = true }
  }, [showYearAttendance, loading])

  const today = useMemo(() => dayjs(), [])
  const filtered = useMemo(
    () => filterEmployees(users, { search, dept, status, contract, quick }, today),
    [users, search, dept, status, contract, quick, today],
  )

  useEffect(() => {
    setPagination((p) => ({ ...p, current: 1 }))
  }, [search, dept, status, contract, quick])

  const filterCount = [dept, status, contract].filter(Boolean).length
  const clearFilters = () => {
    setSearch('')
    setDept('')
    setStatus('')
    setContract('')
    setQuick(null)
  }

  const quickItems = QUICK_CARDS
    .map((c) => ({ ...c, label: QUICK_FILTERS[c.key].label, value: countQuick(users, c.key, today) }))
    .filter((c) => !c.hideZero || c.value > 0 || quick === c.key)

  // ─── Thao tác ──────────────────────────────────────────────────────────────
  const handleTerminateConfirm = async (values) => {
    try {
      await api.post(`/users/${terminating.id}/terminate/`, values)
      message.success(`Đã xác nhận ${terminating.full_name} nghỉ việc`)
      setTerminating(null)
      onRefresh?.()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không thể thực hiện. Vui lòng thử lại.'))
    }
  }

  const handleReinstate = async (user) => {
    try {
      await api.post(`/users/${user.id}/reinstate/`)
      message.success(`Đã khôi phục ${user.full_name}`)
      onRefresh?.()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không thể khôi phục.'))
    }
  }

  const attendanceExport = showYearAttendance ? { yearAttendance: yearAttendance || {} } : undefined
  const exportItems = [
    { key: 'excel', label: 'Excel (.xlsx)', onClick: () => exportEmployeeExcel(filtered, tabLabel, attendanceExport) },
    { key: 'pdf', label: 'In / PDF', onClick: () => exportEmployeePDF(filtered, tabLabel, attendanceExport) },
  ]

  const rowActions = (r) => [
    { key: 'edit', label: 'Sửa thông tin', icon: <EditOutlined />, onClick: () => onEdit(r), hidden: !canEdit },
    {
      key: 'terminate',
      label: 'Xác nhận nghỉ việc',
      icon: <StopOutlined />,
      tone: 'warning',
      onClick: () => setTerminating(r),
      hidden: !canEdit || r.is_terminated,
    },
    {
      key: 'reinstate',
      label: 'Khôi phục',
      icon: <UndoOutlined />,
      tone: 'success',
      confirm: 'Khôi phục và đánh dấu đang làm?',
      onClick: () => handleReinstate(r),
      hidden: !canEdit || !r.is_terminated,
    },
    {
      key: 'delete',
      label: 'Xóa',
      icon: <DeleteOutlined />,
      danger: true,
      confirm: 'Xóa hồ sơ nhân viên này?',
      description: 'Người đã có lịch sử công việc nên dùng "Xác nhận nghỉ việc" thay vì xóa.',
      onClick: () => onDelete(r.id),
      hidden: !canDelete,
    },
  ]

  // ─── Cột ───────────────────────────────────────────────────────────────────
  const yearCell = (r, key, tone) => {
    if (attendanceLoading || !yearAttendance) return <Text type="secondary">…</Text>
    const v = yearAttendance[String(r.id)]?.[key] ?? 0
    return <span className={`hr-num${tone && Number(v) > 0 ? ` is-${tone}` : ''}`}>{formatDayCount(v)}</span>
  }

  const columns = [
    {
      title: 'Nhân viên',
      key: 'user',
      width: 230,
      fixed: 'left',
      render: (_, r) => (
        <div className="hr-person">
          <UserAvatar user={r} size={32} className={r.is_terminated ? 'is-off' : ''} />
          <div className="hr-person-text">
            <div className="hr-person-name">{r.full_name || r.username}</div>
            <Text type="secondary" className="hr-person-sub">{r.employee_code || '—'}</Text>
          </div>
        </div>
      ),
    },
    {
      title: 'Phòng ban',
      dataIndex: 'department',
      key: 'department',
      width: 130,
      render: (t) => t || <Text type="secondary">Chưa có</Text>,
    },
    {
      title: 'Hợp đồng',
      key: 'contract',
      width: 170,
      render: (_, r) => {
        if (!r.contract_type) return <Text type="secondary">—</Text>
        const state = contractState(r, today)
        return (
          <div className="hr-contract">
            <span>{CONTRACT_TYPE_LABELS[r.contract_type] || r.contract_type}</span>
            {state?.end && (
              <span className={`hr-contract-end is-${state.tone}`}>
                đến {dayjs(state.end).format('DD/MM/YYYY')}{state.text ? ` · ${state.text}` : ''}
              </span>
            )}
          </div>
        )
      },
    },
    ...(showYearAttendance ? [
      {
        title: <Tooltip title="Từ 01/01 đến hôm nay, theo bảng chấm công">Đi làm (năm)</Tooltip>,
        key: 'work_days',
        width: 100,
        align: 'center',
        render: (_, r) => yearCell(r, 'work_days'),
      },
      {
        title: <Tooltip title="Từ 01/01 đến hôm nay, theo bảng chấm công">Nghỉ phép (năm)</Tooltip>,
        key: 'leave_days',
        width: 110,
        align: 'center',
        render: (_, r) => yearCell(r, 'leave_days', 'warning'),
      },
    ] : []),
    { title: 'SĐT', dataIndex: 'phone', key: 'phone', width: 120, render: (t) => t || '—' },
    {
      title: 'Đăng nhập',
      key: 'login_account',
      width: 130,
      render: (_, r) => (r.login_account ? <Tag bordered={false}>@{r.login_account.username}</Tag> : <Text type="secondary">—</Text>),
    },
    {
      title: 'Nhận tin',
      key: 'telegram',
      width: 150,
      // Kênh nhận tin công việc (message_channel): Telegram / Zalo; liên kết cả hai thì ghi thêm kênh còn lại.
      render: (_, r) => {
        if (!r.message_channel) return <StatusTag tone="neutral">Chưa liên kết</StatusTag>
        const zalo = r.message_channel === 'zalo'
        const label = zalo ? 'Zalo' : (r.telegram_username ? `Telegram @${r.telegram_username}` : 'Telegram')
        const both = r.telegram_linked && r.zalo_linked
        return (
          <StatusTag tone="success">
            {label}{both ? ` · có cả ${zalo ? 'Telegram' : 'Zalo'}` : ''}
          </StatusTag>
        )
      },
    },
    { title: 'Trạng thái', key: 'status', width: 110, render: (_, r) => statusTag(r) },
    {
      title: '',
      key: 'actions',
      width: 110,
      fixed: 'right',
      render: (_, r) => <RowActions actions={rowActions(r)} />,
    },
  ]

  const deptSelect = (
    <Select
      placeholder="Phòng ban"
      allowClear
      style={{ width: isMobile ? '100%' : 160 }}
      value={dept || undefined}
      onChange={(v) => setDept(v || '')}
      options={departments.map((d) => ({ value: d.name, label: d.name }))}
    />
  )
  const statusSelect = (
    <Select
      placeholder="Trạng thái"
      allowClear
      style={{ width: isMobile ? '100%' : 150 }}
      value={status || undefined}
      onChange={(v) => setStatus(v || '')}
      options={STATUS_OPTIONS}
    />
  )
  const contractSelect = (
    <Select
      placeholder="Loại hợp đồng"
      allowClear
      style={{ width: isMobile ? '100%' : 160 }}
      value={contract || undefined}
      onChange={(v) => setContract(v || '')}
      options={Object.entries(CONTRACT_TYPE_LABELS).map(([value, label]) => ({ value, label }))}
    />
  )
  const searchBox = (
    <Input
      allowClear
      placeholder="Tìm tên, mã NV, SĐT…"
      prefix={<SearchOutlined />}
      value={search}
      onChange={(e) => setSearch(e.target.value)}
      style={{ width: isMobile ? '100%' : 240 }}
    />
  )

  const statCards = (
    <StatCards
      items={quickItems}
      activeKey={quick}
      onItemClick={(key) => setQuick((cur) => (cur === key ? null : key))}
    />
  )

  const modals = (
    <TerminateModal
      open={Boolean(terminating)}
      employee={terminating}
      onConfirm={handleTerminateConfirm}
      onCancel={() => setTerminating(null)}
    />
  )

  if (isMobile) {
    const pageItems = filtered.slice(
      (pagination.current - 1) * pagination.pageSize,
      pagination.current * pagination.pageSize,
    )
    return (
      <>
        {statCards}
        <PageToolbar
          left={canCreate && <Button type="primary" icon={<PlusOutlined />} onClick={onAdd} aria-label="Thêm nhân viên" />}
          right={(
            <>
              <FilterButton iconOnly count={filterCount + (search ? 1 : 0)} onClick={() => setFilterOpen(true)} />
              <ReloadButton onClick={onRefresh} loading={loading} />
              <ExportMenu iconOnly items={exportItems} />
            </>
          )}
        />
        <MaintenanceFilterDrawer
          open={filterOpen}
          onClose={() => setFilterOpen(false)}
          activeCount={filterCount + (search ? 1 : 0)}
          onClear={clearFilters}
        >
          <div className="mnt-m-filter-field"><label>Tìm kiếm</label>{searchBox}</div>
          <div className="mnt-m-filter-field"><label>Phòng ban</label>{deptSelect}</div>
          <div className="mnt-m-filter-field"><label>Trạng thái</label>{statusSelect}</div>
          <div className="mnt-m-filter-field"><label>Loại hợp đồng</label>{contractSelect}</div>
        </MaintenanceFilterDrawer>
        <Spin spinning={Boolean(loading)}>
          <EmployeesMobileList
            items={pageItems}
            canEdit={canEdit}
            canDelete={canDelete}
            onEdit={onEdit}
            onDelete={onDelete}
            onTerminate={setTerminating}
            onReinstate={handleReinstate}
            yearAttendance={showYearAttendance ? yearAttendance : undefined}
            attendanceLoading={showYearAttendance && (attendanceLoading || !yearAttendance)}
          />
        </Spin>
        {filtered.length > pagination.pageSize && (
          <div className="hr-mobile-pager">
            <Pagination
              size="small"
              current={pagination.current}
              pageSize={pagination.pageSize}
              total={filtered.length}
              showSizeChanger={false}
              onChange={(page) => setPagination((p) => ({ ...p, current: page }))}
            />
          </div>
        )}
        {modals}
      </>
    )
  }

  return (
    <>
      {statCards}
      <PageToolbar
        left={(
          <>
            {canCreate && (
              <Button type="primary" icon={<PlusOutlined />} onClick={onAdd}>
                Thêm {tabLabel === 'Đội ngoài' ? 'người Đội ngoài' : 'nhân viên'}
              </Button>
            )}
            {searchBox}
            {quick && (
              <Tag closable bordered={false} color="processing" onClose={() => setQuick(null)}>
                {QUICK_FILTERS[quick].label}
              </Tag>
            )}
          </>
        )}
        right={(
          <>
            <FilterButton active={filterOpen} count={filterCount} onClick={() => setFilterOpen((v) => !v)} />
            <ReloadButton onClick={onRefresh} loading={loading} />
            <ExportMenu items={exportItems} />
          </>
        )}
      />
      {filterOpen && (
        <div className="ui-filter-panel">
          {deptSelect}
          {statusSelect}
          {contractSelect}
          <Button className="ui-filter-clear" icon={<ClearOutlined />} disabled={!filterCount && !search && !quick} onClick={clearFilters}>
            Xóa lọc
          </Button>
        </div>
      )}
      <Table
        rowKey="id"
        dataSource={filtered}
        columns={columns}
        loading={loading}
        size="small"
        scroll={{ x: showYearAttendance ? 1250 : 1040 }}
        rowClassName={(r) => (r.is_terminated ? 'hr-row-off' : '')}
        onRow={(r) => (canEdit ? { onDoubleClick: () => onEdit(r) } : {})}
        pagination={{
          ...pagination,
          total: filtered.length,
          showSizeChanger: true,
          showTotal: (t) => `${t} người`,
          onChange: (page, pageSize) => setPagination({ current: page, pageSize }),
        }}
      />
      {modals}
    </>
  )
}

export default HREmployeeTab
