/**
 * ============================================================
 * MODULE CONFIG — derived from navigationConfig.js
 * ============================================================
 *
 * KHÔNG thêm module thủ công tại đây.
 * Thêm Menu / Trang → chỉnh NAVIGATION_TREE (mỗi trang 1 module riêng).
 * ============================================================
 */

import {
  deriveModuleDefinitions,
  derivePermissionMatrixTree,
  flattenPermissionModules,
} from './navigationConfig'

export const MODULE_DEFINITIONS = deriveModuleDefinitions()

export const MODULE_ACTIONS = Object.fromEntries(
  MODULE_DEFINITIONS.map((m) => [m.key, m.actions])
)

/** Modules chỉ dành cho admin/manager (HR, Hệ thống) — derive từ adminOnly. */
export const ADMIN_ONLY_MODULES = MODULE_DEFINITIONS
  .filter((m) => m.adminOnly)
  .map((m) => m.key)

/**
 * Map: route path → module key
 */
export const MODULE_MENU_MAP = (() => {
  const map = {}
  MODULE_DEFINITIONS.forEach((mod) => {
    mod.routes.forEach((route) => {
      map[route] = mod.key
    })
  })
  return map
})()

/**
 * Cây phân quyền theo cấp menu (mỗi leaf = 1 module riêng).
 */
export const PERMISSION_MATRIX_TREE = derivePermissionMatrixTree()

/**
 * Danh sách module phẳng.
 */
export const PERMISSION_MATRIX_MODULES = flattenPermissionModules(PERMISSION_MATRIX_TREE).map((m) => ({
  key: m.key,
  label: m.label,
  iconName: m.iconName,
  permissions: m.permissions,
}))
