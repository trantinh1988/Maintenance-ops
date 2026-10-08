import { Card, Space, Spin, Button } from 'antd'
import { ArrowRightOutlined } from '@ant-design/icons'
import OverviewStatCard from '../../constructionOverview/components/OverviewStatCard'
import StatusDonutChart from '../../constructionOverview/components/StatusDonutChart'
import StatusBarChart from '../../constructionOverview/components/StatusBarChart'
import RankingBarChart from './RankingBarChart'

function OverviewPanel({
  title,
  icon: Icon,
  cards,
  chartItems,
  centerLabel,
  centerValue,
  loading,
  onOpenList,
  onCardClick,
  statsCols,
  isMobile = false,
  afterStats = null,
  chartMode = 'status',
  rankingItems = [],
  rankingEmptyText,
  rankingValueFormatter,
  onRankingClick,
  rankingTitle,
}) {
  return (
    <Card
      size="small"
      className={`construction-overview-section glass${isMobile ? ' is-mobile' : ''}`}
      title={
        <Space size={6}>
          <Icon />
          <span>{title}</span>
        </Space>
      }
      extra={
        <Button type="link" size="small" onClick={onOpenList} icon={<ArrowRightOutlined />}>
          {isMobile ? 'Xem' : 'Danh sách'}
        </Button>
      }
    >
      <Spin spinning={loading} wrapperClassName="ir-overview-spin">
        <div className="construction-overview-panel-body">
          <div
            className={`construction-overview-stats${statsCols ? ` is-row-${statsCols}` : ''}${isMobile ? ' is-mobile' : ''}`}
          >
            {cards.map((card) => (
              <OverviewStatCard
                key={card.key}
                title={card.title}
                value={card.value}
                color={card.color}
                icon={card.icon}
                compact={isMobile}
                onClick={onCardClick ? () => onCardClick(card) : undefined}
              />
            ))}
          </div>
          <div className="construction-overview-charts">
            {chartMode === 'ranking' ? (
              <div className={`construction-overview-chart-box is-ranking${isMobile ? ' is-mobile' : ''}`}>
                {rankingTitle ? (
                  <div className="ir-overview-chart-title">{rankingTitle}</div>
                ) : null}
                <RankingBarChart
                  items={rankingItems}
                  fillHeight={!isMobile}
                  emptyText={rankingEmptyText}
                  valueFormatter={rankingValueFormatter}
                  onItemClick={onRankingClick}
                />
              </div>
            ) : (
              <div className={`construction-overview-chart-box is-combined${isMobile ? ' is-mobile' : ''}`}>
                <StatusDonutChart
                  items={chartItems}
                  size={isMobile ? 140 : 180}
                  thickness={isMobile ? 16 : 20}
                  centerLabel={centerLabel}
                  centerValue={centerValue}
                  fillHeight={!isMobile}
                  stackedLegend={isMobile}
                />
                <StatusBarChart items={chartItems} fillHeight={!isMobile} />
              </div>
            )}
          </div>
          {afterStats}
        </div>
      </Spin>
    </Card>
  )
}

export default OverviewPanel
