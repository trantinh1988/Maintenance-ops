/**
 * Khung card mobile dùng chung — border-trái theo trạng thái.
 * children: nội dung; actions: hàng nút footer (tuỳ chọn).
 */
const MaintenanceMobileCard = ({
  borderColor = 'var(--app-border-strong)',
  selected = false,
  onClick,
  children,
  actions,
  className = '',
}) => (
  <div
    className={`mnt-m-card${selected ? ' is-selected' : ''}${className ? ` ${className}` : ''}`}
    style={{ borderLeftColor: borderColor }}
    onClick={onClick}
    role={onClick ? 'button' : undefined}
    tabIndex={onClick ? 0 : undefined}
    onKeyDown={
      onClick
        ? (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onClick(e)
            }
          }
        : undefined
    }
  >
    {children}
    {actions ? (
      <div className="mnt-m-card-actions" onClick={(e) => e.stopPropagation()}>
        {actions}
      </div>
    ) : null}
  </div>
)

export default MaintenanceMobileCard
