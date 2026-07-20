import OverviewStatCard from '../../constructionOverview/components/OverviewStatCard'

function OverviewKpiRow({ cards = [], cols, isMobile = false, compact = false }) {
  const className = [
    'construction-overview-stats',
    cols ? `is-row-${cols}` : '',
    isMobile ? 'is-mobile' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={className}>
      {cards.map((card) => (
        <OverviewStatCard
          key={card.key}
          title={card.title}
          value={card.value}
          color={card.color}
          icon={card.icon}
          compact={isMobile || compact}
          onClick={card.onClick}
        />
      ))}
    </div>
  )
}

export default OverviewKpiRow
