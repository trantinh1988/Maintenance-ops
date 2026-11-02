import { Space, Tag } from 'antd'
import {
  AppstoreOutlined,
  EnvironmentOutlined,
  HomeOutlined,
  ToolOutlined,
  CalendarOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { findCategoryForBuilding } from '../../utils'

/** Column defs — tab Đợt bảo trì */
export function createPlanBatchColumns({
  isAllDotsBatchView,
  buildingsTree,
  planPagination,
}) {
  const statusMap = {
    planned: { color: 'default', text: 'Chưa làm' },
    in_progress: { color: 'processing', text: 'Đang làm' },
    done: { color: 'success', text: 'Đã xong' },
  }
  const cols = [
    {
      title: 'STT',
      key: 'stt',
      width: 60,
      fixed: 'left',
      render: (_value, _record, index) => {
        const start = (planPagination.current - 1) * planPagination.pageSize
        return start + index + 1
      },
    },
  ]
  if (isAllDotsBatchView) {
    cols.push({
      title: 'Đợt',
      dataIndex: 'so_thu_tu_dot',
      key: 'so_thu_tu_dot',
      width: 90,
      sorter: (a, b) => (Number(a?.so_thu_tu_dot) || 0) - (Number(b?.so_thu_tu_dot) || 0),
      render: (dot) => (dot != null && dot !== '' ? `Đợt ${dot}` : '-'),
    })
  }
  cols.push(
    {
      title: 'Danh mục',
      dataIndex: 'category_name',
      key: 'category_name',
      width: 150,
      render: (text, record) => {
        let categoryName = text
        if (!categoryName && record.building_id && buildingsTree) {
          const category = findCategoryForBuilding(buildingsTree, record.building_id)
          categoryName = category?.name || null
        }
        return (
          <Space>
            <AppstoreOutlined style={{ color: '#722ed1' }} />
            <span>{categoryName || '-'}</span>
          </Space>
        )
      },
    },
    {
      title: 'Khu vực',
      dataIndex: 'zone_name',
      key: 'zone_name',
      width: 150,
      render: (text) => (
        <Space>
          <EnvironmentOutlined style={{ color: '#1677ff' }} />
          <span>{text || '-'}</span>
        </Space>
      ),
    },
    {
      title: 'Công trình',
      dataIndex: 'building_name',
      key: 'building_name',
      width: 200,
      sorter: (a, b) => {
        const nameA = String(a?.building_name || '').toLowerCase()
        const nameB = String(b?.building_name || '').toLowerCase()
        return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
      },
      sortDirections: ['ascend', 'descend'],
      ...(isAllDotsBatchView ? {} : { defaultSortOrder: 'ascend' }),
      render: (text, record) => (
        <Space>
          <HomeOutlined style={{ color: '#1677ff' }} />
          <span style={{ fontWeight: 500 }}>{text}</span>
          {record?.is_old_contract && (
            <Tag
              title={`HĐ ${dayjs(record.start_date_hd).format('DD/MM/YYYY')} – ${dayjs(record.end_date_hd).format('DD/MM/YYYY')} (đã gia hạn)`}
            >
              HĐ cũ
            </Tag>
          )}
        </Space>
      ),
    },
    {
      title: 'Hệ thống',
      dataIndex: 'system_type_name',
      key: 'system_type_name',
      width: 150,
      render: (text) => (
        <Space>
          <ToolOutlined style={{ color: '#722ed1' }} />
          <span>{text}</span>
        </Space>
      ),
    },
    {
      title: 'Ngày bắt đầu',
      dataIndex: 'ngay_bat_dau',
      key: 'ngay_bat_dau',
      width: 150,
      sorter: (a, b) => {
        if (!a.ngay_bat_dau && !b.ngay_bat_dau) return 0
        if (!a.ngay_bat_dau) return 1
        if (!b.ngay_bat_dau) return -1
        return dayjs(a.ngay_bat_dau).unix() - dayjs(b.ngay_bat_dau).unix()
      },
      sortDirections: ['ascend', 'descend'],
      ...(isAllDotsBatchView ? { defaultSortOrder: 'ascend' } : {}),
      render: (date) => {
        if (!date) return '-'
        return (
          <Space>
            <CalendarOutlined style={{ color: '#1677ff' }} />
            <span>{dayjs(date).format('DD/MM/YYYY')}</span>
          </Space>
        )
      },
    },
    {
      title: 'Ngày kết thúc',
      dataIndex: 'ngay_ket_thuc',
      key: 'ngay_ket_thuc',
      width: 150,
      render: (date) => {
        if (!date) return '-'
        return (
          <Space>
            <CalendarOutlined style={{ color: 'var(--app-text-secondary)' }} />
            <span>{dayjs(date).format('DD/MM/YYYY')}</span>
          </Space>
        )
      },
    },
    {
      title: 'Trạng thái',
      dataIndex: 'trang_thai',
      key: 'trang_thai',
      width: 200,
      render: (status, record) => {
        const currentStatus = status || 'planned'
        const statusInfo = statusMap[currentStatus] || { color: 'default', text: currentStatus }
        // Cùng luật với tab Quá hạn / Tổng quan: Ngày bắt đầu đợt là ngày đến hạn
        const today = dayjs().startOf('day')
        const start = record?.ngay_bat_dau ? dayjs(record.ngay_bat_dau).startOf('day') : null
        let window = null
        if (currentStatus === 'planned' && start?.isValid()) {
          const left = start.diff(today, 'day')
          if (left < 0) window = <Tag color="error">Quá {Math.abs(left)} ngày</Tag>
          else if (left <= 20) window = <Tag color="warning">Còn {left} ngày</Tag>
        }
        return (
          <Space size={4} wrap>
            <Tag color={statusInfo.color}>{statusInfo.text}</Tag>
            {window}
          </Space>
        )
      },
    }
  )
  return cols
}
