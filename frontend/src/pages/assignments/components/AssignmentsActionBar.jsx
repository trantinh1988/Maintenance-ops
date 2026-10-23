import { Button, Select } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import ModuleActionBar from '../../../components/incidentsRepairs/ModuleActionBar'
import { ExportMenu, FilterButton, ReloadButton } from '../../../components/ui'

/**
 * Thanh công cụ trang Điều phối — cùng bố cục Sự cố / Sửa chữa:
 * trái: Thêm phân công · giữa: Năm vận hành · phải: Bộ lọc, Làm mới, Xuất.
 */
const AssignmentsActionBar = ({
  isMaintenancePage,
  filterVisible,
  onToggleFilter,
  activeFilterCount = 0,
  onCreate,
  canCreate = true,
  onRefresh,
  activeOperatingYear,
  onOperatingYearChange,
  operatingYearsList,
  onPrint,
  onExportExcel,
  onExportPDF,
}) => {
  const currentYear = dayjs().year()
  const fromApi = Array.isArray(operatingYearsList) ? operatingYearsList : []
  const fallbackRange = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1, currentYear + 2]
  const yearOptions = [...new Set([currentYear, activeOperatingYear, ...fromApi, ...fallbackRange])]
    .filter((y) => Number.isInteger(y) && y >= 2000 && y <= 2100)
    .sort((a, b) => b - a)
    .map((y) => ({ label: String(y), value: y }))

  const yearSelect = (
    <Select
      value={activeOperatingYear}
      onChange={onOperatingYearChange}
      className="dispatch-modern-year-select"
      style={{ minWidth: 130 }}
      options={yearOptions}
    />
  )

  return (
    <ModuleActionBar
      left={
        canCreate && (
          <Button type="primary" icon={<PlusOutlined />} onClick={onCreate}>
            Thêm phân công
          </Button>
        )
      }
      center={
        isMaintenancePage && (
          <>
            <span className="ui-toolbar-count">Năm vận hành:</span>
            {yearSelect}
          </>
        )
      }
      right={
        <>
          {!isMaintenancePage && yearSelect}
          <FilterButton active={filterVisible} count={activeFilterCount} onClick={onToggleFilter} />
          <ReloadButton onClick={() => onRefresh?.()} />
          {isMaintenancePage && (
            <ExportMenu
              items={[
                { key: 'excel', label: 'Xuất Excel', onClick: onExportExcel },
                { key: 'pdf', label: 'Xuất PDF', onClick: onExportPDF },
                { key: 'print', label: 'In', onClick: onPrint },
              ]}
            />
          )}
        </>
      }
    />
  )
}

export default AssignmentsActionBar
