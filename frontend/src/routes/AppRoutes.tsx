import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { LoadingState } from '../components/LoadingState';
import { AppLayout } from '../layouts/AppLayout';
import { ProtectedRoute } from './ProtectedRoute';
import { RoleHomeRedirect } from './RoleHomeRedirect';

/**
 * Route tree. Every page is code-split; the shell stays mounted while a page
 * chunk loads. Guards live at the route level rather than inside pages so the
 * navigation chrome never renders for an area the session cannot reach.
 */

/* Auth & standalone */
const Login = lazy(() => import('../pages/auth/Login'));
const Unauthorized = lazy(() => import('../pages/Unauthorized'));
const NotFound = lazy(() => import('../pages/NotFound'));

/* Administration */
const CentralDashboard = lazy(() => import('../pages/super-admin/CentralDashboard'));
const OrganizationManagement = lazy(() => import('../pages/super-admin/OrganizationManagement'));
const BranchManagement = lazy(() => import('../pages/super-admin/BranchManagement'));
const BranchDetails = lazy(() => import('../pages/super-admin/BranchDetails'));
const DepartmentManagement = lazy(() => import('../pages/super-admin/DepartmentManagement'));
const UserManagement = lazy(() => import('../pages/super-admin/UserManagement'));
const RolesPermissions = lazy(() => import('../pages/super-admin/RolesPermissions'));
const OrganizationReports = lazy(() => import('../pages/super-admin/OrganizationReports'));
const AuditLogs = lazy(() => import('../pages/super-admin/AuditLogs'));
const SystemSettings = lazy(() => import('../pages/super-admin/SystemSettings'));

/* Branch workspace */
const BranchDashboard = lazy(() => import('../pages/branch/BranchDashboard'));
const PatientManagement = lazy(() => import('../pages/patients/PatientManagement'));
const PatientDetails = lazy(() => import('../pages/patients/PatientDetails'));
const AppointmentManagement = lazy(() => import('../pages/appointments/AppointmentManagement'));
const DoctorManagement = lazy(() => import('../pages/doctors/DoctorManagement'));
const ConsultationPage = lazy(() => import('../pages/consultations/ConsultationPage'));
const ConsultationDetail = lazy(() => import('../pages/consultations/ConsultationDetail'));
const LaboratoryPage = lazy(() => import('../pages/laboratory/LaboratoryPage'));
const PharmacyPage = lazy(() => import('../pages/pharmacy/PharmacyPage'));
const InventoryPage = lazy(() => import('../pages/inventory/InventoryPage'));
const SuppliersPage = lazy(() => import('../pages/inventory/SuppliersPage'));
const PurchaseOrdersPage = lazy(() => import('../pages/inventory/PurchaseOrdersPage'));
const StockTransfersPage = lazy(() => import('../pages/inventory/StockTransfersPage'));
const BillingPage = lazy(() => import('../pages/billing/BillingPage'));
const PaymentsPage = lazy(() => import('../pages/billing/PaymentsPage'));
const HrPage = lazy(() => import('../pages/hr/HrPage'));
const StaffPage = lazy(() => import('../pages/hr/StaffPage'));
const AttendancePage = lazy(() => import('../pages/hr/AttendancePage'));
const NotificationsPage = lazy(() => import('../pages/NotificationsPage'));
const BranchReports = lazy(() => import('../pages/reports/BranchReports'));
const Profile = lazy(() => import('../pages/Profile'));

const SUPER_ADMIN_ONLY = ['SUPER_ADMIN'] as const;
const ADMIN_AREA_ROLES = ['SUPER_ADMIN', 'ORGANIZATION_ADMIN'] as const;

export function AppRoutes() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
          <div className="w-full max-w-sm">
            <LoadingState label="Loading…" />
          </div>
        </div>
      }
    >
      <Routes>
        <Route path="/login" element={<Login />} />

        <Route element={<ProtectedRoute />}>
          <Route path="/unauthorized" element={<Unauthorized />} />

          <Route element={<AppLayout />}>
            <Route index element={<RoleHomeRedirect />} />

            {/* Administration — every child guards itself, because the
                organization-admin surface is narrower than the platform one. */}
            <Route path="admin">
              <Route element={<ProtectedRoute roles={SUPER_ADMIN_ONLY} />}>
                <Route index element={<CentralDashboard />} />
                <Route path="organizations" element={<OrganizationManagement />} />
                <Route path="branches" element={<BranchManagement />} />
                <Route path="branches/:id" element={<BranchDetails />} />
                <Route path="departments" element={<DepartmentManagement />} />
              </Route>

              <Route element={<ProtectedRoute roles={ADMIN_AREA_ROLES} />}>
                <Route path="users" element={<UserManagement />} />
                <Route path="roles" element={<RolesPermissions />} />
                <Route path="settings" element={<SystemSettings />} />
                <Route path="audit" element={<AuditLogs />} />
                <Route path="reports" element={<OrganizationReports />} />
              </Route>
            </Route>

            {/* Branch workspace — authenticated is the only requirement;
                module-level permissions are enforced per action/permission
                and by the backend. */}
            <Route path="branch">
              <Route index element={<BranchDashboard />} />
              <Route path="patients" element={<PatientManagement />} />
              <Route path="patients/:id" element={<PatientDetails />} />
              <Route path="appointments" element={<AppointmentManagement />} />
              <Route path="doctors" element={<DoctorManagement />} />
              <Route path="consultations" element={<ConsultationPage />} />
              <Route path="consultations/:id" element={<ConsultationDetail />} />
              <Route path="laboratory" element={<LaboratoryPage />} />
              <Route path="pharmacy" element={<PharmacyPage />} />
              <Route path="inventory" element={<InventoryPage />} />
              <Route path="suppliers" element={<SuppliersPage />} />
              <Route path="purchase-orders" element={<PurchaseOrdersPage />} />
              <Route path="transfers" element={<StockTransfersPage />} />
              <Route path="billing" element={<BillingPage />} />
              <Route path="payments" element={<PaymentsPage />} />
              <Route path="hr" element={<HrPage />} />
              <Route path="staff" element={<StaffPage />} />
              <Route path="attendance" element={<AttendancePage />} />
              <Route path="notifications" element={<NotificationsPage />} />
              <Route path="reports" element={<BranchReports />} />
              <Route path="profile" element={<Profile />} />
            </Route>
          </Route>

          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
