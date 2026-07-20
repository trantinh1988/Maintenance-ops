import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Button, Empty, Progress, Space, Spin, Tag, Tooltip } from 'antd'
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  DashboardOutlined,
  RightOutlined,
  ToolOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import api from '../../../utils/api'
import { OPERATING_YEAR_STORAGE_KEY } from '../../Maintenance/hooks'
import {
  buildFromBuildingsNavState,
  parseBuildingsSearchParams,
} from '../utils/urlSelection'

const statusMeta = {
  green: { color: '#52c41a', label: 'OK', icon: <CheckCircleOutlined /> },
  yellow: { color: '#faad14', label: 'Cảnh báo', icon: <WarningOutlined /> },
  red: { color: '#ff4d4f', label: 'Lỗi', icon: <CloseCircleOutlined /> },
}

const getSystemDisplayName = (system) =>
  system?.system_name || system?.name || system?.code || system?.system_code || 'Hệ thống'

const getSystemEquipmentCount = (system) => {
  const n = Number(system?.total_equipment)
  return Number.isFinite(n) ? n : 0
}

/**
 * Lightweight dashboard summary for the detail panel.
 * Uses the same API as BuildingDashboard; full page remains via CTA.
 */
const BuildingDashboardPreview = ({ buildingId, onOpenDashboard }) => {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [loading, setLoading] = useState(false)
  const [dashboard, setDashboard] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!buildingId) {
      setDashboard(null)
      setError(null)
      return undefined
    }

    let cancelled = false

    const load = async () => {
      setLoading(true)
      setError(null)
      try {
        const params = { cache_ttl: 300 }
        try {
          const operatingYear = parseInt(
            localStorage.getItem(OPERATING_YEAR_STORAGE_KEY),
            10
          )
          if (Number.isFinite(operatingYear)) {
            params.operating_year = operatingYear
          }
        } catch {
          // ignore localStorage errors
        }

        const response = await api.get(`/buildings/${buildingId}/dashboard`, { params })
        if (!cancelled) {
          setDashboard(response?.data || null)
        }
      } catch (err) {
        console.error('Error loading dashboard preview:', err)
        if (!cancelled) {
          setDashboard(null)
          setError('Không tải được tóm tắt dashboard')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [buildingId])

  const handleOpenSystem = (systemTypeId) => {
    if (!buildingId || systemTypeId == null) return
    const parsed = parseBuildingsSearchParams(searchParams)
    navigate(`/buildings/${buildingId}/systems/${systemTypeId}`, {
      state: buildFromBuildingsNavState({
        filters: { ...parsed.filters, building: Number(buildingId) || buildingId },
        detailOpen: true,
      }),
    })
  }

  if (loading) {
    return (
      <div className="buildings-dash-preview buildings-dash-preview--loading">
        <Spin size="small" tip="Đang tải tóm tắt..." />
      </div>
    )
  }

  if (error || !dashboard) {
    return (
      <div className="buildings-dash-preview">
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={error || 'Chưa có dữ liệu dashboard'}
        >
          {onOpenDashboard && (
            <Button size="small" icon={<DashboardOutlined />} onClick={onOpenDashboard}>
              Mở Dashboard
            </Button>
          )}
        </Empty>
      </div>
    )
  }

  const systems = Array.isArray(dashboard.systems) ? dashboard.systems : []
  const ok = systems.filter((s) => s.status_color === 'green').length
  const warn = systems.filter((s) => s.status_color === 'yellow').length
  const bad = systems.filter((s) => s.status_color === 'red').length
  const health = systems.length > 0 ? Math.round((ok / systems.length) * 100) : 0

  return (
    <div className="buildings-dash-preview">
      <div className="buildings-dash-preview__head">
        <Space>
          <ToolOutlined />
          <span className="buildings-dash-preview__title">Tóm tắt vận hành</span>
        </Space>
        {onOpenDashboard && (
          <Button
            type="link"
            size="small"
            icon={<DashboardOutlined />}
            onClick={onOpenDashboard}
          >
            Xem đầy đủ
          </Button>
        )}
      </div>

      <div className="buildings-dash-preview__health">
        <Progress
          type="circle"
          percent={health}
          width={72}
          strokeColor={health >= 80 ? '#52c41a' : health >= 50 ? '#faad14' : '#ff4d4f'}
          format={(p) => `${p}%`}
        />
        <div className="buildings-dash-preview__stats">
          <div>
            <span className="buildings-dash-preview__stat-label">Hệ thống</span>
            <strong>{systems.length}</strong>
          </div>
          <div>
            <span className="buildings-dash-preview__stat-label">Thiết bị</span>
            <strong>{dashboard.total_equipment ?? '-'}</strong>
          </div>
          <div className="buildings-dash-preview__pills">
            <Tag color="success">OK {ok}</Tag>
            <Tag color="warning">CB {warn}</Tag>
            <Tag color="error">Lỗi {bad}</Tag>
          </div>
        </div>
      </div>

      {systems.length > 0 && (
        <ul className="buildings-dash-preview__systems">
          {systems.slice(0, 6).map((system) => {
            const meta = statusMeta[system.status_color] || statusMeta.green
            const name = getSystemDisplayName(system)
            const equipmentCount = getSystemEquipmentCount(system)
            const systemTypeId = system.system_type_id ?? system.id
            const canOpen = systemTypeId != null

            return (
              <li key={systemTypeId || system.system_code || name}>
                <button
                  type="button"
                  className="buildings-dash-preview__sys-link"
                  disabled={!canOpen}
                  onClick={() => handleOpenSystem(systemTypeId)}
                  title={canOpen ? `Mở dashboard hệ thống ${name}` : name}
                >
                  <Tooltip title={meta.label}>
                    <span
                      className="buildings-dash-preview__sys-icon"
                      style={{ color: meta.color }}
                    >
                      {meta.icon}
                    </span>
                  </Tooltip>
                  <span className="buildings-dash-preview__sys-name">{name}</span>
                  <Tag
                    color={
                      system.status_color === 'green'
                        ? 'success'
                        : system.status_color === 'yellow'
                          ? 'warning'
                          : 'error'
                    }
                    className="buildings-dash-preview__sys-count"
                  >
                    {equipmentCount} TB
                  </Tag>
                  {canOpen && (
                    <RightOutlined className="buildings-dash-preview__sys-arrow" />
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {systems.length > 6 && (
        <div className="buildings-dash-preview__more">
          +{systems.length - 6} hệ thống khác — xem trên Dashboard
        </div>
      )}
    </div>
  )
}

export default BuildingDashboardPreview
