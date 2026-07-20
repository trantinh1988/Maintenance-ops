import { createContext, useContext } from 'react'

export const MaintenancePageContext = createContext(null)

export function useMaintenancePage() {
  const ctx = useContext(MaintenancePageContext)
  if (!ctx) {
    throw new Error('useMaintenancePage must be used within MaintenancePageContext.Provider')
  }
  return ctx
}
