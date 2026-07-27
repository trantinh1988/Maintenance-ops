import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { PlusOutlined } from '@ant-design/icons'
import { useAuthStore } from '../../store/authStore'
import { hasPermission } from '../../utils/permissions'
import { QUICK_ACTIONS } from './constants'
import './quickActionFab.css'

/**
 * Floating Action Button + Speed Dial (Sự cố / Sửa chữa / Bảo trì).
 * Portal → document.body. Callbacks tùy chọn; nếu thiếu sẽ không gắn handler.
 *
 * @param {Function} [openIncidentModal]
 * @param {Function} [openRepairModal]
 * @param {Function} [openMaintenanceModal]
 * @param {boolean}  [visible=true]
 */
export default function QuickActionFAB({
  openIncidentModal,
  openRepairModal,
  openMaintenanceModal,
  visible = true,
}) {
  const user = useAuthStore((s) => s.user)
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const [open, setOpen] = useState(false)

  const callbacks = useMemo(
    () => ({
      openIncidentModal,
      openRepairModal,
      openMaintenanceModal,
    }),
    [openIncidentModal, openRepairModal, openMaintenanceModal],
  )

  const actions = useMemo(
    () =>
      QUICK_ACTIONS.filter((action) => {
        if (!hasPermission(user, action.module, 'create')) return false
        return typeof callbacks[action.callbackProp] === 'function'
      }),
    [user, callbacks],
  )

  const close = useCallback(() => setOpen(false), [])
  const toggle = useCallback(() => setOpen((v) => !v), [])

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, close])

  const handleAction = useCallback(
    (action) => {
      close()
      const fn = callbacks[action.callbackProp]
      fn?.()
    },
    [callbacks, close],
  )

  if (!visible || !isAuthenticated || actions.length === 0) return null
  if (typeof document === 'undefined') return null

  const node = (
    <>
      {open ? (
        <button
          type="button"
          className="qaf-backdrop"
          aria-label="Đóng menu thao tác nhanh"
          onClick={close}
        />
      ) : null}

      <div className={`qaf-root${open ? ' is-open' : ''}`}>
        <ul className="qaf-satellites" aria-hidden={!open}>
          {actions.map((action, index) => {
            const Icon = action.Icon
            return (
              <li
                key={action.key}
                className="qaf-sat"
                data-i={String(index)}
              >
                <span className="qaf-sat-label">{action.label}</span>
                <button
                  type="button"
                  className="qaf-sat-btn"
                  style={{
                    background: action.color,
                    '--qaf-shadow': action.shadow,
                  }}
                  aria-label={action.label}
                  tabIndex={open ? 0 : -1}
                  onClick={() => handleAction(action)}
                >
                  <Icon />
                </button>
              </li>
            )
          })}
        </ul>

        <button
          type="button"
          className={`qaf-main${open ? ' is-open' : ''}`}
          aria-label={open ? 'Đóng thao tác nhanh' : 'Thao tác nhanh'}
          aria-expanded={open}
          aria-haspopup="menu"
          onClick={toggle}
        >
          <span className="qaf-main-icon">
            <PlusOutlined />
          </span>
        </button>
      </div>
    </>
  )

  return createPortal(node, document.body)
}
