import { useEffect, useState } from 'react'
import {
  Table, Button, Space, Avatar, Tag, Tooltip, Popconfirm,
  Input, Select, Badge, Typography, message, Dropdown, Pagination, Spin,
} from 'antd'
import {
  UserOutlined, PlusOutlined, EditOutlined, DeleteOutlined,
  StopOutlined, UndoOutlined, SearchOutlined,
  FileExcelOutlined, FilePdfOutlined, DownloadOutlined,
  FilterOutlined, ReloadOutlined,
} from '@ant-design/icons'
import api, { getResponseObject } from '../../../utils/api'
import useIsMobile from '../../../hooks/useIsMobile'
import ExportMenuButton from '../../Maintenance/components/ExportMenuButton'
import MaintenanceFilterDrawer from '../../Maintenance/components/mobile/MaintenanceFilterDrawer'
import EmployeesMobileList from '../components/mobile/EmployeesMobileList'
import TerminateModal from '../modals/TerminateModal'
import { exportEmployeeExcel, exportEmployeePDF } from '../utils/exportEmployeeReport'
import '../../Maintenance/maintenance.css'

const { Search } = Input
const { Option } = Select
const { Text } = Typography

const CONTRACT_TYPE_LABELS = {
  FULL_TIME:  'Chính thức',
  PART_TIME:  'Bán thời gian',
  PROBATION:  'Thử việc',
  CONTRACTOR: 'Thời vụ',
}
const CONTRACT_TYPE_COLORS = {
  FULL_TIME:  'blue',
  PART_TIME:  'cyan',
  PROBATION:  'gold',
  CONTRACTOR: 'orange',
}

const formatDayCount = (value) => {
  if (value == null || Number.isNaN(Number(value))) return '—'
  const n = Number(value)
  return n % 1 === 0 ? String(n) : n.toFixed(1)
}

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
  canCreate = true,
  canEdit = true,
  canDelete = true,
}) => {
  const isMobile = useIsMobile()
  const [filterOpen, setFilterOpen]           = useState(false)
  const [searchText, setSearchText]           = useState('')
  const [filterDept, setFilterDept]           = useState('')
  const [filterStatus, setFilterStatus]       = useState('')
  const [terminateOpen, setTerminateOpen]     = useState(false)
  const [terminatingUser, setTerminatingUser] = useState(null)
  const [pagination, setPagination]           = useState({ current: 1, pageSize: 20 })
  const [yearAttendance, setYearAttendance]   = useState(null)
  const [attendanceLoading, setAttendanceLoading] = useState(false)

  const activeFilterCount = [searchText, filterDept, filterStatus].filter(Boolean).length

  useEffect(() => {
    if (!showYearAttendance || loading) return undefined
    let cancelled = false
    setAttendanceLoading(true)
    api.get('/hr/timesheets/year-to-date/')
      .then((res) => {
        if (cancelled) return
        const data = getResponseObject(res)
        setYearAttendance(data?.by_employee || {})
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

  // ─── Filter + Sort ───────────────────────────────────────────────────────────
  const filteredUsers = users
    .filter(u => {
      const matchText = !searchText ||
        u.full_name?.toLowerCase().includes(searchText.toLowerCase()) ||
        u.username?.toLowerCase().includes(searchText.toLowerCase()) ||
        u.employee_code?.toLowerCase().includes(searchText.toLowerCase())
      const matchDept   = !filterDept   || u.department === filterDept
      const matchStatus = !filterStatus || (filterStatus === 'terminated' ? u.is_terminated : (!u.is_terminated && u.status === filterStatus))
      return matchText && matchDept && matchStatus
    })
    .sort((a, b) => {
      const codeA = a.employee_code || ''
      const codeB = b.employee_code || ''
      return codeA.localeCompare(codeB, undefined, { numeric: true, sensitivity: 'base' })
    })

  const paginatedUsers = filteredUsers.slice(
    (pagination.current - 1) * pagination.pageSize,
    pagination.current * pagination.pageSize,
  )

  const handleClearFilters = () => {
    setSearchText('')
    setFilterDept('')
    setFilterStatus('')
  }

  // ─── Actions ─────────────────────────────────────────────────────────────────
  const handleTerminate = (user) => {
    setTerminatingUser(user)
    setTerminateOpen(true)
  }

  const handleTerminateConfirm = async (values) => {
    try {
      await api.post(`/users/${terminatingUser.id}/terminate/`, values)
      message.success(`Đã xác nhận ${terminatingUser.full_name} nghỉ việc`)
      setTerminateOpen(false)
      setTerminatingUser(null)
      onRefresh?.()
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không thể thực hiện. Vui lòng thử lại.')
    }
  }

  const attendanceExport = showYearAttendance
    ? { yearAttendance: yearAttendance || {} }
    : undefined

  const handleReinstate = async (user) => {
    try {
      await api.post(`/users/${user.id}/reinstate/`)
      message.success(`Đã khôi phục tài khoản ${user.full_name}`)
      onRefresh?.()
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không thể khôi phục.')
    }
  }

  // ─── Columns ─────────────────────────────────────────────────────────────────
  const columns = [
    {
      title: 'STT',
      key: 'stt',
      width: 52,
      align: 'center',
      render: (_, __, i) => (pagination.current - 1) * pagination.pageSize + i + 1,
    },
    {
      title: 'Nhân viên',
      key: 'user',
      width: 220,
      render: (_, r) => (
        <Space>
          <Badge dot color={r.is_terminated ? '#ff4d4f' : r.status === 'active' ? '#52c41a' : '#faad14'}>
            <Avatar
              icon={<UserOutlined />}
              style={{ backgroundColor: r.is_terminated ? '#ff7875' : '#1677ff' }}
            />
          </Badge>
          <div>
            <div style={{ fontWeight: 600, lineHeight: 1.3 }}>
              {r.full_name || r.username}
              {r.is_terminated && <Tag color="error" style={{ marginLeft: 6, fontSize: 10 }}>Đã nghỉ</Tag>}
            </div>
            <Text type="secondary" style={{ fontSize: 11 }}>
              {r.employee_code || r.username}
            </Text>
          </div>
        </Space>
      ),
    },
    {
      title: 'Mã NV',
      dataIndex: 'employee_code',
      key: 'employee_code',
      width: 110,
      render: t => t ? <Text code style={{ fontSize: 12 }}>{t}</Text> : <Text type="secondary">-</Text>,
    },
    {
      title: 'Phòng ban',
      dataIndex: 'department',
      key: 'department',
      width: 140,
      render: t => t ? <Tag color="blue">{t}</Tag> : <Text type="secondary">-</Text>,
    },
    ...(!showYearAttendance ? [{
      title: 'Hợp đồng',
      dataIndex: 'contract_type',
      key: 'contract_type',
      width: 120,
      render: t => t ? (
        <Tag color={CONTRACT_TYPE_COLORS[t] || 'default'}>{CONTRACT_TYPE_LABELS[t] || t}</Tag>
      ) : <Text type="secondary">-</Text>,
    }] : [
      {
        title: <Tooltip title="Từ đầu năm đến hôm nay, lấy từ bảng chấm công">Ngày đi làm</Tooltip>,
        key: 'work_days',
        width: 110,
        align: 'center',
        render: (_, r) => {
          if (attendanceLoading || !yearAttendance) return <Text type="secondary">…</Text>
          const stats = yearAttendance[String(r.id)]
          return <Text style={{ color: '#52c41a', fontWeight: 600 }}>{formatDayCount(stats?.work_days ?? 0)}</Text>
        },
      },
      {
        title: <Tooltip title="Từ đầu năm đến hôm nay, lấy từ bảng chấm công">Ngày nghỉ phép</Tooltip>,
        key: 'leave_days',
        width: 120,
        align: 'center',
        render: (_, r) => {
          if (attendanceLoading || !yearAttendance) return <Text type="secondary">…</Text>
          const stats = yearAttendance[String(r.id)]
          const days = stats?.leave_days ?? 0
          return (
            <Text style={{ color: Number(days) > 0 ? '#ff4d4f' : undefined, fontWeight: 600 }}>
              {formatDayCount(days)}
            </Text>
          )
        },
      },
    ]),
    {
      title: 'SĐT',
      dataIndex: 'phone',
      key: 'phone',
      width: 120,
      render: t => t || '-',
    },
    {
      title: 'Tài khoản đăng nhập',
      key: 'login_account',
      width: 150,
      render: (_, r) => r.login_account
        ? <Tag>@{r.login_account.username}</Tag>
        : <span style={{ color: 'var(--app-text-secondary)' }}>Không</span>,
    },
    {
      title: 'Telegram',
      key: 'telegram',
      width: 130,
      render: (_, r) => r.telegram_linked
        ? <Tag color="success">{r.telegram_username ? `@${r.telegram_username}` : 'Đã liên kết'}</Tag>
        : <Tag>Chưa liên kết</Tag>,
    },
    {
      title: 'Trạng thái',
      key: 'status',
      width: 110,
      render: (_, r) => {
        if (r.is_terminated) return <Tag color="error">Đã nghỉ việc</Tag>
        return <Tag color={r.status === 'active' ? 'success' : 'default'}>
          {r.status === 'active' ? 'Đang làm' : 'Tạm ngưng'}
        </Tag>
      },
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 150,
      fixed: 'right',
      render: (_, r) => (
        <Space size={4}>
          {canEdit && (
            <Tooltip title="Sửa thông tin">
              <Button type="link" icon={<EditOutlined />} onClick={() => onEdit(r)} size="small" />
            </Tooltip>
          )}
          {canEdit && !r.is_terminated ? (
            <Tooltip title="Xác nhận nghỉ việc">
              <Button
                type="link"
                danger
                icon={<StopOutlined />}
                onClick={() => handleTerminate(r)}
                size="small"
              />
            </Tooltip>
          ) : canEdit && r.is_terminated ? (
            <Tooltip title="Khôi phục tài khoản">
              <Popconfirm
                title="Khôi phục tài khoản và đánh dấu đang làm?"
                onConfirm={() => handleReinstate(r)}
                okText="Khôi phục"
              >
                <Button type="link" icon={<UndoOutlined />} size="small" style={{ color: '#52c41a' }} />
              </Popconfirm>
            </Tooltip>
          ) : null}
          {canDelete && (
            <Popconfirm title="Xóa nhân viên này?" onConfirm={() => onDelete(r.id)} okText="Xóa" okButtonProps={{ danger: true }}>
              <Button type="link" danger icon={<DeleteOutlined />} size="small" />
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ]

  return (
    <>
      {isMobile ? (
        <>
          <div className="mnt-m-toolbar">
            <div className="mnt-m-toolbar-row">
              {canCreate && (
                <Tooltip title="Thêm">
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={onAdd}
                    className="mnt-m-btn-icon mnt-m-btn-add"
                    aria-label="Thêm"
                  />
                </Tooltip>
              )}
              <Badge count={activeFilterCount} size="small" offset={[-4, 4]}>
                <Button icon={<FilterOutlined />} onClick={() => setFilterOpen(true)}>
                  Lọc
                </Button>
              </Badge>
              <div className="mnt-m-toolbar-actions" style={{ marginLeft: 'auto' }}>
                {onRefresh && (
                  <Tooltip title="Làm mới">
                    <Button
                      icon={<ReloadOutlined />}
                      onClick={onRefresh}
                      loading={loading}
                      className="mnt-m-btn-icon mnt-m-btn-reload"
                      aria-label="Làm mới"
                    />
                  </Tooltip>
                )}
                <ExportMenuButton
                  iconOnly
                  onExcel={() => exportEmployeeExcel(filteredUsers, tabLabel, attendanceExport)}
                  onPdf={() => exportEmployeePDF(filteredUsers, tabLabel, attendanceExport)}
                  onPrint={() => exportEmployeePDF(filteredUsers, tabLabel, attendanceExport)}
                />
              </div>
            </div>
          </div>

          <MaintenanceFilterDrawer
            open={filterOpen}
            onClose={() => setFilterOpen(false)}
            activeCount={activeFilterCount}
            onClear={handleClearFilters}
          >
            <div className="mnt-m-filter-field">
              <label>Tìm kiếm</label>
              <Input
                placeholder="Tìm tên, mã NV..."
                allowClear
                value={searchText}
                onChange={e => setSearchText(e.target.value)}
                prefix={<SearchOutlined />}
              />
            </div>
            <div className="mnt-m-filter-field">
              <label>Phòng ban</label>
              <Select
                placeholder="Phòng ban"
                allowClear
                style={{ width: '100%' }}
                value={filterDept || undefined}
                onChange={v => setFilterDept(v || '')}
              >
                {departments.map(d => <Option key={d.name} value={d.name}>{d.name}</Option>)}
              </Select>
            </div>
            <div className="mnt-m-filter-field">
              <label>Trạng thái</label>
              <Select
                placeholder="Trạng thái"
                allowClear
                style={{ width: '100%' }}
                value={filterStatus || undefined}
                onChange={v => setFilterStatus(v || '')}
              >
                <Option value="active">Đang làm</Option>
                <Option value="inactive">Tạm ngưng</Option>
                <Option value="terminated">Đã nghỉ việc</Option>
              </Select>
            </div>
          </MaintenanceFilterDrawer>

          <Spin spinning={loading}>
            <EmployeesMobileList
              items={paginatedUsers}
              canEdit={canEdit}
              canDelete={canDelete}
              onEdit={onEdit}
              onDelete={onDelete}
              onTerminate={handleTerminate}
              onReinstate={handleReinstate}
              yearAttendance={showYearAttendance ? yearAttendance : undefined}
              attendanceLoading={showYearAttendance && (attendanceLoading || !yearAttendance)}
            />
          </Spin>

          {filteredUsers.length > 0 && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
              <Pagination
                size="small"
                current={pagination.current}
                pageSize={pagination.pageSize}
                total={filteredUsers.length}
                showSizeChanger
                showTotal={(t) => `${t} nhân viên`}
                onChange={(page, pageSize) => setPagination({ current: page, pageSize })}
              />
            </div>
          )}
        </>
      ) : (
        <>
          {/* Toolbar */}
          <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
            <Search
              placeholder="Tìm tên, mã NV..."
              allowClear
              style={{ width: 220 }}
              value={searchText}
              onChange={e => setSearchText(e.target.value)}
              prefix={<SearchOutlined />}
            />
            <Select
              placeholder="Phòng ban"
              allowClear
              style={{ width: 160 }}
              value={filterDept || undefined}
              onChange={v => setFilterDept(v || '')}
            >
              {departments.map(d => <Option key={d.name} value={d.name}>{d.name}</Option>)}
            </Select>
            <Select
              placeholder="Trạng thái"
              allowClear
              style={{ width: 140 }}
              value={filterStatus || undefined}
              onChange={v => setFilterStatus(v || '')}
            >
              <Option value="active">Đang làm</Option>
              <Option value="inactive">Tạm ngưng</Option>
              <Option value="terminated">Đã nghỉ việc</Option>
            </Select>
            <div style={{ flex: 1 }} />
            <Dropdown
              menu={{
                items: [
                  {
                    key: 'excel',
                    icon: <FileExcelOutlined style={{ color: '#217346' }} />,
                    label: 'Xuất Excel (.xlsx)',
                    onClick: () => exportEmployeeExcel(filteredUsers, tabLabel, attendanceExport),
                  },
                  {
                    key: 'pdf',
                    icon: <FilePdfOutlined style={{ color: '#e74c3c' }} />,
                    label: 'In / Xuất PDF',
                    onClick: () => exportEmployeePDF(filteredUsers, tabLabel, attendanceExport),
                  },
                ],
              }}
              placement="bottomRight"
            >
              <Button icon={<DownloadOutlined />}>
                Xuất báo cáo
              </Button>
            </Dropdown>
            {canCreate && (
              <Button type="primary" icon={<PlusOutlined />} onClick={onAdd}>
                Thêm nhân viên
              </Button>
            )}
          </div>

          <Table
            rowKey="id"
            dataSource={filteredUsers}
            columns={columns}
            loading={loading}
            size="small"
            scroll={{ x: showYearAttendance ? 1120 : 1010 }}
            pagination={{
              ...pagination,
              total: filteredUsers.length,
              showSizeChanger: true,
              showTotal: (t) => `${t} nhân viên`,
              onChange: (page, pageSize) => setPagination({ current: page, pageSize }),
            }}
            rowClassName={r => r.is_terminated ? 'row-terminated' : ''}
          />
        </>
      )}

      <TerminateModal
        open={terminateOpen}
        employee={terminatingUser}
        onConfirm={handleTerminateConfirm}
        onCancel={() => { setTerminateOpen(false); setTerminatingUser(null) }}
      />

      <style>{`
        .row-terminated td { opacity: 0.55; background: #fff1f0 !important; }
      `}</style>
    </>
  )
}

export default HREmployeeTab
