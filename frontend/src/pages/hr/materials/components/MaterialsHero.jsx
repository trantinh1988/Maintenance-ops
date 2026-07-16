import { Button } from 'antd'
import {
  AppstoreAddOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  InboxOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons'

const MaterialsHero = ({ canCreate, onExportExcel, onExportPdf, onRefresh, onAddCategory, onAddAsset }) => (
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
      </div>
    </div>
  </div>
)

export default MaterialsHero
