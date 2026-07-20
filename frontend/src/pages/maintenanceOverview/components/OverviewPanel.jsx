import { Card, Space, Spin, Button } from 'antd'
import { ArrowRightOutlined } from '@ant-design/icons'
import OverviewStatCard from '../../constructionOverview/components/OverviewStatCard'
import StatusDonutChart from '../../constructionOverview/components/StatusDonutChart'
import StatusBarChart from '../../constructionOverview/components/StatusBarChart'
import MonthBarChart from './MonthBarChart'

function OverviewPanel({
  title,
  icon: Icon,
  cards,
  chartItems,
  monthChartItems,
  centerLabel,
  centerValue,
  loading,
  onOpenList,
  onCardClick,
  statsCols,
  isMobile = false,
  footer = null,
  header = null,
  compact = false,
  chartMode = 'status',
  onMonthClick,
  chartTitle,
  className = '',
  compactCards = false,
}) {
  const showCharts = !compact && (chartMode === 'month' ? monthChartItems?.length : chartItems?.length)

  return (
    <Card
      size="small"
      className={`construction-overview-section glass${isMobile ? ' is-mobile' : ''}${compact ? ' is-compact-panel' : ''} ${className}`.trim()}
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
      <Spin spinning={loading} wrapperClassName="mo-overview-spin">
        <div className={`construction-overview-panel-body${compact ? ' is-compact' : ''}`}>
          {header}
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
                compact={isMobile || compactCards || compact}
                onClick={onCardClick ? () => onCardClick(card) : undefined}
              />
            ))}
          </div>
          {showCharts && (
            <div className="construction-overview-charts">
              {chartTitle ? <div className="mo-overview-chart-title">{chartTitle}</div> : null}
              {chartMode === 'month' ? (
                <div className={`construction-overview-chart-box is-month${isMobile ? ' is-mobile' : ''}`}>
                  <MonthBarChart
                    items={monthChartItems}
                    fillHeight={!isMobile}
                    onMonthClick={onMonthClick}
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
          )}
          {footer}
        </div>
      </Spin>
    </Card>
  )
}

export default OverviewPanel
