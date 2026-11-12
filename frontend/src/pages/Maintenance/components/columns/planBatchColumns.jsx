import { Space, Tag } from 'antd'
import dayjs from 'dayjs'
import { findCategoryForBuilding } from '../../utils'
import { StackCell, formatRange, siteSubline } from './cells'

/** Column defs — tab Đợt bảo trì */
export function createPlanBatchColumns({ isAllDotsBatchView, buildingsTree }) {
  const statusMap = {
    planned: { color: 'default', text: 'Chưa làm' },
    in_progress: { color: 'processing', text: 'Đang làm' },
    done: { color: 'success', text: 'Đã xong' },
  }
  const cols = []
  if (isAllDotsBatchView) {
    cols.push({
      title: 'Đợt',
      dataIndex: 'so_thu_tu_dot',
      key: 'so_thu_tu_dot',
      width: 80,
      sorter: (a, b) => (Number(a?.so_thu_tu_dot) || 0) - (Number(b?.so_thu_tu_dot) || 0),
      render: (dot) => (dot != null && dot !== '' ? `Đợt ${dot}` : '-'),
    })
  }
  cols.push(
    {
      // Gộp Danh mục + Khu vực vào dòng phụ (trước là 3 cột + STT)
      title: 'Công trình',
      dataIndex: 'building_name',
      key: 'building_name',
      width: 280,
      sorter: (a, b) => {
        const nameA = String(a?.building_name || '').toLowerCase()
        const nameB = String(b?.building_name || '').toLowerCase()
        return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
      },
      sortDirections: ['ascend', 'descend'],
      ...(isAllDotsBatchView ? {} : { defaultSortOrder: 'ascend' }),
      render: (text, record) => {
        let categoryName = record.category_name
        if (!categoryName && record.building_id && buildingsTree) {
          categoryName = findCategoryForBuilding(buildingsTree, record.building_id)?.name || null
        }
        return (
          <StackCell
            strong
            main={text}
            sub={siteSubline(record.zone_name, categoryName)}
            extra={
              record?.is_old_contract ? (
                <Tag
                  title={`HĐ ${dayjs(record.start_date_hd).format('DD/MM/YYYY')} – ${dayjs(record.end_date_hd).format('DD/MM/YYYY')} (đã gia hạn)`}
                >
                  HĐ cũ
                </Tag>
              ) : null
            }
          />
        )
      },
    },
    {
      title: 'Hệ thống',
      dataIndex: 'system_type_name',
      key: 'system_type_name',
      width: 160,
      ellipsis: true,
    },
    {
      // Gộp Ngày bắt đầu + Ngày kết thúc của đợt
      title: 'Thời gian đợt',
      dataIndex: 'ngay_bat_dau',
      key: 'ngay_bat_dau',
      width: 220,
      sorter: (a, b) => {
        if (!a.ngay_bat_dau && !b.ngay_bat_dau) return 0
        if (!a.ngay_bat_dau) return 1
        if (!b.ngay_bat_dau) return -1
        return dayjs(a.ngay_bat_dau).unix() - dayjs(b.ngay_bat_dau).unix()
      },
      sortDirections: ['ascend', 'descend'],
      ...(isAllDotsBatchView ? { defaultSortOrder: 'ascend' } : {}),
      render: (date, record) => formatRange(date, record.ngay_ket_thuc),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'trang_thai',
      key: 'trang_thai',
      width: 170,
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
