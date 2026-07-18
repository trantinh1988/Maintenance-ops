import { Button, Select, Tooltip } from 'antd'
import {
  PlusOutlined,
  ReloadOutlined,
  PrinterOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  AppstoreOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'

const ConstructionWorkToolbar = ({
  onAdd,
  onRefresh,
  onPrint,
  onExportExcel,
  onExportPDF,
  exportLoading,
  activeOperatingYear,
  onOperatingYearChange,
  operatingYearsList,
  canCreate = true,
  isMobile = false,
  mobileListView = true,
  onToggleMobileListView,
}) => {
  const currentYear = dayjs().year()
  const fromApi = Array.isArray(operatingYearsList) ? operatingYearsList : []
  const fallbackRange = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1, currentYear + 2]
  const yearOptions = [...new Set([currentYear, activeOperatingYear, ...fromApi, ...fallbackRange])]
    .filter((y) => Number.isInteger(y) && y >= 2000 && y <= 2100)
    .sort((a, b) => b - a)
    .map((y) => ({ label: String(y), value: y }))

  if (isMobile) {
    return (
      <div className="cw-toolbar-mobile">
        <div className="cw-toolbar-mobile-left">
          <Select
            value={activeOperatingYear}
            onChange={onOperatingYearChange}
            style={{ width: 88 }}
            size="small"
            options={yearOptions}
          />
          <Tooltip title={mobileListView ? 'Chuyển dạng thẻ' : 'Chuyển dạng danh sách'}>
            <Button
              size="small"
              type="text"
              icon={mobileListView ? <AppstoreOutlined /> : <UnorderedListOutlined />}
              onClick={onToggleMobileListView}
            />
          </Tooltip>
          <Tooltip title="Làm mới">
            <Button size="small" type="text" icon={<ReloadOutlined />} onClick={onRefresh} />
          </Tooltip>
        </div>
        <div className="cw-toolbar-mobile-right">
          <Tooltip title="Xuất Excel">
            <Button
              size="small"
              type="text"
              icon={<FileExcelOutlined />}
              onClick={onExportExcel}
              loading={exportLoading}
            />
          </Tooltip>
          <Tooltip title="Xuất PDF">
            <Button
              size="small"
              type="text"
              icon={<FilePdfOutlined />}
              onClick={onExportPDF}
              loading={exportLoading}
            />
          </Tooltip>
        </div>
      </div>
    )
  }

  return (
    <div className="page-action-bar page-action-bar-with-year">
      <div className="page-pill-toolbar page-pill-toolbar-left">
        {canCreate && (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={onAdd}
            className="page-pill-btn page-pill-btn-add btn-ripple"
          >
            Thêm công việc thi công
          </Button>
        )}
        <Button
          icon={<ReloadOutlined />}
          onClick={onRefresh}
          className="page-pill-btn page-pill-btn-reload btn-ripple"
        >
          Làm mới
        </Button>
      </div>
      <div className="page-pill-toolbar page-pill-toolbar-center">
        <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>Năm:</span>
        <Select
          value={activeOperatingYear}
          onChange={onOperatingYearChange}
          style={{ minWidth: 130 }}
          options={yearOptions}
        />
      </div>
      <div className="page-pill-toolbar page-pill-toolbar-right">
        <Button
          className="page-pill-btn page-pill-btn-export btn-ripple"
          icon={<PrinterOutlined />}
          onClick={onPrint}
        >
          In
        </Button>
        <Button
          className="page-pill-btn page-pill-btn-export btn-ripple"
          icon={<FileExcelOutlined />}
          onClick={onExportExcel}
          loading={exportLoading}
        >
          Xuất Excel
        </Button>
        <Button
          className="page-pill-btn page-pill-btn-export btn-ripple"
          icon={<FilePdfOutlined />}
          onClick={onExportPDF}
          loading={exportLoading}
        >
          Xuất PDF
        </Button>
      </div>
    </div>
  )
}

export default ConstructionWorkToolbar
