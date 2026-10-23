import { Button, Dropdown } from 'antd'
import {
  AppstoreAddOutlined,
  DownOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import { useIsMobile } from '../../../../hooks/useIsMobile'
import { ExportMenu, PageToolbar, ReloadButton } from '../../../../components/ui'

/**
 * Thanh công cụ trang Vật tư (tiêu đề trang đã hiện ở header):
 * trái: Thêm thiết bị, Thêm loại · phải: Làm mới, Xuất.
 */
const MaterialsHero = ({ canCreate, onExportExcel, onExportPdf, onRefresh, onAddCategory, onAddAsset }) => {
  const isMobile = useIsMobile()

  if (isMobile) {
    const moreItems = [
      { key: 'excel', icon: <FileExcelOutlined />, label: 'Xuất Excel', onClick: onExportExcel },
      { key: 'pdf', icon: <FilePdfOutlined />, label: 'Xuất PDF', onClick: onExportPdf },
      { key: 'refresh', icon: <ReloadOutlined />, label: 'Làm mới', onClick: onRefresh },
      ...(canCreate ? [{ key: 'category', icon: <AppstoreAddOutlined />, label: 'Thêm loại', onClick: onAddCategory }] : []),
    ]
    return (
      <PageToolbar
        left={
          canCreate && (
            <Button type="primary" icon={<PlusOutlined />} onClick={onAddAsset}>
              Thêm thiết bị
            </Button>
          )
        }
        right={
          <Dropdown menu={{ items: moreItems }} trigger={['click']} placement="bottomRight">
            <Button>
              Thao tác <DownOutlined />
            </Button>
          </Dropdown>
        }
      />
    )
  }

  return (
    <PageToolbar
      left={
        canCreate && (
          <>
            <Button type="primary" icon={<PlusOutlined />} onClick={onAddAsset}>
              Thêm thiết bị
            </Button>
            <Button icon={<AppstoreAddOutlined />} onClick={onAddCategory}>
              Thêm loại
            </Button>
          </>
        )
      }
      right={
        <>
          <ReloadButton onClick={() => onRefresh?.()} />
          <ExportMenu
            items={[
              { key: 'excel', label: 'Xuất Excel', onClick: onExportExcel },
              { key: 'pdf', label: 'Xuất PDF', onClick: onExportPdf },
            ]}
          />
        </>
      }
    />
  )
}

export default MaterialsHero
