/** Người phụ trách có lịch hôm nay: số việc, chưa cập nhật, quá hạn. Bấm để lọc theo người. */
export default function PeoplePanel({ people, activeId, onPick }) {
  if (!people.length) return null
  return (
    <section className="task-people" aria-label="Người phụ trách hôm nay">
      <header className="task-people__head">
        <strong>Người phụ trách hôm nay</strong>
        <em>{people.length} người</em>
      </header>
      <div className="task-people__list">
        {people.map((person) => {
          const active = String(activeId) === String(person.id)
          return (
            <button
              key={person.id}
              type="button"
              className={`task-person${active ? ' is-active' : ''}${person.overdue ? ' is-overdue' : ''}`}
              aria-pressed={active}
              onClick={() => onPick(active ? '' : person.id)}
            >
              <strong>{person.name}</strong>
              <em>
                {person.jobs} việc hôm nay · {person.siteCount} công trình
              </em>
              <span className="task-person__flags">
                {person.overdue ? <b className="is-danger">{person.overdue} quá hạn</b> : null}
                {person.stale ? <b className="is-warning">{person.stale} chưa cập nhật</b> : null}
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
