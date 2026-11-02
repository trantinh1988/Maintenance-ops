import { Button, Dropdown } from 'antd'
import {
  AppstoreAddOutlined,
  DownOutlined,
  ExportOutlined,
  ImportOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import { useIsMobile } from '../../../../hooks/useIsMobile'
import { ExportMenu, PageToolbar, ReloadButton } from '../../../../components/ui'

/**
 * Thanh công cụ trang Vật tư (tiêu đề trang đã hiện ở header).
 * Trái: hai việc hằng ngày của thủ kho — Xuất kho, Nhận trả — rồi Thêm thiết bị / loại.
 * Phải: Làm mới, Xuất (theo tab đang mở).
 * exportItems: [{ key, label, onClick }]
 */
const MaterialsHero = ({ canCreate, canEdit, onCheckout, onCheckin, onAddAsset, onAddCategory, onRefresh, exportItems }) => {
  const isMobile = useIsMobile()

  const addMenu = {
    items: [{ key: 'category', icon: <AppstoreAddOutlined />, label: 'Thêm loại vật tư', onClick: onAddCategory }],
  }

  if (isMobile) {
    const moreItems = [
      ...(canCreate
        ? [
            { key: 'asset', icon: <PlusOutlined />, label: 'Thêm thiết bị', onClick: onAddAsset },
            { key: 'category', icon: <AppstoreAddOutlined />, label: 'Thêm loại', onClick: onAddCategory },
          ]
        : []),
      ...exportItems.map((i) => ({ key: i.key, label: i.label, onClick: i.onClick })),
      { key: 'refresh', icon: <ReloadOutlined />, label: 'Làm mới', onClick: onRefresh },
    ]
    return (
      <PageToolbar
        left={
          canEdit && (
            <>
              <Button type="primary" icon={<ExportOutlined />} onClick={onCheckout}>
                Xuất kho
              </Button>
              <Button icon={<ImportOutlined />} onClick={onCheckin}>
                Nhận trả
              </Button>
            </>
          )
        }
        right={
          <Dropdown menu={{ items: moreItems }} trigger={['click']} placement="bottomRight">
            <Button>
              Thêm <DownOutlined />
            </Button>
          </Dropdown>
        }
      />
    )
  }

  return (
    <PageToolbar
      left={
        <>
          {canEdit && (
            <>
              <Button type="primary" icon={<ExportOutlined />} onClick={onCheckout}>
                Xuất kho
              </Button>
              <Button icon={<ImportOutlined />} onClick={onCheckin}>
                Nhận trả
              </Button>
            </>
          )}
          {canCreate && (
            <Dropdown.Button menu={addMenu} icon={<DownOutlined />} onClick={onAddAsset}>
              <PlusOutlined /> Thêm thiết bị
            </Dropdown.Button>
          )}
        </>
      }
      right={
        <>
          <ReloadButton onClick={() => onRefresh?.()} />
          <ExportMenu items={exportItems} />
        </>
      }
    />
  )
}

export default MaterialsHero
