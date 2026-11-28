import {
  Badge,
  Button,
  Card,
  Col,
  Empty,
  Popconfirm,
  Row,
  Space,
  Tag,
  Tooltip,
} from 'antd'
import {
  DashboardOutlined,
  DeleteOutlined,
  DownOutlined,
  EditOutlined,
  EnvironmentOutlined,
  PlusOutlined,
  RightOutlined,
} from '@ant-design/icons'
import {
  getNextType,
  getTypeColor,
  getTypeIcon,
  getTypeLabel,
} from '../utils/typeHelpers'
import { countBuildingsInSubtree } from '../utils/treeHelpers'

const TreeNode = ({
  building,
  level = 0,
  isExpanded,
  onToggleExpand,
  onRowClick,
  onShowModal,
  onDelete,
  onOpenDashboard,
  canCreate,
  canEdit,
  canDelete,
}) => {
  const nextType = getNextType(building.building_type)
  const hasChildren = building.children && building.children.length > 0
  const isNodeExpanded = isExpanded(building.id)
  const categoryBuildingsCount =
    building.building_type === 'category' ? countBuildingsInSubtree(building) : null

  return (
    <div key={building.id}>
      <Card
        size="small"
        className="card-hover fade-in"
        style={{
          marginBottom: 8,
          marginLeft: level * 32,
          borderLeft: `4px solid ${getTypeColor(building.building_type)}`,
          background: 'linear-gradient(90deg, var(--c-bg-rgba-255-255-255-0-95) 0%, var(--app-surface) 100%)',
          transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
          borderRadius: 12,
          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.08)',
          animationDelay: `${level * 0.05}s`,
          cursor: building.building_type === 'building' ? 'pointer' : 'default',
        }}
        bodyStyle={{ padding: '12px 16px' }}
        hoverable
        onClick={(e) => onRowClick(building, e)}
        onMouseEnter={(e) => {
          e.currentTarget.style.boxShadow = `0 8px 24px color-mix(in srgb, ${getTypeColor(building.building_type)} 25%, transparent)`
          e.currentTarget.style.transform = 'translateX(4px)'
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.08)'
          e.currentTarget.style.transform = 'translateX(0)'
        }}
      >
        <Row gutter={16} align="middle" justify="space-between" style={{ width: '100%' }}>
          <Col>
            <Row gutter={12} align="middle">
              <Col flex="none">
                {hasChildren ? (
                  <Button
                    type="text"
                    size="small"
                    icon={isNodeExpanded ? <DownOutlined /> : <RightOutlined />}
                    onClick={() => onToggleExpand(building.id)}
                    className="btn-ripple"
                    style={{
                      padding: 0,
                      width: 28,
                      height: 28,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: getTypeColor(building.building_type),
                      borderRadius: '50%',
                      transition: 'all 0.3s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = `color-mix(in srgb, ${getTypeColor(building.building_type)} 13%, transparent)`
                      e.currentTarget.style.transform = 'scale(1.2)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent'
                      e.currentTarget.style.transform = 'scale(1)'
                    }}
                  />
                ) : (
                  <span style={{ width: 28, display: 'inline-block' }} />
                )}
              </Col>

              <Col flex="none">{getTypeIcon(building.building_type)}</Col>

              <Col flex="none">
                {building.building_type === 'building' ? (
                  <>
                    {building.customer && (
                      <Tooltip title={`Mã KH · ${building.customer.name}`}>
                        <Tag style={{ margin: '0 4px 0 0', fontFamily: 'monospace' }}>{building.customer.code}</Tag>
                      </Tooltip>
                    )}
                    <Tooltip title="Nhân viên phụ trách">
                      <Tag style={{ margin: 0 }}>{building.responsible_user || '-'}</Tag>
                    </Tooltip>
                  </>
                ) : (
                  <Tooltip title="Mã">
                    <Tag style={{ margin: 0, fontFamily: 'monospace' }}>{building.code}</Tag>
                  </Tooltip>
                )}
              </Col>

              <Col flex="none">
                <Space>
                  <span style={{ fontWeight: 500, fontSize: 14 }}>{building.name}</span>
                  {hasChildren && (
                    <Badge
                      count={
                        building.building_type === 'category'
                          ? categoryBuildingsCount
                          : building.children.length
                      }
                      overflowCount={999999}
                      style={{ backgroundColor: getTypeColor(building.building_type) }}
                      title={
                        building.building_type === 'category'
                          ? `${categoryBuildingsCount} công trình`
                          : `${building.children.length} mục con`
                      }
                    />
                  )}
                </Space>
              </Col>

              <Col flex="none">
                <Tag color={getTypeColor(building.building_type)} style={{ margin: 0 }}>
                  {getTypeLabel(building.building_type)}
                </Tag>
              </Col>

              {building.region && (
                <Col flex="none">
                  <Tooltip title="Khu vực">
                    <Tag icon={<EnvironmentOutlined />} color="cyan" style={{ margin: 0 }}>
                      {building.region}
                    </Tag>
                  </Tooltip>
                </Col>
              )}

              {building.address && (
                <Col flex="none">
                  <span style={{ color: 'var(--app-gray-666)', fontSize: 13 }}>{building.address}</span>
                </Col>
              )}

              <Col flex="none">
                {!['category', 'zone'].includes(building.building_type) && (
                  <Tag color={building.status === 'active' ? 'success' : 'default'}>
                    {building.status === 'active' ? 'Hoạt động' : 'Ngừng'}
                  </Tag>
                )}
              </Col>
            </Row>
          </Col>

          <Col flex="none">
            <Space size="small">
              {building.building_type === 'building' && (
                <Tooltip title="Xem Dashboard">
                  <Button
                    type="primary"
                    size="small"
                    icon={<DashboardOutlined />}
                    className="btn-ripple"
                    onClick={() => onOpenDashboard(building)}
                    style={{
                      background: '#1677ff',
                      border: 'none',
                      boxShadow: '0 2px 8px rgba(22, 119, 255, 0.3)',
                      transition: 'all 0.3s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.transform = 'scale(1.1) translateY(-2px)'
                      e.currentTarget.style.boxShadow = '0 4px 12px rgba(22, 119, 255, 0.5)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.transform = 'scale(1) translateY(0)'
                      e.currentTarget.style.boxShadow = '0 2px 8px rgba(22, 119, 255, 0.3)'
                    }}
                  />
                </Tooltip>
              )}

              {nextType && canCreate && (
                <Tooltip title={`Thêm ${getTypeLabel(nextType)}`}>
                  <Button
                    size="small"
                    icon={<PlusOutlined />}
                    className="btn-ripple"
                    style={{
                      color: getTypeColor(nextType),
                      borderColor: getTypeColor(nextType),
                      transition: 'all 0.3s ease',
                    }}
                    onClick={() => onShowModal(nextType, building)}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = getTypeColor(nextType)
                      e.currentTarget.style.color = '#fff'
                      e.currentTarget.style.transform = 'scale(1.1)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent'
                      e.currentTarget.style.color = getTypeColor(nextType)
                      e.currentTarget.style.transform = 'scale(1)'
                    }}
                  />
                </Tooltip>
              )}

              {canEdit && (
                <Tooltip title="Sửa">
                  <Button
                    size="small"
                    icon={<EditOutlined />}
                    className="btn-ripple"
                    onClick={() =>
                      onShowModal(
                        building.building_type,
                        building.parent ? { id: building.parent } : null,
                        building
                      )
                    }
                    style={{ transition: 'all 0.3s ease' }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = '#1677ff'
                      e.currentTarget.style.color = '#fff'
                      e.currentTarget.style.borderColor = '#1677ff'
                      e.currentTarget.style.transform = 'scale(1.1)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent'
                      e.currentTarget.style.color = '#1677ff'
                      e.currentTarget.style.borderColor = '#1677ff'
                      e.currentTarget.style.transform = 'scale(1)'
                    }}
                  />
                </Tooltip>
              )}

              {canDelete && (
                <Popconfirm
                  title="Xác nhận xóa"
                  description={hasChildren ? 'Sẽ xóa cả các mục con!' : 'Xóa mục này?'}
                  onConfirm={() => onDelete(building.id)}
                  okText="Xóa"
                  okType="danger"
                >
                  <Tooltip title="Xóa">
                    <Button
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      className="btn-ripple"
                      style={{ transition: 'all 0.3s ease' }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.transform = 'scale(1.1)'
                        e.currentTarget.style.boxShadow = '0 4px 12px rgba(255, 77, 79, 0.4)'
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.transform = 'scale(1)'
                        e.currentTarget.style.boxShadow = 'none'
                      }}
                    />
                  </Tooltip>
                </Popconfirm>
              )}
            </Space>
          </Col>
        </Row>
      </Card>

      {hasChildren && isNodeExpanded && (
        <div
          className="slide-down"
          style={{
            overflow: 'hidden',
            transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
            opacity: 1,
            marginTop: 8,
          }}
        >
          {building.children.map((child, index) => (
            <div
              key={child.id}
              style={{
                animation: `fadeIn 0.3s ease-out ${index * 0.05}s both`,
              }}
            >
              <TreeNode
                building={child}
                level={level + 1}
                isExpanded={isExpanded}
                onToggleExpand={onToggleExpand}
                onRowClick={onRowClick}
                onShowModal={onShowModal}
                onDelete={onDelete}
                onOpenDashboard={onOpenDashboard}
                canCreate={canCreate}
                canEdit={canEdit}
                canDelete={canDelete}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const BuildingTreeView = ({
  treeData = [],
  isExpanded,
  onToggleExpand,
  onRowClick,
  onShowModal,
  onDelete,
  onOpenDashboard,
  canCreate,
  canEdit,
  canDelete,
}) => {
  if (!treeData.length) {
    return (
      <Card>
        <Empty description="Chưa có công trình nào" image={Empty.PRESENTED_IMAGE_SIMPLE}>
          {canCreate && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => onShowModal('category')}>
              Tạo danh mục đầu tiên
            </Button>
          )}
        </Empty>
      </Card>
    )
  }

  return (
    <div>
      {treeData.map((building) => (
        <TreeNode
          key={building.id}
          building={building}
          level={0}
          isExpanded={isExpanded}
          onToggleExpand={onToggleExpand}
          onRowClick={onRowClick}
          onShowModal={onShowModal}
          onDelete={onDelete}
          onOpenDashboard={onOpenDashboard}
          canCreate={canCreate}
          canEdit={canEdit}
          canDelete={canDelete}
        />
      ))}
    </div>
  )
}

export default BuildingTreeView
