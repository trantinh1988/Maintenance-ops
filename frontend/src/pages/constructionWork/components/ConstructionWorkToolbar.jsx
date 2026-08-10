import { Button, Dropdown, Select } from 'antd'
import {
  PlusOutlined,
  ReloadOutlined,
  PrinterOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  AppstoreOutlined,
  UnorderedListOutlined,
  MoreOutlined,
  SearchOutlined,
  CloseOutlined,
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
  showSearch = false,
  onToggleSearch,
  searchActive = false,
}) => {
  const currentYear = dayjs().year()
  const fromApi = Array.isArray(operatingYearsList) ? operatingYearsList : []
  const fallbackRange = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1, currentYear + 2]
  const yearOptions = [...new Set([currentYear, activeOperatingYear, ...fromApi, ...fallbackRange])]
    .filter((y) => Number.isInteger(y) && y >= 2000 && y <= 2100)
    .sort((a, b) => b - a)
    .map((y) => ({ label: String(y), value: y }))

  if (isMobile) {
    const overflowItems = [
      {
        key: 'refresh',
        icon: <ReloadOutlined />,
        label: 'Làm mới',
        onClick: onRefresh,
      },
      {
        key: 'view',
        icon: mobileListView ? <AppstoreOutlined /> : <UnorderedListOutlined />,
        label: mobileListView ? 'Dạng thẻ' : 'Dạng danh sách',
        onClick: onToggleMobileListView,
      },
      {
        key: 'print',
        icon: <PrinterOutlined />,
        label: 'In',
        onClick: onPrint,
      },
      {
        key: 'excel',
        icon: <FileExcelOutlined />,
        label: 'Xuất Excel',
        onClick: onExportExcel,
      },
      {
        key: 'pdf',
        icon: <FilePdfOutlined />,
        label: 'Xuất PDF',
        onClick: onExportPDF,
      },
      ...(canCreate
        ? [{
            key: 'add',
            icon: <PlusOutlined />,
            label: 'Thêm công việc thi công',
            onClick: onAdd,
          }]
        : []),
    ]

    return (
      <div className="cw-toolbar-mobile cw-compact-bar">
        <div className="cw-compact-bar__left">
          <Select
            value={activeOperatingYear}
            onChange={onOperatingYearChange}
            style={{ width: 84 }}
            size="small"
            options={yearOptions}
            popupMatchSelectWidth={false}
          />
        </div>
        <div className="cw-compact-bar__actions">
          <Button
            type="text"
            size="small"
            className={showSearch || searchActive ? 'is-active' : undefined}
            icon={showSearch ? <CloseOutlined /> : <SearchOutlined />}
            onClick={onToggleSearch}
            aria-label="Tìm kiếm / bộ lọc"
          />
          <Dropdown menu={{ items: overflowItems }} trigger={['click']} placement="bottomRight">
            <Button type="text" size="small" icon={<MoreOutlined />} aria-label="Thêm tùy chọn" />
          </Dropdown>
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
