import {
  HomeOutlined,
  SafetyCertificateOutlined,
  WarningOutlined,
  CloseCircleOutlined,
  ClockCircleOutlined,
} from '@ant-design/icons'
import { StatCards } from '../../components/ui'
import { KPI_FILTER_KEYS } from './constants'

/** Thẻ KPI bảo hành — bấm để lọc danh sách theo nhóm. */
const WarrantyStatCards = ({ counts, loading, kpiFilter, onKpiClick }) => (
  <StatCards
    loading={loading}
    activeKey={kpiFilter}
    onItemClick={onKpiClick}
    items={[
      { key: KPI_FILTER_KEYS.ALL, label: 'Tổng công trình', value: counts.total, tone: 'info', icon: <HomeOutlined /> },
      {
        key: KPI_FILTER_KEYS.IN_WARRANTY,
        label: 'Còn bảo hành',
        value: counts.inWarranty,
        tone: 'success',
        icon: <SafetyCertificateOutlined />,
      },
      {
        key: KPI_FILTER_KEYS.EXPIRING_SOON,
        label: 'Sắp hết (≤30 ngày)',
        value: counts.expiringSoon,
        tone: 'warning',
        icon: <WarningOutlined />,
      },
      {
        key: KPI_FILTER_KEYS.EXPIRED,
        label: 'Hết bảo hành',
        value: counts.expired,
        tone: 'danger',
        icon: <CloseCircleOutlined />,
      },
      {
        key: KPI_FILTER_KEYS.NOT_STARTED,
        label: 'Chưa hiệu lực',
        value: counts.notStarted,
        tone: 'neutral',
        icon: <ClockCircleOutlined />,
      },
    ]}
  />
)

export default WarrantyStatCards
