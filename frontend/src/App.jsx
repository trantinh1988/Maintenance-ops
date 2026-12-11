import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { expandShortLink } from './utils/shortLink'
import { useEffect, lazy } from 'react'
import AppLayout from './components/Layout/AppLayout'
import Login from './pages/Login'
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

// Mỗi trang tách thành chunk riêng — chỉ tải khi mở trang. <Suspense> đặt quanh <Outlet> trong AppLayout.
const Dashboard = lazy(() => import('./pages/Dashboard'))
const EventsPage = lazy(() => import('./pages/events/EventsPage'))
const AnnouncementsPage = lazy(() => import('./pages/announcements/AnnouncementsPage'))
const CustomersPage = lazy(() => import('./pages/customers/CustomersPage'))
const CustomerDetailPage = lazy(() => import('./pages/customers/CustomerDetailPage'))
const Buildings = lazy(() => import('./pages/Buildings'))
const BuildingDashboard = lazy(() => import('./pages/BuildingDashboard'))
const BuildingActivityPage = lazy(() => import('./pages/buildings/BuildingActivityPage'))
const SystemDetails = lazy(() => import('./pages/SystemDetails'))
const Equipment = lazy(() => import('./pages/Equipment'))
const Reports = lazy(() => import('./pages/Reports'))
const Assignments = lazy(() => import('./pages/Assignments'))
const AssignmentsIncidentRedirect = lazy(() => import('./pages/assignments/AssignmentsIncidentRedirect'))
const ConstructionWork = lazy(() => import('./pages/ConstructionWork'))
const TasksPage = lazy(() => import('./pages/tasks/TasksPage'))
const AssistantRedirect = lazy(() => import('./features/dataAssistant/AssistantRedirect'))
const Incidents = lazy(() => import('./pages/Incidents'))
const Repairs = lazy(() => import('./pages/Repairs'))
const Users = lazy(() => import('./pages/Users'))
const AdminUsers = lazy(() => import('./pages/AdminUsers'))
const EmployeeUsers = lazy(() => import('./pages/EmployeeUsers'))
const HRManagement = lazy(() => import('./pages/hr/HRManagement'))
const AttendancePage = lazy(() => import('./pages/hr/AttendancePage'))
const OvertimeSettingsPage = lazy(() => import('./pages/hr/otSettings/OvertimeSettingsPage'))
const OtReviewPage = lazy(() => import('./pages/hr/otReview/OtReviewPage'))
const OtBoardPage = lazy(() => import('./pages/hr/otBoard/OtBoardPage'))
const TravelAllowancePage = lazy(() => import('./pages/hr/travelAllowance/TravelAllowancePage'))
const MaterialsPage = lazy(() => import('./pages/hr/MaterialsPage'))
const ResourcesPage = lazy(() => import('./pages/resources'))
const SystemConfigPage = lazy(() => import('./pages/resources/SystemConfigPage'))
const ToolsPage = lazy(() => import('./pages/tools/ToolsPage'))
const PdfConvertPage = lazy(() => import('./pages/tools/PdfConvertPage'))
const Backup = lazy(() => import('./pages/Backup'))
const Log = lazy(() => import('./pages/Log'))
const SystemHost = lazy(() => import('./pages/SystemHost'))
const TelegramSettingsPage = lazy(() => import('./pages/TelegramSettingsPage'))
const SystemSettingsPage = lazy(() => import('./pages/SystemSettingsPage'))
const Projects = lazy(() => import('./pages/Projects'))
const ProjectDetail = lazy(() => import('./pages/ProjectDetail'))
const Maintenance = lazy(() => import('./pages/Maintenance'))
const MaintenanceHistory = lazy(() => import('./pages/MaintenanceHistory'))
const MaintenanceReports = lazy(() => import('./pages/MaintenanceReports'))
const WarrantyProjects = lazy(() => import('./pages/WarrantyProjects'))
const ConstructionOverview = lazy(() => import('./pages/constructionOverview'))
const IncidentsRepairsOverview = lazy(() => import('./pages/incidentsRepairsOverview'))
const WorkReportPage = lazy(() => import('./pages/workReport/WorkReportPage'))
const MaintenanceOverview = lazy(() => import('./pages/maintenanceOverview'))
const HrOverview = lazy(() => import('./pages/hrOverview'))

/** Link ngắn của tin Zalo /t/<mã> → đường dẫn đầy đủ (utils/shortLink.js); mã sai → trang chủ. */
function ShortLinkRedirect() {
  const { code } = useParams()
  return <Navigate to={expandShortLink(code) || '/'} replace />
}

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
        <Route path="/t/:code" element={<ShortLinkRedirect />} />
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
          <Route path="customers" element={<CustomersPage />} />
          <Route path="customers/:customerId" element={<CustomerDetailPage />} />
          <Route path="equipment/category" element={<Navigate to="/equipment" replace />} />
          <Route path="equipment/type" element={<Navigate to="/equipment" replace />} />
          <Route path="equipment/history" element={<Navigate to="/equipment" replace />} />
          <Route path="equipment/plans" element={<Navigate to="/equipment" replace />} />
          <Route path="equipment/files" element={<Navigate to="/equipment" replace />} />
          
          {/* Maintenance Routes */}
          <Route
            path="maintenance/overview"
            element={
              <MaintenanceOverview />
            }
          />
          <Route path="maintenance" element={<Maintenance />} />
          <Route path="maintenance/projects" element={<Maintenance />} />
          <Route path="maintenance/warranty-projects" element={<WarrantyProjects />} />
          <Route path="maintenance/execution" element={<Navigate to="/maintenance" replace />} />
          <Route path="maintenance/history" element={<MaintenanceHistory />} />
          <Route path="maintenance/history/:id" element={<MaintenanceHistory />} />
          <Route path="maintenance/reports" element={<MaintenanceReports />} />
          <Route path="maintenance/plans" element={<Navigate to="/maintenance" replace />} />
          
          {/* Sự cố - Sửa chữa: Tổng quan + list */}
          <Route
            path="incidents-repairs/overview"
            element={
              <IncidentsRepairsOverview />
            }
          />
          <Route
            path="incidents-repairs"
            element={<Navigate to="/incidents-repairs/overview" replace />}
          />
          <Route path="work-report" element={<AdminRoute><WorkReportPage /></AdminRoute>} />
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
                <HrOverview />
              </AdminRoute>
            }
          />
          <Route path="hr" element={<AdminRoute><HRManagement /></AdminRoute>} />
          <Route path="hr/employees"   element={<AdminRoute><HRManagement /></AdminRoute>} />
          <Route path="hr/departments" element={<AdminRoute><HRManagement /></AdminRoute>} />
          <Route path="hr/attendance"  element={<AdminRoute><AttendancePage /></AdminRoute>} />
          <Route path="hr/ot-settings" element={<AdminRoute><OvertimeSettingsPage /></AdminRoute>} />
          <Route path="hr/ot-review" element={<AdminRoute><OtReviewPage /></AdminRoute>} />
          <Route path="hr/ot-board" element={<AdminRoute><OtBoardPage /></AdminRoute>} />
          <Route path="hr/travel-allowance" element={<AdminRoute><TravelAllowancePage /></AdminRoute>} />
          {/* Tạm ẩn KPI — chờ phát triển sau
          <Route path="hr/kpi"         element={<AdminRoute><KPIPage /></AdminRoute>} />
          */}

          <Route path="materials" element={<MaterialsPage />} />
          <Route path="events" element={<AdminRoute><EventsPage /></AdminRoute>} />
          <Route path="announcements" element={<AdminRoute><AnnouncementsPage /></AdminRoute>} />
          <Route path="hr/materials" element={<Navigate to="/materials" replace />} />
          <Route path="resources/system-config" element={<SystemConfigPage />} />
          <Route path="resources/tools" element={<ToolsPage />} />
          <Route path="resources/pdf-convert" element={<PdfConvertPage />} />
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
          <Route path="system/settings" element={<AdminRoute><SystemSettingsPage /></AdminRoute>} />
          
          {/* Assignments Routes */}
          <Route path="tasks" element={<TasksPage />} />
          {/* Trợ lý tra cứu: drawer trên header; PermissionRoute đã kiểm data_assistant.view */}
          <Route path="assistant" element={<AssistantRedirect />} />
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
              <ConstructionOverview />
            }
          />
          <Route
            path="construction-mgmt"
            element={<Navigate to="/construction-mgmt/overview" replace />}
          />
          <Route
            path="projects"
            element={
              <Projects />
            }
          />
          <Route
            path="projects/:id"
            element={
              <ProjectDetail />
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
          <Route path="buildings/:buildingId/activity" element={<BuildingActivityPage />} />
          <Route path="buildings/:buildingId/systems/:systemTypeId" element={<SystemDetails />} />
          
          {/* Legacy Routes - Redirect to new structure */}
          <Route path="personnel" element={<Navigate to="/assignments" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

export default App
