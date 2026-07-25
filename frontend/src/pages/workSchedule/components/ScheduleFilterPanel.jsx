import { Button, DatePicker, Select, Space, Tooltip } from 'antd'
import {
  AppstoreOutlined,
  CalendarOutlined,
  EnvironmentOutlined,
  FieldTimeOutlined,
  HomeOutlined,
  ReloadOutlined,
  SearchOutlined,
  SettingOutlined,
  ToolOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { OVERTIME_FILTER_OPTIONS } from '../constants'

const { RangePicker } = DatePicker

function FilterField({ label, icon: Icon, accent, children, className = '' }) {
  return (
    <div className={`ws-filter-field${accent ? ` is-${accent}` : ''} ${className}`.trim()}>
      <label className="ws-filter-label">
        {Icon ? <Icon /> : null}
        <span>{label}</span>
      </label>
      {children}
    </div>
  )
}

/**
 * Bộ lọc Lịch công tác — nhóm theo ngữ nghĩa, ưu tiên trường hay dùng.
 * Không đổi logic lọc: chỉ bố cục + cascade clear danh mục → khu vực → công trình.
 */
function ScheduleFilterPanel({
  dateRange,
  onDateRangeChange,
  selectedCategory,
  onCategoryChange,
  selectedZone,
  onZoneChange,
  selectedBuilding,
  onBuildingChange,
  selectedUser,
  onUserChange,
  selectedSystem,
  onSystemChange,
  selectedWorkType,
  onWorkTypeChange,
  selectedOvertimeFilter,
  onOvertimeFilterChange,
  categories = [],
  zones = [],
  buildings = [],
  users = [],
  systemTypes = [],
  canEditOvertime = false,
  onSearch,
  onReset,
  onOpenOvertimeSettings,
}) {
  const handleCategoryChange = (value) => {
    onCategoryChange?.(value)
    onZoneChange?.(null)
    onBuildingChange?.(null)
  }

  const handleZoneChange = (value) => {
    onZoneChange?.(value)
    onBuildingChange?.(null)
  }

  return (
    <div className="ws-filter-panel">
      {/* Hàng 1 — ưu tiên cao: thời gian + công trình + nhân viên + loại */}
      <div className="ws-filter-section">
        <div className="ws-filter-section-head">Ưu tiên</div>
        <div className="ws-filter-grid ws-filter-grid-primary">
          <FilterField label="Khoảng thời gian" icon={CalendarOutlined} className="ws-filter-span-2">
            <RangePicker
              value={dateRange}
              onChange={onDateRangeChange}
              format="DD/MM/YYYY"
              style={{ width: '100%' }}
              allowClear={false}
            />
          </FilterField>

          <FilterField label="Công trình" icon={HomeOutlined} accent="building">
            <Select
              style={{ width: '100%' }}
              placeholder="Chọn công trình"
              allowClear
              value={selectedBuilding || undefined}
              onChange={(value) => onBuildingChange?.(value || null)}
              showSearch
              optionFilterProp="children"
              filterOption={(input, option) =>
                String(option?.children || '').toLowerCase().includes(input.toLowerCase())
              }
            >
              {buildings.map((building) => (
                <Select.Option key={building.id} value={building.id}>
                  {building.name}
                </Select.Option>
              ))}
            </Select>
          </FilterField>

          <FilterField label="Nhân viên" icon={UserOutlined} accent="employee">
            <Select
              style={{ width: '100%' }}
              placeholder="Chọn nhân viên"
              allowClear
              value={selectedUser}
              onChange={onUserChange}
              showSearch
              filterOption={(input, option) =>
                String(option?.children || '').toLowerCase().includes(input.toLowerCase())
              }
            >
              <Select.Option value={null}>Tất cả</Select.Option>
              {users.map((user) => (
                <Select.Option key={user.id} value={user.id}>
                  {user.full_name}
                </Select.Option>
              ))}
            </Select>
          </FilterField>

          <FilterField label="Loại thực hiện" icon={AppstoreOutlined}>
            <Select
              style={{ width: '100%' }}
              placeholder="Tất cả loại"
              allowClear
              value={selectedWorkType}
              onChange={onWorkTypeChange}
            >
              <Select.Option value={null}>Tất cả</Select.Option>
              <Select.Option value="maintenance">Bảo trì</Select.Option>
              <Select.Option value="incident">Sự cố</Select.Option>
              <Select.Option value="construction">Thi công</Select.Option>
              <Select.Option value="repair">Sửa chữa</Select.Option>
              <Select.Option value="project">Dự án</Select.Option>
            </Select>
          </FilterField>
        </div>
      </div>

      {/* Hàng 2 — tinh chỉnh: địa điểm cascade + hệ thống + OT */}
      <div className="ws-filter-section">
        <div className="ws-filter-section-head">Tinh chỉnh</div>
        <div className="ws-filter-grid ws-filter-grid-secondary">
          <FilterField label="Danh mục" icon={AppstoreOutlined}>
            <Select
              style={{ width: '100%' }}
              placeholder="Tất cả"
              allowClear
              value={selectedCategory}
              onChange={handleCategoryChange}
              showSearch
              optionFilterProp="children"
              filterOption={(input, option) =>
                String(option?.children || '').toLowerCase().includes(input.toLowerCase())
              }
            >
              <Select.Option value={null}>Tất cả</Select.Option>
              {categories.map((category) => (
                <Select.Option key={category.id} value={category.id}>
                  {category.name}
                </Select.Option>
              ))}
            </Select>
          </FilterField>

          <FilterField label="Khu vực" icon={EnvironmentOutlined}>
            <Select
              style={{ width: '100%' }}
              placeholder="Tất cả"
              allowClear
              value={selectedZone}
              onChange={handleZoneChange}
              showSearch
              optionFilterProp="children"
              filterOption={(input, option) =>
                String(option?.children || '').toLowerCase().includes(input.toLowerCase())
              }
            >
              <Select.Option value={null}>Tất cả</Select.Option>
              {zones.map((zone) => (
                <Select.Option key={zone.id} value={zone.id}>
                  {zone.name}
                </Select.Option>
              ))}
            </Select>
          </FilterField>

          <FilterField label="Hệ thống" icon={ToolOutlined}>
            <Select
              style={{ width: '100%' }}
              placeholder="Tất cả"
              allowClear
              value={selectedSystem}
              onChange={onSystemChange}
              showSearch
              filterOption={(input, option) =>
                String(option?.children || '').toLowerCase().includes(input.toLowerCase())
              }
            >
              <Select.Option value={null}>Tất cả</Select.Option>
              {systemTypes.map((system) => (
                <Select.Option key={system.id} value={system.id}>
                  {system.name}
                </Select.Option>
              ))}
            </Select>
          </FilterField>

          <FilterField label="Ngoài giờ" icon={FieldTimeOutlined}>
            <Select
              style={{ width: '100%' }}
              value={selectedOvertimeFilter}
              onChange={onOvertimeFilterChange}
              options={OVERTIME_FILTER_OPTIONS}
            />
          </FilterField>
        </div>
      </div>

      <div className="ws-filter-actions">
        <Space wrap>
          <Button type="primary" icon={<SearchOutlined />} onClick={onSearch}>
            Tìm kiếm
          </Button>
          <Button icon={<ReloadOutlined />} onClick={onReset}>
            Đặt lại
          </Button>
        </Space>
        {canEditOvertime && onOpenOvertimeSettings ? (
          <Tooltip title="Cấu hình khung giờ hành chính / OT">
            <Button icon={<SettingOutlined />} onClick={onOpenOvertimeSettings}>
              Cài đặt ngoài giờ
            </Button>
          </Tooltip>
        ) : null}
      </div>
    </div>
  )
}

export default ScheduleFilterPanel
