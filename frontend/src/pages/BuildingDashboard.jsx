import { useEffect, useRef, useState } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import {
  Card,
  Row,
  Col,
  Tag,
  Button,
  Select,
  message,
  Spin,
  Empty,
  Progress,
  Divider,
} from 'antd'
import {
  EyeOutlined,
  CheckCircleOutlined,
  WarningOutlined,
  CloseCircleOutlined,
  CalendarOutlined,
  ToolOutlined,
  FireOutlined,
  BellOutlined,
  VideoCameraOutlined,
  SoundOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import { OPERATING_YEAR_STORAGE_KEY } from './Maintenance/hooks'
import { loadSelection } from './buildings/utils/selectionStorage'
import { resolveBuildingsReturnLocation } from './buildings/utils/urlSelection'
import BuildingsPageShell from './buildings/components/BuildingsPageShell'
import DrilldownToolbar from './buildings/components/DrilldownToolbar'
import StatsChips from './buildings/components/StatsChips'
import './buildings/buildings.css'

const BuildingDashboard = () => {
  const { buildingId } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [loading, setLoading] = useState(false)
  const [dashboard, setDashboard] = useState(null)
  const [buildings, setBuildings] = useState([])
  const [selectedZone, setSelectedZone] = useState(null)
  const [zones, setZones] = useState([])
  const zonesCacheRef = useRef({ fetchedAt: 0, data: [] })
  const buildingsCacheRef = useRef({})
  const dashboardCacheRef = useRef({})
  const zonesInflightRef = useRef(null)
  const buildingsInflightRef = useRef({})
  const dashboardInflightRef = useRef({})

  useEffect(() => {
    if (buildingId) {
      fetchDashboard()
    }
    const deferTimer = setTimeout(() => {
      fetchZones()
    }, 150)
    return () => clearTimeout(deferTimer)
  }, [buildingId])

  // Lọc theo logic: Khu vực -> Công trình. Khi đổi khu vực thì gọi lại API công trình theo parent (zone).
  useEffect(() => {
    fetchBuildings(selectedZone)
  }, [selectedZone])

  const fetchBuildings = async (zoneId) => {
    const cacheKey = zoneId && zoneId !== 'all' ? String(zoneId) : 'all'
    const now = Date.now()
    const ttlMs = 10 * 60 * 1000
    const cached = buildingsCacheRef.current[cacheKey]
    if (cached?.data?.length && now - (cached.fetchedAt || 0) < ttlMs) {
      setBuildings(cached.data)
      return cached.data
    }
    if (buildingsInflightRef.current[cacheKey]) return buildingsInflightRef.current[cacheKey]

    try {
      const params = { building_type: 'building' }
      if (zoneId && zoneId !== 'all') {
        params.parent = zoneId
      }
      const promise = api.get('/buildings', { params: { ...params, cache_ttl: 300 } }).then((response) => {
        const list = getResponseData(response) || []
        const sorted = (Array.isArray(list) ? list : []).slice().sort((a, b) => (a.id || 0) - (b.id || 0))
        buildingsCacheRef.current[cacheKey] = { fetchedAt: Date.now(), data: sorted }
        setBuildings(sorted)
        return sorted
      })
      buildingsInflightRef.current[cacheKey] = promise
      return await promise
    } catch (error) {
      console.error('Error fetching buildings:', error)
      setBuildings([])
      return []
    } finally {
      delete buildingsInflightRef.current[cacheKey]
    }
  }

  const fetchZones = async () => {
    const now = Date.now()
    const ttlMs = 10 * 60 * 1000
    const cached = zonesCacheRef.current
    if (cached?.data?.length && now - (cached.fetchedAt || 0) < ttlMs) {
      setZones(cached.data)
      return cached.data
    }
    if (zonesInflightRef.current) return zonesInflightRef.current

    try {
      const promise = api.get('/buildings', {
        params: { building_type: 'zone', cache_ttl: 300 }
      }).then((response) => {
        const list = getResponseData(response) || []
        const normalized = (Array.isArray(list) ? list : []).slice().sort((a, b) => (a.id || 0) - (b.id || 0))
        zonesCacheRef.current = { fetchedAt: Date.now(), data: normalized }
        setZones(normalized)
        return normalized
      })
      zonesInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching zones:', error)
      setZones([])
      return []
    } finally {
      zonesInflightRef.current = null
    }
  }

  const fetchDashboard = async () => {
    const cacheKey = `${buildingId ?? 'none'}:${(function getCurrentYear() { try { const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10); return Number.isFinite(v) ? v : 'all' } catch (_) { return 'all' } })()}`

    try {
      setLoading(true)
      const params = { cache_ttl: 300 }
      try {
        const operatingYear = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
        if (Number.isFinite(operatingYear)) {
          params.operating_year = operatingYear
        }
      } catch (_) {}

      const now = Date.now()
      const cached = dashboardCacheRef.current[cacheKey]
      if (cached?.data && now - (cached.fetchedAt || 0) < 10 * 60 * 1000) {
        setDashboard(cached.data)
        return cached.data
      }
      if (dashboardInflightRef.current[cacheKey]) {
        return dashboardInflightRef.current[cacheKey]
      }

      const promise = api.get(`/buildings/${buildingId}/dashboard`, { params }).then((response) => {
        const data = response.data
        dashboardCacheRef.current[cacheKey] = { fetchedAt: Date.now(), data }
        setDashboard(data)
        return data
      })

      dashboardInflightRef.current[cacheKey] = promise
      return await promise
    } catch (error) {
      message.error('Lỗi khi tải dashboard')
      console.error(error)
    } finally {
      setLoading(false)
      delete dashboardInflightRef.current[cacheKey]
    }
  }

  const getSystemIcon = (systemCode) => {
    const icons = {
      camera: <VideoCameraOutlined />,
      alarm: <BellOutlined />,
      fire_alarm: <FireOutlined />,
      audio: <SoundOutlined />,
    }
    return icons[systemCode] || <ToolOutlined />
  }

  const getStatusColor = (statusColor) => {
    const colors = {
      green: '#52c41a',
      yellow: '#faad14',
      red: '#ff4d4f',
    }
    return colors[statusColor] || '#d9d9d9'
  }

  const getStatusIcon = (status) => {
    const icons = {
      ok: <CheckCircleOutlined style={{ color: '#52c41a', fontSize: 20 }} />,
      warning: <WarningOutlined style={{ color: '#faad14', fontSize: 20 }} />,
      overdue: <CloseCircleOutlined style={{ color: '#ff4d4f', fontSize: 20 }} />,
      error: <CloseCircleOutlined style={{ color: '#ff4d4f', fontSize: 20 }} />,
    }
    return icons[status] || null
  }

  const getStatusText = (status) => {
    const texts = {
      ok: 'OK',
      warning: 'Cảnh báo',
      overdue: 'Quá hạn',
      error: 'Có lỗi',
    }
    return texts[status] || status
  }

  const formatDate = (dateStr) => {
    if (!dateStr) return 'Chưa có'
    const date = new Date(dateStr)
    return date.toLocaleDateString('vi-VN')
  }

  const calculateDaysUntil = (dateStr) => {
    if (!dateStr) return null
    const date = new Date(dateStr)
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    date.setHours(0, 0, 0, 0)
    const diffTime = date - today
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24))
    return diffDays
  }

  const handleBackToBuildings = () => {
    const returnTo = resolveBuildingsReturnLocation(location.state, loadSelection())
    navigate(returnTo)
  }

  const handleViewDetails = (systemTypeId) => {
    navigate(`/buildings/${buildingId}/systems/${systemTypeId}`, {
      state: location.state,
    })
  }

  const handleBuildingChange = (value) => {
    navigate(`/buildings/${value}/dashboard`, { state: location.state })
  }

  const handleZoneChange = (value) => {
    const nextZone = value ?? null
    setSelectedZone(nextZone)
    // Logic Khu vực -> Công trình: khi đổi khu vực, nếu công trình hiện tại không thuộc khu vực mới thì chuyển sang công trình đầu tiên của khu vực (sau khi fetch xong sẽ có trong buildings)
  }

  // Khi đã chọn khu vực và danh sách công trình load xong: nếu công trình đang xem không nằm trong list
  // (không thuộc khu vực này) thì chuyển sang công trình đầu tiên (ID nhỏ nhất = lâu đời nhất, có dữ liệu nhất).
  // Lưu ý: buildings đã được sort theo ID tăng dần trong fetchBuildings() nên [0] luôn là ID nhỏ nhất.
  useEffect(() => {
    if (!selectedZone || selectedZone === 'all' || !buildings.length) return
    const currentId = buildingId ? parseInt(buildingId, 10) : null
    if (!currentId) return
    const isInList = buildings.some((b) => b.id === currentId)
    if (!isInList) {
      // Chọn công trình có ID nhỏ nhất (lâu đời nhất, ít nhất đã có dữ liệu cơ bản)
      const fallback = buildings.reduce((min, b) => (!min || (b.id || 0) < (min.id || 0) ? b : min), null)
      if (fallback) {
        navigate(`/buildings/${fallback.id}/dashboard`, { state: location.state })
      }
    }
  }, [selectedZone, buildings, buildingId, navigate, location.state])

  // Danh sách công trình hiển thị = từ API đã lọc theo parent (Khu vực) nên dùng trực tiếp
  const filteredBuildings = buildings

  // Tính toán thống kê tổng quan
  const getOverallStats = () => {
    if (!dashboard) return null
    const totalSystems = dashboard.systems.length
    const okSystems = dashboard.systems.filter((s) => s.status_color === 'green').length
    const warningSystems = dashboard.systems.filter((s) => s.status_color === 'yellow').length
    const errorSystems = dashboard.systems.filter((s) => s.status_color === 'red').length
    const healthPercentage = totalSystems > 0 ? Math.round((okSystems / totalSystems) * 100) : 0

    return {
      totalSystems,
      okSystems,
      warningSystems,
      errorSystems,
      healthPercentage,
    }
  }

  const stats = getOverallStats()
  const cardColors = [
    { bg: '#e6f7ff', border: '#1677ff', icon: '#1677ff' },
    { bg: '#fff7e6', border: '#fa8c16', icon: '#fa8c16' },
    { bg: '#f6ffed', border: '#52c41a', icon: '#52c41a' },
    { bg: '#fff0f6', border: '#eb2f96', icon: '#eb2f96' },
    { bg: '#f0f5ff', border: '#2f54eb', icon: '#2f54eb' },
    { bg: '#fffbe6', border: '#fadb14', icon: '#d4b106' },
  ]

  const kpiItems = dashboard
    ? [
        {
          key: 'systems',
          value: stats?.totalSystems || 0,
          label: 'Hệ thống',
          color: '#1677ff',
          icon: <ToolOutlined />,
        },
        {
          key: 'equipment',
          value: dashboard.total_equipment ?? 0,
          label: 'Thiết bị',
          color: '#52c41a',
          icon: <CheckCircleOutlined />,
        },
        {
          key: 'warnings',
          value: stats?.warningSystems || 0,
          label: 'Cảnh báo',
          color: '#faad14',
          icon: <WarningOutlined />,
        },
        {
          key: 'health',
          value: stats?.healthPercentage || 0,
          label: 'Hoạt động tốt',
          color: '#722ed1',
          icon: <CheckCircleOutlined />,
          suffix: '%',
        },
      ]
    : []

  const toolbarActions = (
    <>
      {zones.length > 0 && (
        <Select
          size="small"
          style={{ width: 180 }}
          placeholder="Chọn Khu vực"
          value={selectedZone ?? undefined}
          onChange={handleZoneChange}
          allowClear
        >
          <Select.Option value="all">Tất cả khu vực</Select.Option>
          {zones.map((zone) => (
            <Select.Option key={zone.id} value={zone.id}>
              {zone.name}
            </Select.Option>
          ))}
        </Select>
      )}
      <Select
        size="small"
        style={{ width: 220 }}
        placeholder="Chọn siêu thị khác"
        value={buildingId ? parseInt(buildingId, 10) : undefined}
        onChange={handleBuildingChange}
        showSearch
        filterOption={(input, option) =>
          (option?.label ?? option?.children ?? '')
            .toString()
            .toLowerCase()
            .includes(input.toLowerCase())
        }
        options={filteredBuildings.map((building) => ({
          value: building.id,
          label: building.name,
        }))}
      />
    </>
  )

  return (
    <BuildingsPageShell>
      <DrilldownToolbar
        backLabel="Quay lại"
        onBack={handleBackToBuildings}
        breadcrumb={[
          { label: 'Công trình bảo trì', onClick: handleBackToBuildings },
          { label: dashboard?.building_name || 'Dashboard công trình' },
        ]}
        title={dashboard ? `Dashboard: ${dashboard.building_name}` : 'Dashboard công trình'}
        subtitle={
          dashboard?.building_address ? (
            <>
              <CalendarOutlined />
              {dashboard.building_address}
            </>
          ) : null
        }
        actions={toolbarActions}
      />

      {loading ? (
        <div className="buildings-drilldown__empty">
          <Spin size="large" />
        </div>
      ) : !dashboard ? (
        <div className="buildings-drilldown__empty">
          <Empty description="Không tìm thấy dữ liệu" />
        </div>
      ) : (
        <div className="buildings-drilldown__body">
          <div className="buildings-drilldown__stats-row">
            <StatsChips items={kpiItems} aria-label="Thống kê dashboard công trình" />
            <Progress
              className="buildings-drilldown__health"
              percent={stats?.healthPercentage || 0}
              strokeColor={{
                '0%': '#722ed1',
                '100%': '#52c41a',
              }}
              showInfo={false}
              size="small"
            />
          </div>

          <div className="buildings-drilldown__section">
            <h2 className="buildings-drilldown__section-title">Hệ thống kỹ thuật</h2>
            {dashboard.systems && dashboard.systems.length > 0 ? (
              <Row gutter={[16, 16]}>
                {dashboard.systems.map((system, index) => {
                  const daysUntil = system.next_maintenance_date
                    ? calculateDaysUntil(system.next_maintenance_date)
                    : null
                  const equipmentHealthPercent =
                    system.total_equipment > 0
                      ? Math.round((system.active_equipment / system.total_equipment) * 100)
                      : 0
                  const cardColor = cardColors[index % cardColors.length]

                  return (
                    <Col xs={24} sm={12} md={8} lg={6} key={system.system_type_id}>
                      <Card
                        hoverable
                        className="buildings-system-card"
                        style={{
                          background: cardColor.bg,
                          borderLeft: `4px solid ${cardColor.border}`,
                        }}
                        onClick={() => handleViewDetails(system.system_type_id)}
                        actions={[
                          <Button
                            type="link"
                            icon={<EyeOutlined />}
                            onClick={(e) => {
                              e.stopPropagation()
                              handleViewDetails(system.system_type_id)
                            }}
                          >
                            Chi tiết
                          </Button>,
                        ]}
                      >
                        <div className="buildings-system-card__top">
                          <div className="buildings-system-card__icon" style={{ color: cardColor.icon }}>
                            {getSystemIcon(system.system_code)}
                          </div>
                          <h3 className="buildings-system-card__name">{system.system_name}</h3>
                        </div>

                        <Divider style={{ margin: '12px 0' }} />

                        <Row gutter={[8, 10]} style={{ flex: 1 }}>
                          <Col span={24}>
                            <div className="buildings-system-card__stat-block">
                              <div
                                className="buildings-system-card__stat-value"
                                style={{ color: cardColor.icon }}
                              >
                                {system.total_equipment || 0}
                              </div>
                              <div className="buildings-system-card__stat-label">
                                Tổng thiết bị {system.system_name}
                              </div>
                            </div>
                            <Progress
                              percent={equipmentHealthPercent}
                              strokeColor={system.error_equipment > 0 ? '#ff4d4f' : cardColor.icon}
                              showInfo={false}
                              size="small"
                            />
                          </Col>
                          <Col span={system.error_equipment > 0 ? 8 : 12}>
                            <div className="buildings-system-card__mini" style={{ background: 'rgba(82, 196, 26, 0.08)' }}>
                              <div className="buildings-system-card__mini-value" style={{ color: '#52c41a' }}>
                                {system.active_equipment}
                              </div>
                              <div className="buildings-system-card__mini-label">Hoạt động</div>
                            </div>
                          </Col>
                          {system.error_equipment > 0 && (
                            <Col span={8}>
                              <div className="buildings-system-card__mini" style={{ background: 'rgba(255, 77, 79, 0.08)' }}>
                                <div className="buildings-system-card__mini-value" style={{ color: '#ff4d4f' }}>
                                  {system.error_equipment}
                                </div>
                                <div className="buildings-system-card__mini-label">Lỗi</div>
                              </div>
                            </Col>
                          )}
                          <Col span={system.error_equipment > 0 ? 8 : 12}>
                            <div
                              className="buildings-system-card__mini"
                              style={{
                                display: 'flex',
                                justifyContent: 'center',
                                alignItems: 'center',
                                gap: 6,
                                minHeight: '100%',
                              }}
                            >
                              {getStatusIcon(system.maintenance_status)}
                              <Tag
                                color={
                                  system.status_color === 'green'
                                    ? 'success'
                                    : system.status_color === 'yellow'
                                      ? 'warning'
                                      : 'error'
                                }
                                style={{ fontSize: 12, fontWeight: 600, margin: 0 }}
                              >
                                {getStatusText(system.maintenance_status)}
                              </Tag>
                            </div>
                          </Col>
                        </Row>

                        {system.maintenance_cycle_months && (
                          <>
                            <Divider style={{ margin: '12px 0' }} />
                            <div className="buildings-system-card__meta">
                              <div className="buildings-system-card__meta-row">
                                <strong>Chu kỳ:</strong> {system.maintenance_cycle_months} tháng
                              </div>
                              <div className="buildings-system-card__meta-row">
                                <strong>Gần nhất:</strong> {formatDate(system.last_maintenance_date)}
                              </div>
                              <div className="buildings-system-card__meta-row">
                                <strong>Kế tiếp:</strong>{' '}
                                <span style={{ color: getStatusColor(system.status_color), fontWeight: 600 }}>
                                  {formatDate(system.next_maintenance_date)}
                                </span>
                                {daysUntil !== null && (
                                  <Tag
                                    color={daysUntil < 0 ? 'red' : daysUntil <= 15 ? 'orange' : 'green'}
                                    style={{ marginLeft: 8, fontSize: 11 }}
                                  >
                                    {daysUntil < 0
                                      ? `Quá hạn ${Math.abs(daysUntil)} ngày`
                                      : `Còn ${daysUntil} ngày`}
                                  </Tag>
                                )}
                              </div>
                            </div>
                          </>
                        )}
                      </Card>
                    </Col>
                  )
                })}
              </Row>
            ) : (
              <Card>
                <Empty
                  description="Chưa chọn hệ thống kỹ thuật cho công trình này. Vui lòng chỉnh sửa công trình và chọn các hệ thống cần bảo trì."
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                >
                  <Button type="primary" onClick={handleBackToBuildings}>
                    Quay lại quản lý công trình
                  </Button>
                </Empty>
              </Card>
            )}
          </div>
        </div>
      )}
    </BuildingsPageShell>
  )
}

export default BuildingDashboard
