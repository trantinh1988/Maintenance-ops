import { Button, Empty, List, Typography } from 'antd'
import {
  ArrowRightOutlined,
  EnvironmentOutlined,
  HomeOutlined,
} from '@ant-design/icons'

const { Text } = Typography
const PAGE_SIZE = 6

function ListColumn({
  title,
  icon: Icon,
  color,
  items,
  emptyText,
  onViewAll,
  renderItem,
  isMobile,
  count,
  messageOnly = null,
}) {
  const total = count != null ? count : items.length
  return (
    <div className={`hro-quick-col${isMobile ? ' is-mobile' : ''}`}>
      <div className="hro-quick-head">
        <span className="hro-quick-title" style={{ color }}>
          <Icon /> {title}
          {!messageOnly ? <span className="hro-quick-count">{total}</span> : null}
        </span>
        {onViewAll ? (
          <Button type="link" size="small" onClick={onViewAll} icon={<ArrowRightOutlined />}>
            Tất cả
          </Button>
        ) : null}
      </div>
      {messageOnly ? (
        <div className="hro-quick-message">{messageOnly}</div>
      ) : items.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />
      ) : (
        <List
          size="small"
          className="hro-quick-list"
          dataSource={items}
          pagination={
            items.length > PAGE_SIZE
              ? {
                  pageSize: PAGE_SIZE,
                  size: 'small',
                  simple: true,
                  showSizeChanger: false,
                  hideOnSinglePage: true,
                }
              : false
          }
          renderItem={renderItem}
        />
      )}
    </div>
  )
}

function QuickLists({
  onSiteList = [],
  atOfficeList = [],
  onSiteCount,
  atOfficeCount,
  onOpenSchedule,
  isMobile = false,
  afterHours = false,
  officeMessage = null,
  onSiteEmptyText = null,
}) {
  return (
    <div className={`hro-quick-lists${isMobile ? ' is-mobile' : ''}`}>
      <ListColumn
        title="Ngoài công trình"
        icon={EnvironmentOutlined}
        color="#d46b08"
        items={onSiteList}
        count={onSiteCount != null ? onSiteCount : onSiteList.reduce((n, row) => n + (row.user_ids?.length || row.employees?.length || 1), 0)}
        emptyText={onSiteEmptyText || (afterHours
          ? 'Không có nhân sự thực hiện ngoài công trình'
          : 'Không có nhân sự ngoài công trình')}
        onViewAll={onOpenSchedule}
        isMobile={isMobile}
        renderItem={(item) => (
          <List.Item className="hro-quick-item">
            <div className="hro-quick-item-main">
              <Text className="hro-quick-name hro-quick-onsite-line">
                <span className="hro-quick-names">{item.full_name || '—'}</span>
                <span className="hro-quick-sep"> | </span>
                <span className="hro-quick-building">{item.building || (item.buildings || []).join(', ') || '—'}</span>
              </Text>
            </div>
          </List.Item>
        )}
      />
      <ListColumn
        title="Văn phòng"
        icon={HomeOutlined}
        color="#52c41a"
        items={atOfficeList}
        count={atOfficeCount != null ? atOfficeCount : atOfficeList.length}
        emptyText="Không có nhân sự tại văn phòng"
        messageOnly={afterHours ? (officeMessage || 'Hết giờ làm việc') : null}
        isMobile={isMobile}
        renderItem={(item) => (
          <List.Item className="hro-quick-item">
            <div className="hro-quick-item-main">
              <Text ellipsis className="hro-quick-name">
                {item.full_name || '—'}
              </Text>
            </div>
          </List.Item>
        )}
      />
    </div>
  )
}

export default QuickLists
