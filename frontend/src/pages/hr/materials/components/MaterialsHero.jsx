import { Button, Dropdown } from 'antd'
import {
  AppstoreAddOutlined,
  DownOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  InboxOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import { useIsMobile } from '../../../../hooks/useIsMobile'

const MaterialsHero = ({ canCreate, onExportExcel, onExportPdf, onRefresh, onAddCategory, onAddAsset }) => {
  const isMobile = useIsMobile()

  const moreItems = [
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
      onClick: onExportPdf,
    },
    {
      key: 'refresh',
      icon: <ReloadOutlined />,
      label: 'Làm mới',
      onClick: onRefresh,
    },
    ...(canCreate
      ? [
          {
            key: 'category',
            icon: <AppstoreAddOutlined />,
            label: 'Thêm loại',
            onClick: onAddCategory,
          },
        ]
      : []),
  ]

  return (
    <div className="materials-hero">
      <div className="materials-hero-inner">
        <div>
          <h1 className="materials-hero-title">
            <InboxOutlined />
            Quản lý vật tư
          </h1>
          <p className="materials-hero-sub">
            Theo dõi kho thiết bị, xuất / trả theo công trình và cảnh báo quá hạn trả
          </p>
        </div>
        <div className="materials-hero-actions">
          {isMobile ? (
            <>
              <Dropdown menu={{ items: moreItems }} trigger={['click']} placement="bottomRight">
                <Button>
                  Thao tác <DownOutlined />
                </Button>
              </Dropdown>
              {canCreate && (
                <Button type="primary" icon={<PlusOutlined />} onClick={onAddAsset}>
                  Thêm thiết bị
                </Button>
              )}
            </>
          ) : (
            <>
              <Button icon={<FileExcelOutlined />} onClick={onExportExcel}>
                Xuất Excel
              </Button>
              <Button icon={<FilePdfOutlined />} onClick={onExportPdf}>
                Xuất PDF
              </Button>
              <Button icon={<ReloadOutlined />} onClick={onRefresh}>
                Làm mới
              </Button>
              {canCreate && (
                <>
                  <Button icon={<AppstoreAddOutlined />} onClick={onAddCategory}>
                    Thêm loại
                  </Button>
                  <Button type="primary" icon={<PlusOutlined />} onClick={onAddAsset}>
                    Thêm thiết bị
                  </Button>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default MaterialsHero
