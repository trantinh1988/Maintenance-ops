import { BrowserRouter, Routes, Route, Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { useEffect, lazy, Suspense } from 'react'
import { Spin } from 'antd'
import AppLayout from './components/Layout/AppLayout'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Buildings from './pages/Buildings'
import BuildingDashboard from './pages/BuildingDashboard'
import SystemDetails from './pages/SystemDetails'
import Equipment from './pages/Equipment'
import Reports from './pages/Reports'
import Personnel from './pages/Personnel'
import Assignments from './pages/Assignments'
import AssignmentsIncidentRedirect from './pages/assignments/AssignmentsIncidentRedirect'
import ConstructionWork from './pages/ConstructionWork'
import TasksPage from './pages/tasks/TasksPage'
import Incidents from './pages/Incidents'
import Repairs from './pages/Repairs'
import Users from './pages/Users'
import AdminUsers from './pages/AdminUsers'
import EmployeeUsers from './pages/EmployeeUsers'
import HRManagement from './pages/hr/HRManagement'
import AttendancePage from './pages/hr/AttendancePage'
import MaterialsPage from './pages/hr/MaterialsPage'
import ResourcesPage from './pages/resources'
import SystemConfigPage from './pages/resources/SystemConfigPage'
import ToolsPage from './pages/tools/ToolsPage'
// Tạm ẩn KPI — chờ phát triển sau
// import KPIPage from './pages/hr/KPIPage'
import Backup from './pages/Backup'
import Log from './pages/Log'
import SystemHost from './pages/SystemHost'
import TelegramSettingsPage from './pages/TelegramSettingsPage'
import { useAuthStore } from './store/authStore'
import ProtectedRoute from './components/ProtectedRoute'
import AdminRoute from './components/AdminRoute'
import PermissionRoute from './components/PermissionRoute'
import { getDefaultRoute } from './utils/permissions'
import { safeReturnPath } from './utils/returnPath'

function LoginRoute() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const user = useAuthStore((state) => state.user)
  const location = useLocation()
  if (!isAuthenticated) return <Login />
  return <Navigate to={safeReturnPath(location.state?.from) || getDefaultRoute(user)} replace />
}

const Projects = lazy(() => import('./pages/Projects'))
const ProjectDetail = lazy(() => import('./pages/ProjectDetail'))
const Maintenance = lazy(() => import('./pages/Maintenance'))
const MaintenanceHistory = lazy(() => import('./pages/MaintenanceHistory'))
const MaintenanceReports = lazy(() => import('./pages/MaintenanceReports'))
const WarrantyProjects = lazy(() => import('./pages/WarrantyProjects'))
const ConstructionOverview = lazy(() => import('./pages/constructionOverview'))
const IncidentsRepairsOverview = lazy(() => import('./pages/incidentsRepairsOverview'))
const MaintenanceOverview = lazy(() => import('./pages/maintenanceOverview'))
const HrOverview = lazy(() => import('./pages/hrOverview'))

const PageLoader = () => (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 240 }}>
    <Spin size="large" />
  </div>
)

/** Legacy /repairs/revenue → /repairs?tab=revenue (giữ query). */
function RepairRevenueRedirect() {
  const [searchParams] = useSearchParams()
  const next = new URLSearchParams(searchParams)
  next.set('tab', 'revenue')
  return <Navigate to={`/repairs?${next.toString()}`} replace />
}

function App() {
  useEffect(() => {
    // localStorage persists across F5 but sessionStorage does not.
    // beforeunload always fires (both F5 and close), so we use this flag to tell them apart:
    //   F5:    beforeunload sets flag → page reloads → flag found on mount → was reload, keep auth
    //   Close: beforeunload sets flag → tab destroyed → next open is a fresh session,
    //          sessionStorage is empty so user must login anyway; backend auto-expires after 8h.
    const isReloading = localStorage.getItem('app_is_reloading')
    if (isReloading) {
      localStorage.removeItem('app_is_reloading')
      // F5 confirmed — Zustand will restore auth from sessionStorage; nothing else to do.
    }

    const handleBeforeUnload = () => {
      const { token, user } = useAuthStore.getState()
      if (!token || !user?.id) return
      // Mark as reloading. If this is F5, the flag survives to the next mount (above).
      // If this is a real close, the flag stays in localStorage but sessionStorage is gone,
      // so the user will just land on the login page naturally on next visit.
      localStorage.setItem('app_is_reloading', 'true')
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [])

  return (
    <BrowserRouter>
      <Routes>
        <Route 
          path="/login"
          element={<LoginRoute />}
        />
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <PermissionRoute>
                <AppLayout />
              </PermissionRoute>
            </ProtectedRoute>
          }
        >
          <Route index element={<Dashboard />} />
          
          {/* Equipment Routes */}
          <Route path="equipment" element={<Equipment />} />
          <Route path="equipment/category" element={<Navigate to="/equipment" replace />} />
          <Route path="equipment/type" element={<Navigate to="/equipment" replace />} />
          <Route path="equipment/history" element={<Navigate to="/equipment" replace />} />
          <Route path="equipment/plans" element={<Navigate to="/equipment" replace />} />
          <Route path="equipment/files" element={<Navigate to="/equipment" replace />} />
          
          {/* Maintenance Routes */}
          <Route
            path="maintenance/overview"
            element={
              <Suspense fallback={<PageLoader />}>
                <MaintenanceOverview />
              </Suspense>
            }
          />
          <Route path="maintenance" element={<Suspense fallback={<PageLoader />}><Maintenance /></Suspense>} />
          <Route path="maintenance/projects" element={<Suspense fallback={<PageLoader />}><Maintenance /></Suspense>} />
          <Route path="maintenance/warranty-projects" element={<Suspense fallback={<PageLoader />}><WarrantyProjects /></Suspense>} />
          <Route path="maintenance/execution" element={<Navigate to="/maintenance" replace />} />
          <Route path="maintenance/history" element={<Suspense fallback={<PageLoader />}><MaintenanceHistory /></Suspense>} />
          <Route path="maintenance/history/:id" element={<Suspense fallback={<PageLoader />}><MaintenanceHistory /></Suspense>} />
          <Route path="maintenance/reports" element={<Suspense fallback={<PageLoader />}><MaintenanceReports /></Suspense>} />
          <Route path="maintenance/plans" element={<Navigate to="/maintenance" replace />} />
          
          {/* Sự cố - Sửa chữa: Tổng quan + list */}
          <Route
            path="incidents-repairs/overview"
            element={
              <Suspense fallback={<PageLoader />}>
                <IncidentsRepairsOverview />
              </Suspense>
            }
          />
          <Route
            path="incidents-repairs"
            element={<Navigate to="/incidents-repairs/overview" replace />}
          />
          <Route path="incidents" element={<Incidents />} />
          <Route path="incidents/list" element={<Incidents />} />
          
          {/* Repairs Routes - Module độc lập (+ tab Doanh thu) */}
          <Route path="repairs" element={<Repairs />} />
          <Route
            path="repairs/revenue"
            element={<RepairRevenueRedirect />}
          />          
          {/* Reports Routes */}
          <Route path="reports" element={<Reports />} />
          <Route path="reports/employee" element={<Reports />} />
          <Route path="reports/maintenance-completed" element={<Reports />} />
          <Route path="reports/maintenance-pending" element={<Reports />} />
          <Route path="reports/equipment" element={<Reports />} />
          
          {/* HR Management Routes */}
          <Route
            path="hr/overview"
            element={
              <AdminRoute>
                <Suspense fallback={<PageLoader />}>
                  <HrOverview />
                </Suspense>
              </AdminRoute>
            }
          />
          <Route path="hr" element={<AdminRoute><HRManagement /></AdminRoute>} />
          <Route path="hr/employees"   element={<AdminRoute><HRManagement /></AdminRoute>} />
          <Route path="hr/departments" element={<AdminRoute><HRManagement /></AdminRoute>} />
          <Route path="hr/attendance"  element={<AdminRoute><AttendancePage /></AdminRoute>} />
          {/* Tạm ẩn KPI — chờ phát triển sau
          <Route path="hr/kpi"         element={<AdminRoute><KPIPage /></AdminRoute>} />
          */}

          <Route path="materials" element={<MaterialsPage />} />
          <Route path="hr/materials" element={<Navigate to="/materials" replace />} />
          <Route path="resources/system-config" element={<SystemConfigPage />} />
          <Route path="resources/tools" element={<ToolsPage />} />
          <Route path="resources/operation" element={<ResourcesPage />} />
          <Route path="resources/technical" element={<ResourcesPage />} />
          <Route path="resources/system-info" element={<ResourcesPage />} />
          {/* Users Routes - Chỉ admin mới có quyền */}
          <Route path="users" element={<AdminRoute><Users /></AdminRoute>} />
          <Route path="users/admin" element={<AdminRoute><AdminUsers /></AdminRoute>} />
          <Route path="users/employee" element={<AdminRoute><EmployeeUsers /></AdminRoute>} />
          
          {/* Backup Routes - Chỉ admin mới có quyền */}
          <Route path="backup" element={<AdminRoute><Backup /></AdminRoute>} />
          
          {/* Log Routes - Chỉ admin mới có quyền */}
          <Route path="log" element={<AdminRoute><Log /></AdminRoute>} />
          <Route path="system/host" element={<AdminRoute><SystemHost /></AdminRoute>} />
          <Route path="system/telegram" element={<AdminRoute><TelegramSettingsPage /></AdminRoute>} />
          
          {/* Assignments Routes */}
          <Route path="tasks" element={<TasksPage />} />
          <Route path="assignments" element={<Assignments />} />
          <Route path="assignments/add" element={<Assignments />} />
          <Route path="assignments/list" element={<AssignmentsIncidentRedirect />} />
          <Route path="assignments/construction" element={<ConstructionWork />} />
          {/* Legacy Lịch công tác URL dưới Điều phối → redirect sang báo cáo */}
          <Route path="assignments/schedule" element={<Navigate to="/reports/employee" replace />} />
          
          {/* Project Management Routes — Quản lý công trình */}
          <Route
            path="construction-mgmt/overview"
            element={
              <Suspense fallback={<PageLoader />}>
                <ConstructionOverview />
              </Suspense>
            }
          />
          <Route
            path="construction-mgmt"
            element={<Navigate to="/construction-mgmt/overview" replace />}
          />
          <Route
            path="projects"
            element={
              <Suspense fallback={<PageLoader />}>
                <Projects />
              </Suspense>
            }
          />
          <Route
            path="projects/:id"
            element={
              <Suspense fallback={<PageLoader />}>
                <ProjectDetail />
              </Suspense>
            }
          />

          {/* Buildings/Project Management Routes */}
          <Route path="buildings" element={<Buildings />} />
          <Route path="buildings/category" element={<Buildings />} />
          <Route path="buildings/list" element={<Buildings />} />
          <Route path="buildings/dashboard" element={<Buildings />} />
          <Route path="buildings/monitoring" element={<Buildings />} />
          <Route path="buildings/maintenance-planning" element={<Navigate to="/maintenance" replace />} />
          <Route path="buildings/:buildingId/dashboard" element={<BuildingDashboard />} />
          <Route path="buildings/:buildingId/systems/:systemTypeId" element={<SystemDetails />} />
          
          {/* Legacy Routes - Redirect to new structure */}
          <Route path="personnel" element={<Navigate to="/assignments" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

export default App
