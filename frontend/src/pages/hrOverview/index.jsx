import { useMemo } from 'react'
import {
  Card, Segmented, DatePicker, Button, Typography, Space, Spin, Alert, Tag,
} from 'antd'
import {
  TeamOutlined,
  ApartmentOutlined,
  UserOutlined,
  StopOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  EnvironmentOutlined,
  HomeOutlined,
  SyncOutlined,
  SolutionOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useHrOverview } from './hooks/useHrOverview'
import OverviewKpiRow from './components/OverviewKpiRow'
import KyThuatPanel from './components/KyThuatPanel'
import QuickLists from './components/QuickLists'
import MonthTrendChart from './components/MonthTrendChart'
import '../constructionOverview/constructionOverview.css'
import './hrOverview.css'
import { TONE } from '../../theme'

const { Text } = Typography

const HrOverviewPage = () => {
  const isMobile = useIsMobile()
  const navigate = useNavigate()
  const {
    canView,
    mode,
    setMode,
    date,
    setDate,
    month,
    setMonth,
    loading,
    data,
    error,
    refresh,
  } = useHrOverview()

  const workforce = data?.workforce || {}
  const attendance = data?.attendance || {}
  const kyThuat = data?.ky_thuat || {}
  const dailySeries = data?.daily_series || []

  const workforceCards = useMemo(() => [
    { key: 'active', title: 'Đang làm việc', value: workforce.active ?? 0, color: TONE.info.color, icon: TeamOutlined, onClick: () => navigate('/hr?tab=employees') },
    { key: 'departments', title: 'Phòng ban', value: workforce.departments ?? 0, color: TONE.neutral.color, icon: ApartmentOutlined, onClick: () => navigate('/hr?tab=departments') },
    { key: 'probation', title: 'Thử việc', value: workforce.probation ?? 0, color: TONE.warning.color, icon: UserOutlined },
    { key: 'terminated', title: mode === 'month' ? 'Nghỉ việc (tháng)' : 'Nghỉ việc', value: workforce.terminated ?? 0, color: TONE.neutral.color, icon: StopOutlined },
  ], [workforce, mode, navigate])

  const attendanceCards = useMemo(() => {
    const suffix = mode === 'month' ? ' (TB/ngày)' : ''
    return [
      { key: 'present', title: `Đi làm${suffix}`, value: attendance.present ?? 0, color: TONE.success.color, icon: CheckCircleOutlined, onClick: () => navigate('/hr/attendance') },
      { key: 'leave_morning', title: `Nghỉ phép (S)${suffix}`, value: attendance.leave_morning ?? 0, color: TONE.warning.color, icon: CalendarOutlined, onClick: () => navigate('/hr/attendance') },
      { key: 'leave_afternoon', title: `Nghỉ phép (C)${suffix}`, value: attendance.leave_afternoon ?? 0, color: TONE.warning.color, icon: CalendarOutlined, onClick: () => navigate('/hr/attendance') },
      { key: 'leave', title: `Nghỉ phép${suffix}`, value: attendance.leave ?? 0, color: TONE.warning.color, icon: CalendarOutlined, onClick: () => navigate('/hr/attendance') },
    ]
  }, [attendance, mode, navigate])

  const kyThuatCards = useMemo(() => {
    const suffix = mode === 'month' ? ' TB' : ''
    return [
      { key: 'total', title: 'Tổng KT', value: kyThuat.total ?? 0, color: TONE.info.color, icon: ToolOutlined },
      { key: 'on_site', title: `Ngoài CT${suffix}`, value: kyThuat.on_site ?? 0, color: TONE.info.color, icon: EnvironmentOutlined },
      { key: 'on_leave', title: `Nghỉ phép${suffix}`, value: kyThuat.on_leave ?? 0, color: TONE.warning.color, icon: CalendarOutlined },
      { key: 'at_office', title: `Văn phòng${suffix}`, value: kyThuat.at_office ?? 0, color: TONE.neutral.color, icon: HomeOutlined },
    ]
  }, [kyThuat, mode])

  const trendItems = useMemo(() => {
    if (mode !== 'month' || !dailySeries.length) return []
    const focusDay = data?.date ? dayjs(data.date).date() : null
    return dailySeries.map((row) => ({
      key: row.date,
      label: String(row.day),
      on_site: row.ky_thuat?.on_site ?? 0,
      at_office: row.ky_thuat?.at_office ?? 0,
      on_leave: row.ky_thuat?.on_leave ?? 0,
      active: focusDay != null && row.day === focusDay,
    }))
  }, [mode, dailySeries, data?.date])

  const afterHours = Boolean(kyThuat.after_hours)
  const businessHourEnd = kyThuat.business_hour_end || '17:00'

  const kySubtitle = useMemo(() => {
    if (afterHours) {
      return `Sau ${businessHourEnd}: Ngoài CT chỉ nhân sự gắn OT · Văn phòng = Hết giờ làm việc`
    }
    if (mode === 'day') {
      return 'Ngoài CT = lịch còn đang làm trên Lịch công tác (không tính đã hoàn thành / tạm ngưng)'
    }
    const focus = kyThuat.focus_date ? dayjs(kyThuat.focus_date).format('DD/MM/YYYY') : ''
    return `TB theo ngày trong tháng · Danh sách nhanh theo ngày ${focus}`
  }, [mode, kyThuat.focus_date, afterHours, businessHourEnd])

  if (!canView) {
    return (
      <div className="construction-overview-page hro-overview-page">
        <Alert type="warning" showIcon message="Bạn không có quyền xem Tổng quan Nhân sự" />
      </div>
    )
  }

  return (
    <div className={`construction-overview-page hro-overview-page${isMobile ? ' is-mobile' : ''}`}>
      <div className="construction-overview-toolbar">
        <Space size={8} wrap>
          <SolutionOutlined />
          <Text className="construction-overview-title">Tổng quan Nhân sự</Text>
          {mode === 'day' && data?.date ? (
            <Tag color="blue">{dayjs(data.date).format('DD/MM/YYYY')}</Tag>
          ) : null}
          {mode === 'month' && data?.year && data?.month ? (
            <Tag color="blue">Tháng {data.month}/{data.year}</Tag>
          ) : null}
        </Space>
        <div className="construction-overview-toolbar-filters">
          <Segmented
            size="small"
            value={mode}
            onChange={setMode}
            options={[
              { label: 'Ngày', value: 'day' },
              { label: 'Tháng', value: 'month' },
            ]}
          />
          {mode === 'day' ? (
            <DatePicker
              size="small"
              value={date}
              onChange={(v) => v && setDate(v)}
              allowClear={false}
              format="DD/MM/YYYY"
            />
          ) : (
            <DatePicker
              size="small"
              picker="month"
              value={month}
              onChange={(v) => v && setMonth(v)}
              allowClear={false}
              format="MM/YYYY"
            />
          )}
          <Button
            size="small"
            icon={<SyncOutlined spin={loading} />}
            onClick={refresh}
            disabled={loading}
          >
            {isMobile ? '' : 'Làm mới'}
          </Button>
        </div>
      </div>

      {error ? <Alert type="error" showIcon message={error} style={{ marginBottom: 8 }} /> : null}

      <Spin spinning={loading} wrapperClassName="mo-overview-spin">
        <div className={`construction-overview-panels is-hro${isMobile ? ' is-mobile' : ''}`}>
          <Card
            size="small"
            className="construction-overview-section glass"
            title={(
              <Space size={6}>
                <TeamOutlined />
                <span>Nhân sự</span>
              </Space>
            )}
            extra={(
              <Button type="link" size="small" onClick={() => navigate('/hr?tab=employees')}>
                Danh sách
              </Button>
            )}
          >
            <div className="construction-overview-panel-body">
              <OverviewKpiRow cards={workforceCards} cols={4} isMobile={isMobile} compact />
              {Array.isArray(workforce.by_department) && workforce.by_department.length > 0 ? (
                <div className="hro-dept-chips">
                  {workforce.by_department.map((row) => (
                    <span key={row.department} className="hro-dept-chip">
                      {row.department}
                      <strong>{row.count}</strong>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </Card>

          <Card
            size="small"
            className="construction-overview-section glass"
            title={(
              <Space size={6}>
                <CalendarOutlined />
                <span>Chấm công{mode === 'month' ? ' (TB/ngày)' : ''}</span>
              </Space>
            )}
            extra={(
              <Button type="link" size="small" onClick={() => navigate('/hr/attendance')}>
                Bảng công
              </Button>
            )}
          >
            <div className="construction-overview-panel-body">
              <OverviewKpiRow cards={attendanceCards} cols={4} isMobile={isMobile} compact />
            </div>
          </Card>

          <KyThuatPanel
            cards={kyThuatCards}
            subtitle={kySubtitle}
            isMobile={isMobile}
            onOpenSchedule={() => navigate('/reports/employee')}
            footer={(
              <QuickLists
                onSiteList={kyThuat.on_site_list || []}
                atOfficeList={kyThuat.at_office_list || []}
                onSiteCount={kyThuat.focus?.on_site ?? kyThuat.on_site}
                atOfficeCount={kyThuat.focus?.at_office ?? kyThuat.at_office}
                onOpenSchedule={() => navigate('/reports/employee')}
                isMobile={isMobile}
                afterHours={afterHours}
                officeMessage={kyThuat.office_message}
                onSiteEmptyText={kyThuat.on_site_empty_text}
              />
            )}
          />

          {mode === 'month' ? (
            <Card
              size="small"
              className="construction-overview-section glass"
              title={(
                <Space size={6}>
                  <EnvironmentOutlined />
                  <span>Xu hướng Kỹ thuật theo ngày</span>
                </Space>
              )}
            >
              <div className="construction-overview-panel-body">
                {trendItems.length ? (
                  <MonthTrendChart items={trendItems} fillHeight={!isMobile} />
                ) : (
                  <Text type="secondary">Chưa có dữ liệu tháng</Text>
                )}
              </div>
            </Card>
          ) : null}
        </div>
      </Spin>
    </div>
  )
}

export default HrOverviewPage
