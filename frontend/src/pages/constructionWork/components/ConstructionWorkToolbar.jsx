import { Button, Dropdown } from 'antd'
import {
  PlusOutlined,
  ReloadOutlined,
  PrinterOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  AppstoreOutlined,
  UnorderedListOutlined,
  MoreOutlined,
} from '@ant-design/icons'
import ModuleActionBar from '../../../components/incidentsRepairs/ModuleActionBar'
import { ExportMenu, ReloadButton } from '../../../components/ui'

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
  // Năm vận hành chọn trong nút Thời gian của thanh lọc (FilterBar), không còn ô Năm ở đây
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
    ]

    return (
      <div className="cw-toolbar-mobile cw-compact-bar">
        <div className="cw-compact-bar__left">
          {canCreate && (
            <Button
              type="primary"
              size="small"
              icon={<PlusOutlined />}
              onClick={onAdd}
              aria-label="Thêm công việc thi công"
            />
          )}
        </div>
        <div className="cw-compact-bar__actions">
          <Dropdown menu={{ items: overflowItems }} trigger={['click']} placement="bottomRight">
            <Button type="text" size="small" icon={<MoreOutlined />} aria-label="Thêm tùy chọn" />
          </Dropdown>
        </div>
      </div>
    )
  }

  return (
    <ModuleActionBar
      left={
        canCreate && (
          <Button type="primary" icon={<PlusOutlined />} onClick={onAdd}>
            Thêm công việc thi công
          </Button>
        )
      }
      right={
        <>
          <ReloadButton onClick={() => onRefresh?.()} />
          <ExportMenu
            loading={exportLoading}
            items={[
              { key: 'excel', label: 'Xuất Excel', onClick: onExportExcel },
              { key: 'pdf', label: 'Xuất PDF', onClick: onExportPDF },
              { key: 'print', label: 'In', onClick: onPrint },
            ]}
          />
        </>
      }
    />
  )
}

export default ConstructionWorkToolbar
