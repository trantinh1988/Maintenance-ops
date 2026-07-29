import { memo } from 'react'
import { DatePicker, Select, Segmented, Space, Button } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import ExportMenuButton from '../../Maintenance/components/ExportMenuButton'
import {
  STAFF_STATS_DATE_PRESETS,
  STAFF_STATS_ROLE_OPTIONS,
  STAFF_STATS_SOURCES,
} from './constants'

const { RangePicker } = DatePicker

const DATE_PRESET_OPTIONS = STAFF_STATS_DATE_PRESETS.map((p) => ({
  value: p.key,
  label: p.label,
}))

/**
 * Bộ lọc tab Thống kê Phân công Nhân sự.
 * Không dùng maxTagCount="responsive" — gây đo DOM / chớp liên tục.
 */
function StaffAssignFilterBar({
  presetKey,
  onPresetChange,
  customRange,
  onCustomRangeChange,
  userIds,
  onUserIdsChange,
  userOptions = [],
  role,
  onRoleChange,
  sources,
  onSourcesChange,
  onRefresh,
  loading = false,
  exporting = false,
  canExport = false,
  onPrint,
  onExcel,
  onPdf,
  isMobile = false,
}) {
  return (
    <div className={`sas-filter-bar${isMobile ? ' is-mobile' : ''}`}>
      <div className="sas-filter-row">
        <span className="sas-filter-label">Thời gian</span>
        <Segmented
          size="small"
          value={presetKey}
          onChange={onPresetChange}
          options={DATE_PRESET_OPTIONS}
        />
      </div>

      {presetKey === 'custom' && (
        <div className="sas-filter-row">
          <span className="sas-filter-label">Khoảng ngày</span>
          <RangePicker
            value={customRange}
            onChange={onCustomRangeChange}
            format="DD/MM/YYYY"
            allowClear={false}
            style={{ maxWidth: 280 }}
          />
        </div>
      )}

      <div className="sas-filter-row sas-filter-controls">
        <Space wrap size={[8, 8]} style={{ width: '100%' }}>
          <Select
            mode="multiple"
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="Lọc nhân viên"
            value={userIds}
            onChange={onUserIdsChange}
            options={userOptions}
            maxTagCount={2}
            style={{ minWidth: isMobile ? '100%' : 220, maxWidth: isMobile ? '100%' : 360 }}
          />
          <Select
            value={role}
            onChange={onRoleChange}
            options={STAFF_STATS_ROLE_OPTIONS}
            style={{ minWidth: isMobile ? '100%' : 200 }}
          />
          <Select
            mode="multiple"
            allowClear
            placeholder="Nguồn công việc"
            value={sources}
            onChange={onSourcesChange}
            options={STAFF_STATS_SOURCES}
            maxTagCount={2}
            style={{ minWidth: isMobile ? '100%' : 240, maxWidth: isMobile ? '100%' : 420 }}
          />
          <Button
            icon={<ReloadOutlined />}
            onClick={onRefresh}
            loading={loading}
            className="page-pill-btn btn-ripple"
          >
            Làm mới
          </Button>
          <ExportMenuButton
            size="middle"
            iconOnly={isMobile}
            loading={exporting}
            disabled={!canExport || loading}
            onPrint={onPrint}
            onExcel={onExcel}
            onPdf={onPdf}
          />
        </Space>
      </div>
    </div>
  )
}

export default memo(StaffAssignFilterBar)
