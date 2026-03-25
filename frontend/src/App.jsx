import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import AppLayout from './components/Layout/AppLayout'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Buildings from './pages/Buildings'
import BuildingDashboard from './pages/BuildingDashboard'
import SystemDetails from './pages/SystemDetails'
import Equipment from './pages/Equipment'
import Maintenance from './pages/Maintenance'
import MaintenanceExecution from './pages/MaintenanceExecution'
import MaintenanceHistory from './pages/MaintenanceHistory'
import MaintenanceReports from './pages/MaintenanceReports'
import WarrantyProjects from './pages/WarrantyProjects'
import Reports from './pages/Reports'
import Personnel from './pages/Personnel'
import Assignments from './pages/Assignments'
import ConstructionWork from './pages/ConstructionWork'
import Incidents from './pages/Incidents'
import Repairs from './pages/Repairs'
import RepairRevenue from './pages/RepairRevenue'
import Users from './pages/Users'
import AdminUsers from './pages/AdminUsers'
import EmployeeUsers from './pages/EmployeeUsers'
import Backup from './pages/Backup'
import Tasks from './pages/Tasks'
import TaskServiceHealth from './pages/TaskServiceHealth'
import TelegramBinding from './pages/TelegramBinding'
import TaskCreateCentral from './pages/TaskCreateCentral'
import TaskSchedulerSettings from './pages/TaskSchedulerSettings'
import { useAuthStore } from './store/authStore'
import ProtectedRoute from './components/ProtectedRoute'
import AdminRoute from './components/AdminRoute'

function App() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)

  return (
    <BrowserRouter>
      <Routes>
        <Route 
          path="/login" 
          element={!isAuthenticated ? <Login /> : <Navigate to="/" replace />} 
        />
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <AppLayout />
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
          <Route path="maintenance" element={<Maintenance />} />
          <Route path="maintenance/projects" element={<Maintenance />} />
          <Route path="maintenance/warranty-projects" element={<WarrantyProjects />} />
          <Route path="maintenance/execution" element={<MaintenanceExecution />} />
          <Route path="maintenance/history" element={<MaintenanceHistory />} />
          <Route path="maintenance/history/:id" element={<MaintenanceHistory />} />
          <Route path="maintenance/reports" element={<MaintenanceReports />} />
          <Route path="maintenance/plans" element={<Navigate to="/maintenance" replace />} />
          
          {/* Incidents Routes */}
          <Route path="incidents" element={<Incidents />} />
          <Route path="incidents/list" element={<Incidents />} />
          
          {/* Repairs Routes - Module độc lập */}
          <Route path="repairs" element={<Repairs />} />
          <Route path="repairs/revenue" element={<RepairRevenue />} />
          
          {/* Reports Routes */}
          <Route path="reports" element={<Reports />} />
          <Route path="reports/employee" element={<Reports />} />
          <Route path="reports/maintenance-completed" element={<Reports />} />
          <Route path="reports/maintenance-pending" element={<Reports />} />
          <Route path="reports/equipment" element={<Reports />} />
          
          {/* Users Routes - Chỉ admin mới có quyền */}
          <Route path="users" element={<AdminRoute><Users /></AdminRoute>} />
          <Route path="users/admin" element={<AdminRoute><AdminUsers /></AdminRoute>} />
          <Route path="users/employee" element={<AdminRoute><EmployeeUsers /></AdminRoute>} />
          
          {/* Backup Routes - Chỉ admin mới có quyền */}
          <Route path="backup" element={<AdminRoute><Backup /></AdminRoute>} />
          <Route path="system/task-scheduler" element={<AdminRoute><TaskSchedulerSettings /></AdminRoute>} />
          
          {/* Task microservice (FastAPI + queue) */}
          <Route path="tasks" element={<Tasks />} />
          <Route path="tasks/health" element={<TaskServiceHealth />} />
          <Route path="tasks/create" element={<TaskCreateCentral />} />
          <Route path="telegram-link" element={<TelegramBinding />} />

          {/* Assignments Routes */}
          <Route path="assignments" element={<Assignments />} />
          <Route path="assignments/add" element={<Assignments />} />
          <Route path="assignments/list" element={<Assignments />} />
          <Route path="assignments/construction" element={<ConstructionWork />} />
          <Route path="construction" element={<ConstructionWork />} />
          {/* Legacy Lịch công tác URL dưới Điều phối → redirect sang báo cáo */}
          <Route path="assignments/schedule" element={<Navigate to="/reports/employee" replace />} />
          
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
