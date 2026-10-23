import { Button, Dropdown, Space } from 'antd'
import { DownOutlined, EnvironmentOutlined, FolderOutlined, HomeOutlined, PlusOutlined } from '@ant-design/icons'
import { NODE_TYPE_COLOR } from '../../../theme'

const TYPES = {
  category: { label: 'Danh mục', icon: <FolderOutlined style={{ color: NODE_TYPE_COLOR.category }} /> },
  zone: { label: 'Khu vực', icon: <EnvironmentOutlined style={{ color: NODE_TYPE_COLOR.zone }} /> },
  building: { label: 'Công trình', icon: <HomeOutlined style={{ color: NODE_TYPE_COLOR.building }} /> },
}

/**
 * Nút thêm theo ngữ cảnh: nút chính gợi ý cấp con của nút đang chọn trên cây
 * (đang chọn khu vực → thêm công trình vào khu vực đó; đang chọn danh mục → thêm khu vực),
 * các loại còn lại nằm trong menu ▾.
 */
const QuickAddButtons = ({ canCreate, onShowModal, selectedCategory = null, selectedZone = null }) => {
  if (!canCreate) return null

  // Gợi ý chính + cấp cha điền sẵn vào form
  const primary = selectedZone
    ? { type: 'building', parent: selectedZone, hint: selectedZone.name }
    : selectedCategory
      ? { type: 'zone', parent: selectedCategory, hint: selectedCategory.name }
      : { type: 'building', parent: null, hint: null }

  const parentFor = (type) => {
    if (type === 'building') return selectedZone || null
    if (type === 'zone') return selectedCategory || null
    return null
  }

  const others = ['category', 'zone', 'building'].filter((t) => t !== primary.type)

  return (
    <Space.Compact>
      <Button
        type="primary"
        icon={<PlusOutlined />}
        onClick={() => onShowModal(primary.type, primary.parent || undefined)}
        title={primary.hint ? `Thêm ${TYPES[primary.type].label.toLowerCase()} vào "${primary.hint}"` : undefined}
      >
        Thêm {TYPES[primary.type].label.toLowerCase()}
      </Button>
      <Dropdown
        trigger={['click']}
        placement="bottomRight"
        menu={{
          items: others.map((t) => ({ key: t, icon: TYPES[t].icon, label: `Thêm ${TYPES[t].label.toLowerCase()}` })),
          onClick: ({ key }) => onShowModal(key, parentFor(key) || undefined),
        }}
      >
        <Button type="primary" icon={<DownOutlined />} aria-label="Thêm loại khác" />
      </Dropdown>
    </Space.Compact>
  )
}

export default QuickAddButtons
