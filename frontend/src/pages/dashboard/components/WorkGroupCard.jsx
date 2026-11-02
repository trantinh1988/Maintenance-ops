import { Skeleton } from 'antd'
import { CheckCircleFilled, RightOutlined } from '@ant-design/icons'
import { TONE } from '../../../theme'

/**
 * Thẻ một nhóm việc trên trang Hôm nay (dữ liệu `workGroups` trong dashboardModel):
 *   đầu thẻ  — tên nhóm + số chính trung tính (bấm mở danh sách);
 *   giữa     — các dòng cần xử lý (đỏ / cam, chỉ dòng có số), mỗi dòng bấm được, có chữ hành động bên phải;
 *              không có gì → một dòng xanh "Ổn";
 *   chân thẻ — số trung tính phụ.
 * Viền trên = tông nặng nhất của nhóm. Không gradient, không nhấc khi hover.
 */
const WorkGroupCard = ({ group, icon, loading, onGo }) => {
  if (loading) {
    return (
      <div className="dash-wg">
        <Skeleton active title={{ width: '50%' }} paragraph={{ rows: 3 }} />
      </div>
    )
  }
  const tone = TONE[group.tone] || TONE.neutral
  return (
    <section className="dash-wg" style={{ '--wg-tone': tone.color }} aria-label={group.title}>
      <button type="button" className="dash-wg-head" onClick={() => onGo(group.path)}>
        <span className="dash-wg-title">
          <span className="dash-wg-icon">{icon}</span>
          {group.title}
          {group.year && <span className="dash-wg-year">{group.year}</span>}
        </span>
        <RightOutlined className="dash-wg-go" />
      </button>

      <button type="button" className="dash-wg-hero" onClick={() => onGo(group.hero.path)}>
        <span className="dash-wg-hero-value">{group.hero.value}</span>
        <span className="dash-wg-hero-label">{group.hero.label}</span>
      </button>

      <div className="dash-wg-alerts">
        {group.alerts.length === 0 ? (
          <div className="dash-wg-ok">
            <CheckCircleFilled /> Không có việc quá hạn
          </div>
        ) : (
          group.alerts.map((a) => (
            <button
              key={a.key}
              type="button"
              className={`dash-wg-alert is-${a.tone}`}
              style={{ '--al-tone': (TONE[a.tone] || TONE.neutral).color, '--al-bg': (TONE[a.tone] || TONE.neutral).bg }}
              onClick={() => onGo(a.path)}
            >
              <span className="dash-wg-alert-count">{a.count}</span>
              <span className="dash-wg-alert-text">
                <span className="dash-wg-alert-label">{a.label}</span>
                {a.hint && <span className="dash-wg-alert-hint">{a.hint}</span>}
              </span>
              <span className="dash-wg-alert-action">
                {a.action} <RightOutlined />
              </span>
            </button>
          ))
        )}
      </div>

      {group.stats.length > 0 && (
        <div className="dash-wg-stats">
          {group.stats.map((s) => (
            s.path ? (
              <button key={s.key} type="button" className="dash-wg-stat" onClick={() => onGo(s.path)}>
                {s.label} <b>{s.value}</b>
              </button>
            ) : (
              <span key={s.key} className="dash-wg-stat is-static">
                {s.label} <b>{s.value}</b>
              </span>
            )
          ))}
        </div>
      )}
    </section>
  )
}

export default WorkGroupCard
