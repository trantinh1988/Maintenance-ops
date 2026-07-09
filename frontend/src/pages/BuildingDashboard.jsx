import { useEffect, useRef, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  Card,
  Row,
  Col,
  Statistic,
  Tag,
  Button,
  Select,
  message,
  Spin,
  Empty,
  Progress,
  Badge,
  Tooltip,
  Divider,
  Space,
} from 'antd'
import {
  ArrowLeftOutlined,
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

const BuildingDashboard = () => {
  const { buildingId } = useParams()
  const navigate = useNavigate()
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
      camera: <VideoCameraOutlined style={{ fontSize: 32 }} />,
      alarm: <BellOutlined style={{ fontSize: 32 }} />,
      fire_alarm: <FireOutlined style={{ fontSize: 32 }} />,
      audio: <SoundOutlined style={{ fontSize: 32 }} />,
    }
    return icons[systemCode] || <ToolOutlined style={{ fontSize: 32 }} />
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

  const handleViewDetails = (systemTypeId) => {
    navigate(`/buildings/${buildingId}/systems/${systemTypeId}`)
  }

  const handleBuildingChange = (value) => {
    navigate(`/buildings/${value}/dashboard`)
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
        navigate(`/buildings/${fallback.id}/dashboard`)
      }
    }
  }, [selectedZone, buildings, buildingId, navigate])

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

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '50px' }}>
        <Spin size="large" />
      </div>
    )
  }

  if (!dashboard) {
    return <Empty description="Không tìm thấy dữ liệu" />
  }

  const stats = getOverallStats()

  return (
    <div style={{ background: '#f0f2f5', minHeight: '100vh', padding: '24px' }}>
      {/* Header với chọn khu vực và siêu thị */}
      <div
        className="fade-in"
        style={{
          background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
          padding: '12px 20px',
          borderRadius: 12,
          marginBottom: 20,
          boxShadow: '0 4px 16px rgba(102, 126, 234, 0.25)',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: -30,
            right: -30,
            width: 120,
            height: 120,
            background: 'rgba(255, 255, 255, 0.1)',
            borderRadius: '50%',
            filter: 'blur(30px)',
            animation: 'float 6s ease-in-out infinite',
          }}
        />
        <div style={{ position: 'relative', zIndex: 1, color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ flex: 1 }}>
            <Button
              icon={<ArrowLeftOutlined />}
              onClick={() => navigate('/buildings')}
              size="small"
              style={{ marginBottom: 8, background: 'rgba(255,255,255,0.2)', border: 'none', color: 'white' }}
            >
              Quay lại
            </Button>
            <h1 style={{ 
              margin: 0, 
              color: 'white', 
              fontSize: 20, 
              fontWeight: 'bold',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}>
              Dashboard: {dashboard.building_name}
            </h1>
            {dashboard.building_address && (
              <p style={{ margin: '4px 0 0 0', color: 'rgba(255,255,255,0.9)', fontSize: 12 }}>
                <CalendarOutlined style={{ marginRight: 6 }} />
                {dashboard.building_address}
              </p>
            )}
          </div>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'flex-end' }}>
            {zones.length > 0 && (
              <Select
                size="small"
                style={{ width: 180, background: 'white' }}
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
              style={{ width: 220, background: 'white' }}
              placeholder="Chọn siêu thị khác"
              value={buildingId ? parseInt(buildingId) : undefined}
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
          </div>
        </div>
      </div>

      {/* Overall Statistics */}
      <Row gutter={[16, 16]} style={{ marginBottom: 24 }} align="stretch">
        <Col xs={24} sm={12} md={6}>
          <Card
            className="card-hover fade-in"
            style={{
              background: 'linear-gradient(135deg, #1890ff15 0%, #fff 100%)',
              borderTop: '4px solid #1890ff',
              borderRadius: 16,
              height: '100%',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
              transition: 'all 0.3s ease',
              cursor: 'pointer',
            }}
            bodyStyle={{ minHeight: 120 }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-4px)'
              e.currentTarget.style.boxShadow = '0 8px 24px rgba(24, 144, 255, 0.4)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
            }}
          >
            <Statistic
              title="Tổng hệ thống"
              value={stats?.totalSystems || 0}
              prefix={<ToolOutlined style={{ color: '#1890ff' }} />}
              valueStyle={{ color: '#1890ff', fontSize: 28 }}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Card
            className="card-hover fade-in"
            style={{
              background: 'linear-gradient(135deg, #52c41a15 0%, #fff 100%)',
              borderTop: '4px solid #52c41a',
              borderRadius: 16,
              height: '100%',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
              transition: 'all 0.3s ease',
              cursor: 'pointer',
            }}
            bodyStyle={{ minHeight: 120 }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-4px)'
              e.currentTarget.style.boxShadow = '0 8px 24px rgba(82, 196, 26, 0.4)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
            }}
          >
            <Statistic
              title="Tổng thiết bị"
              value={dashboard.total_equipment}
              prefix={<CheckCircleOutlined style={{ color: '#52c41a' }} />}
              valueStyle={{ color: '#52c41a', fontSize: 28 }}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Card
            className="card-hover fade-in"
            style={{
              background: 'linear-gradient(135deg, #faad1415 0%, #fff 100%)',
              borderTop: '4px solid #faad14',
              borderRadius: 16,
              height: '100%',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
              transition: 'all 0.3s ease',
              cursor: 'pointer',
            }}
            bodyStyle={{ minHeight: 120 }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-4px)'
              e.currentTarget.style.boxShadow = '0 8px 24px rgba(250, 173, 20, 0.4)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
            }}
          >
            <Statistic
              title="Hệ thống cảnh báo"
              value={stats?.warningSystems || 0}
              prefix={<WarningOutlined style={{ color: '#faad14' }} />}
              valueStyle={{ color: '#faad14', fontSize: 28 }}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Card
            className="card-hover fade-in"
            style={{
              background: 'linear-gradient(135deg, #722ed115 0%, #fff 100%)',
              borderTop: '4px solid #722ed1',
              borderRadius: 16,
              height: '100%',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
              transition: 'all 0.3s ease',
              cursor: 'pointer',
            }}
            bodyStyle={{ minHeight: 120 }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-4px)'
              e.currentTarget.style.boxShadow = '0 8px 24px rgba(114, 46, 209, 0.4)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
            }}
          >
            <Statistic
              title="Tỷ lệ hoạt động tốt"
              value={stats?.healthPercentage || 0}
              suffix="%"
              prefix={<CheckCircleOutlined style={{ color: '#722ed1' }} />}
              valueStyle={{ color: '#722ed1', fontSize: 28 }}
            />
            <Progress
              percent={stats?.healthPercentage || 0}
              strokeColor={{
                '0%': '#722ed1',
                '100%': '#52c41a',
              }}
              showInfo={false}
              style={{ marginTop: 8 }}
            />
          </Card>
        </Col>
      </Row>

      {/* System Cards - Theo flowchart: Báo cháy, Báo động, Camera, Âm thanh */}
      <div>
        <h2 style={{ marginBottom: 16, fontSize: 18, fontWeight: 'bold' }}>Hệ thống kỹ thuật</h2>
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

            // Màu sắc khác nhau cho mỗi card
            const cardColors = [
              { bg: '#e6f7ff', border: '#1890ff', icon: '#1890ff' }, // Xanh dương
              { bg: '#fff7e6', border: '#fa8c16', icon: '#fa8c16' }, // Cam
              { bg: '#f6ffed', border: '#52c41a', icon: '#52c41a' }, // Xanh lá
              { bg: '#fff0f6', border: '#eb2f96', icon: '#eb2f96' }, // Hồng
              { bg: '#f0f5ff', border: '#2f54eb', icon: '#2f54eb' }, // Xanh đậm
              { bg: '#fffbe6', border: '#fadb14', icon: '#fadb14' }, // Vàng
            ]
            const cardColor = cardColors[index % cardColors.length]

            return (
              <Col xs={24} sm={12} md={8} lg={6} key={system.system_type_id}>
                <Card
                  hoverable
                  style={{
                    borderLeft: `4px solid ${cardColor.border}`,
                    borderRadius: 8,
                    boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
                    transition: 'all 0.3s',
                    height: '100%',
                    background: cardColor.bg,
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                  bodyStyle={{ flex: 1, display: 'flex', flexDirection: 'column', padding: '16px' }}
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
                  <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
                    {/* Phần trên: Icon và tên */}
                    <div style={{ textAlign: 'center', marginBottom: 12 }}>
                      <div style={{ fontSize: 48, color: cardColor.icon, marginBottom: 8 }}>
                        {getSystemIcon(system.system_code)}
                      </div>
                      <h3 style={{ margin: '8px 0', fontSize: 18, fontWeight: 'bold', color: '#262626' }}>{system.system_name}</h3>
                    </div>

                    <Divider style={{ margin: '12px 0' }} />

                    {/* Phần giữa: Thống kê thiết bị */}
                    <Row gutter={[8, 10]} style={{ flex: 1 }}>
                      <Col span={24}>
                        <div style={{ textAlign: 'center', marginBottom: 8 }}>
                          <div style={{ fontSize: 32, fontWeight: 'bold', color: cardColor.icon }}>
                            {system.total_equipment || 0}
                          </div>
                          <div style={{ fontSize: 13, color: '#666', fontWeight: 500 }}>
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
                        <div style={{ textAlign: 'center', padding: '8px', background: 'rgba(82, 196, 26, 0.1)', borderRadius: 4 }}>
                          <div style={{ fontSize: 22, fontWeight: 'bold', color: '#52c41a' }}>
                            {system.active_equipment}
                          </div>
                          <div style={{ fontSize: 12, color: '#666', fontWeight: 500 }}>Hoạt động</div>
                        </div>
                      </Col>
                      {system.error_equipment > 0 && (
                        <Col span={8}>
                          <div style={{ textAlign: 'center', padding: '8px', background: 'rgba(255, 77, 79, 0.1)', borderRadius: 4 }}>
                            <div style={{ fontSize: 22, fontWeight: 'bold', color: '#ff4d4f' }}>
                              {system.error_equipment}
                            </div>
                            <div style={{ fontSize: 12, color: '#666', fontWeight: 500 }}>Lỗi</div>
                          </div>
                        </Col>
                      )}
                      <Col span={system.error_equipment > 0 ? 8 : 12}>
                        <div style={{ textAlign: 'center', padding: '8px', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', minHeight: '100%' }}>
                          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 6 }}>
                            {getStatusIcon(system.maintenance_status)}
                            <Tag
                              color={system.status_color === 'green' ? 'success' : system.status_color === 'yellow' ? 'warning' : 'error'}
                              style={{ fontSize: 13, padding: '4px 10px', fontWeight: 600, margin: 0 }}
                            >
                              {getStatusText(system.maintenance_status)}
                            </Tag>
                          </div>
                        </div>
                      </Col>
                    </Row>

                    {/* Phần cuối: Chi tiết bảo trì */}
                    {system.maintenance_cycle_months && (
                      <>
                        <Divider style={{ margin: '12px 0' }} />
                        <div style={{ fontSize: 13, color: '#666', marginTop: 'auto' }}>
                          <div style={{ marginBottom: 6 }}>
                            <strong style={{ fontSize: 13 }}>Chu kỳ:</strong> {system.maintenance_cycle_months} tháng
                          </div>
                          <div style={{ marginBottom: 6 }}>
                            <strong style={{ fontSize: 13 }}>Gần nhất:</strong> {formatDate(system.last_maintenance_date)}
                          </div>
                          <div>
                            <strong style={{ fontSize: 13 }}>Kế tiếp:</strong>{' '}
                            <span
                              style={{
                                color: getStatusColor(system.status_color),
                                fontWeight: 'bold',
                                fontSize: 13,
                              }}
                            >
                              {formatDate(system.next_maintenance_date)}
                            </span>
                            {daysUntil !== null && (
                              <Tag
                                color={daysUntil < 0 ? 'red' : daysUntil <= 15 ? 'orange' : 'green'}
                                style={{ marginLeft: 8, fontSize: 12 }}
                              >
                                {daysUntil < 0 ? `Quá hạn ${Math.abs(daysUntil)} ngày` : `Còn ${daysUntil} ngày`}
                              </Tag>
                            )}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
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
              <Button 
                type="primary" 
                onClick={() => navigate('/buildings')}
              >
                Quay lại quản lý công trình
              </Button>
            </Empty>
          </Card>
        )}
      </div>
    </div>
  )
}

export default BuildingDashboard
