const DetailFields = ({ items = [], columns = 2 }) => {
  const visible = items.filter((item) => item && item.show !== false)
  if (!visible.length) return null

  return (
    <dl
      className={`dashboard-detail-fields${columns === 1 ? ' is-one-col' : ''}`}
    >
      {visible.map((item) => (
        <div
          key={item.key || item.label}
          className={`dashboard-detail-field${item.span === 2 ? ' is-full' : ''}`}
        >
          <dt>{item.label}</dt>
          <dd>{item.value ?? '-'}</dd>
        </div>
      ))}
    </dl>
  )
}

export const DetailSection = ({ title, children, className = '' }) => {
  if (children == null || children === false) return null
  return (
    <section className={`dashboard-detail-section ${className}`.trim()}>
      {title ? <div className="dashboard-detail-section__title">{title}</div> : null}
      <div className="dashboard-detail-section__body">{children}</div>
    </section>
  )
}

export const DetailNote = ({ children }) => {
  if (!children) return <span className="dashboard-detail-muted">-</span>
  return <div className="dashboard-detail-note">{children}</div>
}

export const DetailPeople = ({ names = [], emptyText = 'Chưa phân công' }) => {
  const list = (Array.isArray(names) ? names : [names])
    .map((u) => {
      if (typeof u === 'string') return u
      if (!u) return null
      const base = u.user_name || u.name
      if (!base) return null
      if (!u.shift) return base
      const badge = u.shift === 'am' ? 'S' : u.shift === 'pm' ? 'C' : u.shift === 'full' ? 'F' : null
      return badge ? `${base} (${badge})` : base
    })
    .filter(Boolean)

  if (!list.length) {
    return <span className="dashboard-detail-muted">{emptyText}</span>
  }

  return (
    <ul className="dashboard-detail-people">
      {list.map((name) => (
        <li key={name}>{name}</li>
      ))}
    </ul>
  )
}

export default DetailFields
