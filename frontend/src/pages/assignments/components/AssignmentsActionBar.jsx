import { Button, Select } from 'antd'
import {
  PlusOutlined,
  FilterOutlined,
  ReloadOutlined,
  PrinterOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'

const AssignmentsActionBar = ({
  isMaintenancePage,
  isIncidentPage,
  filterVisible,
  onToggleFilter,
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

  return (
    <div className={`dispatch-modern-actionbar page-action-bar${(isMaintenancePage || isIncidentPage) ? ' page-action-bar-with-year' : ''}`}>
      <div className="dispatch-modern-actionbar-section dispatch-modern-actionbar-left page-pill-toolbar page-pill-toolbar-left">
        {(isMaintenancePage || isIncidentPage) && canCreate && (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={onCreate}
            className="dispatch-modern-btn dispatch-modern-btn-primary page-pill-btn page-pill-btn-add btn-ripple"
          >
            Thêm phân công
          </Button>
        )}

        {(isMaintenancePage || isIncidentPage) ? null : (
          <Select
            value={activeOperatingYear}
            onChange={onOperatingYearChange}
            style={{ minWidth: 130 }}
            options={yearOptions}
          />
        )}

        <Button
          icon={<FilterOutlined />}
          onClick={onToggleFilter}
          className={`dispatch-modern-btn page-pill-btn equipment-tab-btn equipment-tab-btn-filter btn-ripple${filterVisible ? ' equipment-tab-btn-filter-active dispatch-modern-btn-active' : ''}`}
        >
          {filterVisible ? 'Đang lọc' : 'Bộ lọc'}
        </Button>

        <Button
          icon={<ReloadOutlined />}
          onClick={onRefresh}
          className="dispatch-modern-btn page-pill-btn page-pill-btn-reload btn-ripple"
        >
          Làm mới
        </Button>

        {!isMaintenancePage && !isIncidentPage && canCreate && (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={onCreate}
            className="dispatch-modern-btn dispatch-modern-btn-primary page-pill-btn page-pill-btn-add btn-ripple"
          >
            Thêm phân công
          </Button>
        )}
      </div>

      {(isMaintenancePage || isIncidentPage) && (
        <div className="dispatch-modern-actionbar-section dispatch-modern-actionbar-center page-pill-toolbar page-pill-toolbar-center">
          <span className="dispatch-modern-year-label">Năm vận hành</span>
          <Select
            value={activeOperatingYear}
            onChange={onOperatingYearChange}
            className="dispatch-modern-year-select"
            style={{ minWidth: 140 }}
            options={yearOptions}
          />
        </div>
      )}

      {(isMaintenancePage || isIncidentPage) && (
        <div className="dispatch-modern-actionbar-section dispatch-modern-actionbar-right page-pill-toolbar page-pill-toolbar-right">
          <Button
            className="dispatch-modern-btn dispatch-modern-btn-export page-pill-btn page-pill-btn-export btn-ripple"
            icon={<PrinterOutlined />}
            onClick={onPrint}
          >
            In
          </Button>
          <Button
            className="dispatch-modern-btn dispatch-modern-btn-export page-pill-btn page-pill-btn-export btn-ripple"
            icon={<FileExcelOutlined />}
            onClick={onExportExcel}
          >
            Xuất Excel
          </Button>
          <Button
            className="dispatch-modern-btn dispatch-modern-btn-export page-pill-btn page-pill-btn-export btn-ripple"
            icon={<FilePdfOutlined />}
            onClick={onExportPDF}
          >
            Xuất PDF
          </Button>
        </div>
      )}
    </div>
  )
}

export default AssignmentsActionBar
