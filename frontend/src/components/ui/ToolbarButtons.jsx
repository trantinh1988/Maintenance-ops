import { Badge, Button, Tooltip } from 'antd'
import { FilterOutlined, ReloadOutlined } from '@ant-design/icons'

/**
 * Nút bật/tắt khung bộ lọc — luôn hiện số điều kiện đang lọc, đổi màu khi khung đang mở.
 * iconOnly: dùng trên toolbar chật (mobile).
 */
export const FilterButton = ({ active = false, count = 0, onClick, iconOnly = false }) => (
  <Badge count={count} size="small" offset={[-4, 4]}>
    <Tooltip title={iconOnly ? 'Bộ lọc' : undefined}>
      <Button
        icon={<FilterOutlined />}
        type={active ? 'primary' : 'default'}
        ghost={active}
        onClick={onClick}
        aria-label="Bộ lọc"
        aria-pressed={active}
      >
        {iconOnly ? null : 'Bộ lọc'}
      </Button>
    </Tooltip>
  </Badge>
)

/** Nút làm mới dữ liệu — chỉ icon kèm tooltip, giống nhau ở mọi trang. */
export const ReloadButton = ({ onClick, loading = false, title = 'Làm mới', className }) => (
  <Tooltip title={title}>
    <Button icon={<ReloadOutlined />} onClick={onClick} loading={loading} aria-label={title} className={className} />
  </Tooltip>
)
