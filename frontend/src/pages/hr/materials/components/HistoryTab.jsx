import { useEffect, useMemo, useRef, useState } from 'react'
import { Badge, Button, Checkbox, DatePicker, Input, Select, Table, Tabs } from 'antd'
import { FileExcelOutlined, FilePdfOutlined, FilterOutlined } from '@ant-design/icons'
import { DEST_OPTIONS } from '../constants'
import { useIsMobile } from '../../../../hooks/useIsMobile'
import { buildHistoryTaskColumns, renderTaskEquipment } from './historyColumns'
import { groupHistoryTasks } from '../utils/groupHistoryTasks'
import { exportMovementsExcel, exportMovementsPdf } from '../utils/exportMaterials'
import FilterDrawer from './mobile/FilterDrawer'
import HistoryCardList from './mobile/HistoryCardList'

const INITIAL_HISTORY_FILTERS = {
  search: '',
  status: undefined,
  destination_type: undefined,
  borrower: undefined,
  category_id: undefined,
  checkout_range: null,
  overdue_only: false,
}

/**
 * Gom người mượn/giữ từ danh sách vật tư (+ phiếu đã tải), không lấy toàn bộ User.
 * Map tích lũy để khi lọc theo 1 người, dropdown không bị thu hẹp.
 */
function mergeBorrowerEntries(map, entries) {
  let added = false
  entries.forEach(({ id, name }) => {
    if (id == null) return
    const label = (name || '').trim() || `User #${id}`
    if (!map.has(id)) {
      map.set(id, label)
      added = true
    } else if (name && map.get(id)?.startsWith('User #')) {
      map.set(id, label)
      added = true
    }
  })
  return added
}

function countHistoryFilters(f) {
  let n = 0
  if (f.destination_type) n += 1
  if (f.borrower != null) n += 1
  if (f.category_id != null) n += 1
  if (f.status) n += 1
  if (f.checkout_range) n += 1
  if (f.overdue_only) n += 1
  return n
}

const HistoryTab = ({
  historyFilters,
  setHistoryFilters,
  historyLoading,
  movementHistory,
  treeData,
  categories,
  canEdit,
  canDelete,
  onOpenSlip,
  onDeleteTask,
  onOpenCheckin,
}) => {
  const isMobile = useIsMobile()
  const borrowerMapRef = useRef(new Map())
  const [borrowerOptions, setBorrowerOptions] = useState([])
  const [historySubTab, setHistorySubTab] = useState('borrow')
  const [filterOpen, setFilterOpen] = useState(false)

  useEffect(() => {
    const fromInventory = []
    ;(treeData || []).forEach((cat) => {
      ;(cat.children || []).forEach((a) => {
        if (a.current_holder) {
          fromInventory.push({
            id: a.current_holder,
            name: a.current_holder_name,
          })
        }
      })
    })
    if (mergeBorrowerEntries(borrowerMapRef.current, fromInventory)) {
      setBorrowerOptions(
        [...borrowerMapRef.current.entries()]
          .map(([value, label]) => ({ value, label }))
          .sort((a, b) => a.label.localeCompare(b.label, 'vi'))
      )
    }
  }, [treeData])

  useEffect(() => {
    const fromHistory = (movementHistory || []).map((r) => ({
      id: r.borrower,
      name: r.borrower_name,
    }))
    if (mergeBorrowerEntries(borrowerMapRef.current, fromHistory)) {
      setBorrowerOptions(
        [...borrowerMapRef.current.entries()]
          .map(([value, label]) => ({ value, label }))
          .sort((a, b) => a.label.localeCompare(b.label, 'vi'))
      )
    }
  }, [movementHistory])

  const historyTasks = useMemo(
    () => groupHistoryTasks(movementHistory, historySubTab),
    [movementHistory, historySubTab]
  )

  const columns = useMemo(
    () =>
      buildHistoryTaskColumns({
        canDelete,
        onOpenSlip,
        onDeleteTask,
        hideTypeColumn: true,
      }),
    [canDelete, onOpenSlip, onDeleteTask]
  )

  const exportRows = useMemo(
    () => historyTasks.flatMap((t) => t.items || []),
    [historyTasks]
  )

  const isBorrowTab = historySubTab === 'borrow'
  const exportPrefix = isBorrowTab ? 'VatTu_PhieuMuon' : 'VatTu_PhieuTra'
  const exportTitle = isBorrowTab
    ? 'LỊCH SỬ PHIẾU MƯỢN VẬT TƯ'
    : 'LỊCH SỬ PHIẾU TRẢ VẬT TƯ'
  const emptyText = isBorrowTab ? 'Chưa có phiếu mượn' : 'Chưa có phiếu trả'
  const activeFilterCount = countHistoryFilters(historyFilters)

  const filterFields = (
    <>
      <div className="materials-filter-field">
        <label>Loại xuất</label>
        <Select
          allowClear
          placeholder="Loại xuất"
          style={{ width: '100%' }}
          value={historyFilters.destination_type}
          onChange={(v) => setHistoryFilters((f) => ({ ...f, destination_type: v }))}
          options={DEST_OPTIONS}
        />
      </div>
      <div className="materials-filter-field">
        <label>Người mượn</label>
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder="Người mượn"
          style={{ width: '100%' }}
          value={historyFilters.borrower}
          onChange={(v) => setHistoryFilters((f) => ({ ...f, borrower: v }))}
          options={borrowerOptions}
          notFoundContent="Chưa có người mượn trong kho vật tư"
        />
      </div>
      <div className="materials-filter-field">
        <label>Loại vật tư</label>
        <Select
          allowClear
          placeholder="Loại vật tư"
          style={{ width: '100%' }}
          value={historyFilters.category_id}
          onChange={(v) => setHistoryFilters((f) => ({ ...f, category_id: v }))}
          options={categories.map((c) => ({ value: c.id, label: c.name }))}
        />
      </div>
      <div className="materials-filter-field">
        <label>TT dòng TB</label>
        <Select
          allowClear
          placeholder="TT dòng TB"
          style={{ width: '100%' }}
          value={historyFilters.status}
          onChange={(v) => setHistoryFilters((f) => ({ ...f, status: v }))}
          options={[
            { value: 'open', label: 'Đang mượn' },
            { value: 'closed', label: 'Đã trả' },
            { value: 'cancelled', label: 'Đã hủy' },
          ]}
        />
      </div>
      <div className="materials-filter-field">
        <label>Ngày mượn</label>
        <DatePicker.RangePicker
          format="DD/MM/YYYY"
          placeholder={['Từ ngày', 'Đến ngày']}
          style={{ width: '100%' }}
          value={historyFilters.checkout_range}
          onChange={(v) => setHistoryFilters((f) => ({ ...f, checkout_range: v }))}
        />
      </div>
      <div className="materials-filter-field">
        <Checkbox
          checked={historyFilters.overdue_only}
          onChange={(e) =>
            setHistoryFilters((f) => ({ ...f, overdue_only: e.target.checked }))
          }
        >
          Chỉ quá hạn
        </Checkbox>
      </div>
    </>
  )

  const subTabs = (
    <Tabs
      className="materials-history-subtabs"
      activeKey={historySubTab}
      onChange={setHistorySubTab}
      items={[
        { key: 'borrow', label: 'Phiếu mượn' },
        { key: 'return', label: 'Phiếu trả' },
      ]}
    />
  )

  if (isMobile) {
    return (
      <>
        <div className="materials-toolbar materials-toolbar--mobile">
          <Input.Search
            allowClear
            placeholder="Số phiếu / mã / tên / người mượn"
            className="materials-m-search"
            defaultValue={historyFilters.search || undefined}
            onSearch={(v) => setHistoryFilters((f) => ({ ...f, search: v || '' }))}
          />
          <Badge count={activeFilterCount} size="small" offset={[-4, 4]}>
            <Button icon={<FilterOutlined />} onClick={() => setFilterOpen(true)}>
              Lọc
            </Button>
          </Badge>
          <Button
            icon={<FileExcelOutlined />}
            onClick={() => exportMovementsExcel(exportRows, exportPrefix)}
          />
          <Button
            icon={<FilePdfOutlined />}
            onClick={() => exportMovementsPdf(exportRows, exportTitle)}
          />
        </div>

        <FilterDrawer
          open={filterOpen}
          onClose={() => setFilterOpen(false)}
          activeCount={activeFilterCount}
          onClear={() =>
            setHistoryFilters((f) => ({
              ...f,
              status: undefined,
              destination_type: undefined,
              borrower: undefined,
              category_id: undefined,
              checkout_range: null,
              overdue_only: false,
            }))
          }
        >
          {filterFields}
        </FilterDrawer>

        {subTabs}

        <HistoryCardList
          loading={historyLoading}
          historyTasks={historyTasks}
          emptyText={emptyText}
          canDelete={canDelete}
          canEdit={canEdit}
          onOpenSlip={onOpenSlip}
          onDeleteTask={onDeleteTask}
          onOpenCheckin={onOpenCheckin}
        />
      </>
    )
  }

  return (
    <>
      <div className="materials-toolbar">
        <Input.Search
          allowClear
          placeholder="Số phiếu / mã / tên / người mượn"
          style={{ width: 240 }}
          onSearch={(v) => setHistoryFilters((f) => ({ ...f, search: v || '' }))}
        />
        <Select
          allowClear
          placeholder="Loại xuất"
          style={{ width: 150 }}
          value={historyFilters.destination_type}
          onChange={(v) => setHistoryFilters((f) => ({ ...f, destination_type: v }))}
          options={DEST_OPTIONS}
        />
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder="Người mượn"
          style={{ width: 180 }}
          value={historyFilters.borrower}
          onChange={(v) => setHistoryFilters((f) => ({ ...f, borrower: v }))}
          options={borrowerOptions}
          notFoundContent="Chưa có người mượn trong kho vật tư"
        />
        <Select
          allowClear
          placeholder="Loại vật tư"
          style={{ width: 160 }}
          value={historyFilters.category_id}
          onChange={(v) => setHistoryFilters((f) => ({ ...f, category_id: v }))}
          options={categories.map((c) => ({ value: c.id, label: c.name }))}
        />
        <Select
          allowClear
          placeholder="TT dòng TB"
          style={{ width: 130 }}
          value={historyFilters.status}
          onChange={(v) => setHistoryFilters((f) => ({ ...f, status: v }))}
          options={[
            { value: 'open', label: 'Đang mượn' },
            { value: 'closed', label: 'Đã trả' },
            { value: 'cancelled', label: 'Đã hủy' },
          ]}
        />
        <DatePicker.RangePicker
          format="DD/MM/YYYY"
          placeholder={['Từ ngày mượn', 'Đến ngày']}
          value={historyFilters.checkout_range}
          onChange={(v) => setHistoryFilters((f) => ({ ...f, checkout_range: v }))}
        />
        <Checkbox
          checked={historyFilters.overdue_only}
          onChange={(e) =>
            setHistoryFilters((f) => ({ ...f, overdue_only: e.target.checked }))
          }
        >
          Chỉ quá hạn
        </Checkbox>
        <Button
          icon={<FilterOutlined />}
          onClick={() => setHistoryFilters(INITIAL_HISTORY_FILTERS)}
        >
          Xóa lọc
        </Button>
        <Button
          icon={<FileExcelOutlined />}
          onClick={() => exportMovementsExcel(exportRows, exportPrefix)}
        >
          Xuất Excel
        </Button>
        <Button
          icon={<FilePdfOutlined />}
          onClick={() => exportMovementsPdf(exportRows, exportTitle)}
        >
          Xuất PDF
        </Button>
      </div>
      {subTabs}
      <Table
        className="materials-table"
        rowKey="key"
        loading={historyLoading}
        columns={columns}
        dataSource={historyTasks}
        size="middle"
        pagination={{ pageSize: 15 }}
        sticky={{ offsetHeader: 64 }}
        scroll={{ x: 1100 }}
        rowClassName={(r) => (r.has_overdue ? 'materials-row-overdue' : '')}
        expandable={{
          expandedRowRender: (task) =>
            renderTaskEquipment(task, { canEdit, onOpenCheckin }),
          rowExpandable: (r) => (r.items || []).length > 0,
        }}
        locale={{ emptyText }}
      />
    </>
  )
}

export default HistoryTab
