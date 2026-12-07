<<<<<<< HEAD
import { Navigate, Route, Routes, useParams } from "react-router-dom";
=======
import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import LandingPage from './modules/group-a/pages/LandingPage';
import Login from './modules/group-a/pages/auth/Login';
import Register from './modules/group-a/pages/auth/Register';
import JoinInvitation from './modules/group-a/pages/JoinInvitation';
import ForgotPassword from './modules/group-a/pages/auth/ForgotPassword';
import ResetPassword from './modules/group-a/pages/auth/ResetPassword';
import { GlobalLayout, PublicOnly, RequireRole } from './components/layout/GlobalLayout';
import Catalogue from './modules/group-b/pages/Catalogue';
import MaterialDetails from './modules/group-b/pages/MaterialDetails';
import OrganisationOverview from './modules/group-b/pages/OrganisationOverview';
import ManageMaterials from './modules/group-b/pages/ManageMaterials';
import Members from './modules/group-b/pages/Members';
import UploadMaterial from './modules/group-b/pages/UploadMaterial';
import Dashboard from './modules/group-c/pages/user/Dashboard';
import Favourites from './modules/group-c/pages/user/Favourites';
import ReadingHistory from './modules/group-c/pages/user/ReadingHistory';
import NotesAndBookmarks from './modules/group-c/pages/user/NotesAndBookmarks';
import Profile from './modules/group-c/pages/user/Profile';
import Settings from './modules/group-c/pages/user/Settings';
import Support from './modules/group-c/pages/user/Support';
import OfflineNotice from './components/layout/OfflineNotice';
import { OfflineSyncBridge } from './components/offline/OfflineSyncBridge';
import { OfflineActionsProvider } from './modules/group-c/components/user/OfflineActionsContext';
import Reader from './modules/group-c/pages/user/Reader';
import OfflineLibrary from './pages/user/OfflineLibrary';
import OfflineViewer from './pages/user/OfflineViewer';
import PlatformDashboard from './pages/platform/PlatformDashboard';
import PlatformOrganisations from './pages/platform/PlatformOrganisations';
import OrganisationRequestReview from './pages/platform/OrganisationRequestReview';
import OrganisationRequestResponse from './pages/public/OrganisationRequestResponse';
import { OrganisationRegistration } from './modules/nathan/pages/public/OrganisationRegistration';
>>>>>>> 9936a65 (Token system)

import LandingPage from "./modules/group-a/pages/LandingPage";
import Login from "./modules/group-a/pages/auth/Login";
import Register from "./modules/group-a/pages/auth/Register";
import ForgotPassword from "./modules/group-a/pages/auth/ForgotPassword";
import ResetPassword from "./modules/group-a/pages/auth/ResetPassword";

import {
  GlobalLayout,
  PublicOnly,
  RequireRole,
} from "./components/layout/GlobalLayout";

import Catalogue from "./modules/group-b/pages/Catalogue";
import MaterialDetails from "./modules/group-b/pages/MaterialDetails";
import OrganisationOverview from "./modules/group-b/pages/OrganisationOverview";
import ManageMaterials from "./modules/group-b/pages/ManageMaterials";
import Members from "./modules/group-b/pages/Members";
import UploadMaterial from "./modules/group-b/pages/UploadMaterial";

import Dashboard from "./modules/group-c/pages/user/Dashboard";
import Favourites from "./modules/group-c/pages/user/Favourites";
import ReadingHistory from "./modules/group-c/pages/user/ReadingHistory";
import NotesAndBookmarks from "./modules/group-c/pages/user/NotesAndBookmarks";
import Profile from "./modules/group-c/pages/user/Profile";
import Settings from "./modules/group-c/pages/user/Settings";
import Support from "./modules/group-c/pages/user/Support";
import Reader from "./modules/group-c/pages/user/Reader";

import OfflineNotice from "./components/layout/OfflineNotice";
import { OfflineSyncBridge } from "./components/offline/OfflineSyncBridge";
import { OfflineActionsProvider } from "./modules/group-c/components/user/OfflineActionsContext";

import OfflineLibrary from "./pages/user/OfflineLibrary";
import OfflineViewer from "./pages/user/OfflineViewer";

import ComponentShowcase from "./pages/dev/ComponentShowcase";

import PlatformDashboard from "./pages/platform/PlatformDashboard";
import PlatformOrganisations from "./pages/platform/PlatformOrganisations";
import OrganisationRequestReview from "./pages/platform/OrganisationRequestReview";

import OrganisationRequestResponse from "./pages/public/OrganisationRequestResponse";
import { OrganisationRegistration } from "./modules/nathan/pages/public/OrganisationRegistration";

/**
 * Old /offline-reader links now open in the main Reader.
 */
function OfflineReaderRedirect() {
  const { id = "" } = useParams();

  return <Navigate to={`/user/reader/${encodeURIComponent(id)}`} replace />;
}

export default function App() {
<<<<<<< HEAD
  return (
    <>
      <OfflineNotice />
      <OfflineSyncBridge />

      <Routes>
        {/* Public pages */}
        <Route path="/" element={<LandingPage />} />

        {/* Authentication */}
        <Route
          path="/login"
          element={
            <PublicOnly>
              <Login />
            </PublicOnly>
          }
        />

        <Route
          path="/register"
          element={
            <PublicOnly>
              <Register />
            </PublicOnly>
          }
        />

        {/* Old per-role links redirect to shared authentication pages */}
        <Route
          path="/personal/login"
          element={<Navigate to="/login" replace />}
        />

        <Route
          path="/organisation/login"
          element={<Navigate to="/login" replace />}
        />

        <Route
          path="/platform/login"
          element={<Navigate to="/login" replace />}
        />

        <Route
          path="/personal/register"
          element={<Navigate to="/register" replace />}
        />

        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />

        {/* Organisation registration */}
        <Route
          path="/organisation-registration"
          element={<OrganisationRegistration />}
        />

        <Route
          path="/organisation-request-response"
          element={<OrganisationRequestResponse />}
        />

        {/* Application pages */}
        <Route element={<GlobalLayout />}>
          {/* ========================================= */}
          {/* Group C - End User Dashboard              */}
          {/* ========================================= */}

          <Route
            path="/user/dashboard"
            element={
              <RequireRole role="end_user">
                <OfflineActionsProvider>
                  <Dashboard />
                </OfflineActionsProvider>
              </RequireRole>
            }
          />

          {/* Keep the old dashboard URL working */}
          <Route
            path="/dashboard"
            element={<Navigate to="/user/dashboard" replace />}
          />

          {/* ========================================= */}
          {/* Group B - Catalogue                       */}
          {/* ========================================= */}

          <Route path="/catalogue" element={<Catalogue />} />
          <Route path="/material/:id" element={<MaterialDetails />} />

          {/* ========================================= */}
          {/* Group C - Favourites                     */}
          {/* ========================================= */}

          <Route
            path="/user/my-library"
            element={
              <RequireRole role="end_user">
                <OfflineActionsProvider>
                  <Favourites />
                </OfflineActionsProvider>
              </RequireRole>
            }
          />

          <Route
            path="/user/favourites"
            element={
              <RequireRole role="end_user">
                <OfflineActionsProvider>
                  <Favourites />
                </OfflineActionsProvider>
              </RequireRole>
            }
          />

          {/* ========================================= */}
          {/* Group C - Reading History                */}
          {/* ========================================= */}

          <Route
            path="/user/history"
            element={
              <RequireRole role="end_user">
                <ReadingHistory />
              </RequireRole>
            }
          />

          {/* ========================================= */}
          {/* Group C - Notes and Bookmarks             */}
          {/* ========================================= */}

          <Route
            path="/user/notes-bookmarks"
            element={
              <RequireRole role="end_user">
                <NotesAndBookmarks />
              </RequireRole>
            }
          />

          {/* ========================================= */}
          {/* Group C - Profile, Settings and Support   */}
          {/* ========================================= */}

          <Route
            path="/user/profile"
            element={
              <RequireRole role="end_user">
                <Profile />
              </RequireRole>
            }
          />

          <Route
            path="/user/settings"
            element={
              <RequireRole role="end_user">
                <Settings />
              </RequireRole>
            }
          />

          <Route
            path="/user/support"
            element={
              <RequireRole role="end_user">
                <Support />
              </RequireRole>
            }
          />

          {/* ========================================= */}
          {/* Group C - Reader                          */}
          {/* ========================================= */}

          <Route
            path="/user/reader/:id"
            element={
              <RequireRole role="end_user">
                <Reader />
              </RequireRole>
            }
          />

          {/* ========================================= */}
          {/* Offline functionality                    */}
          {/* ========================================= */}

          <Route
            path="/offline-library"
            element={
              <RequireRole role="end_user">
                <OfflineLibrary />
              </RequireRole>
            }
          />

          <Route
            path="/offline-library/downloads"
            element={
              <RequireRole role="end_user">
                <Navigate to="/offline-library" replace />
              </RequireRole>
            }
          />

          <Route
            path="/offline-viewer/:id"
            element={
              <RequireRole role="end_user">
                <OfflineViewer />
              </RequireRole>
            }
          />

          <Route
            path="/offline-reader/:id"
            element={<OfflineReaderRedirect />}
          />

          {/* ========================================= */}
          {/* Group B - Organisation Management        */}
          {/* ========================================= */}

          <Route
            path="/manage"
            element={
              <RequireRole role="admin">
                <OrganisationOverview />
              </RequireRole>
            }
          />

          <Route
            path="/manage/materials"
            element={
              <RequireRole role="admin">
                <ManageMaterials />
              </RequireRole>
            }
          />

          {/* Compatible alias for Group B dashboard links */}
          <Route
            path="/manage/table"
            element={
              <RequireRole role="admin">
                <ManageMaterials />
              </RequireRole>
            }
          />

          <Route
            path="/manage/members"
            element={
              <RequireRole role="admin">
                <Members />
              </RequireRole>
            }
          />

          <Route
            path="/upload"
            element={
              <RequireRole role="admin">
                <UploadMaterial />
              </RequireRole>
            }
          />

          {/* ========================================= */}
          {/* Platform Manager                         */}
          {/* ========================================= */}

          <Route
            path="/platform"
            element={
              <RequireRole role="platform_manager">
                <PlatformDashboard />
              </RequireRole>
            }
          />

          <Route
            path="/platform/dashboard"
            element={
              <RequireRole role="platform_manager">
                <PlatformDashboard />
              </RequireRole>
            }
          />

          <Route
            path="/platform/organisations"
            element={
              <RequireRole role="platform_manager">
                <PlatformOrganisations />
              </RequireRole>
            }
          />

          <Route
            path="/platform/requests"
            element={
              <RequireRole role="platform_manager">
                <OrganisationRequestReview />
              </RequireRole>
            }
          />

          {/* Development */}
          <Route path="/showcase" element={<ComponentShowcase />} />
        </Route>

        {/* Unknown routes */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
=======
  return <>
  <OfflineNotice />
  <OfflineSyncBridge />
  <Routes>
    <Route path="/" element={<LandingPage />} />
    {/* One login and one registration form for everyone; the backend decides the role and landing area. */}
    <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
    <Route path="/register" element={<PublicOnly><Register /></PublicOnly>} />
    {/* Old per-role links (emails, bookmarks, Supabase redirects) keep working. */}
    <Route path="/personal/login" element={<Navigate to="/login" replace />} />
    <Route path="/organisation/login" element={<Navigate to="/login" replace />} />
    <Route path="/platform/login" element={<Navigate to="/login" replace />} />
    <Route path="/personal/register" element={<Navigate to="/register" replace />} />
    <Route path="/forgot-password" element={<ForgotPassword />} />
    <Route path="/reset-password" element={<ResetPassword />} />
    {/* Invitation links: open to everyone; membership is only created after sign-in and an explicit Join. */}
    <Route path="/join/:code" element={<JoinInvitation />} />
    <Route path="/organisation-registration" element={<OrganisationRegistration />} />
    <Route path="/organisation-request-response" element={<OrganisationRequestResponse />} />

    <Route element={<GlobalLayout />}>
      <Route path="/dashboard" element={<RequireRole role="end_user"><OfflineActionsProvider><Dashboard /></OfflineActionsProvider></RequireRole>} />
      <Route path="/catalogue" element={<Catalogue />} />
      <Route path="/material/:id" element={<MaterialDetails />} />
      <Route path="/user/my-library" element={<RequireRole role="end_user"><OfflineActionsProvider><Favourites /></OfflineActionsProvider></RequireRole>} />
      <Route path="/user/favourites" element={<RequireRole role="end_user"><OfflineActionsProvider><Favourites /></OfflineActionsProvider></RequireRole>} />
      <Route path="/user/history" element={<RequireRole role="end_user"><ReadingHistory /></RequireRole>} />
      <Route path="/user/notes-bookmarks" element={<RequireRole role="end_user"><NotesAndBookmarks /></RequireRole>} />
      <Route path="/user/profile" element={<RequireRole role="end_user"><Profile /></RequireRole>} />
      <Route path="/user/settings" element={<RequireRole role="end_user"><Settings /></RequireRole>} />
      <Route path="/user/support" element={<RequireRole role="end_user"><Support /></RequireRole>} />
      <Route path="/user/reader/:id" element={<RequireRole role="end_user"><Reader /></RequireRole>} />
      <Route path="/offline-library" element={<RequireRole role="end_user"><OfflineLibrary /></RequireRole>} />
      <Route path="/offline-library/downloads" element={<RequireRole role="end_user"><Navigate to="/offline-library" replace /></RequireRole>} />
      <Route path="/offline-viewer/:id" element={<RequireRole role="end_user"><OfflineViewer /></RequireRole>} />
      <Route path="/offline-reader/:id" element={<OfflineReaderRedirect />} />
      <Route path="/manage" element={<RequireRole role="admin"><OrganisationOverview /></RequireRole>} />
      <Route path="/manage/materials" element={<RequireRole role="admin"><ManageMaterials /></RequireRole>} />
      {/* Group B's updated dashboard links to /manage/table; keep it as a compatible alias. */}
      <Route path="/manage/table" element={<RequireRole role="admin"><ManageMaterials /></RequireRole>} />
      <Route path="/manage/members" element={<RequireRole role="admin"><Members /></RequireRole>} />
      <Route path="/upload" element={<RequireRole role="admin"><UploadMaterial /></RequireRole>} />
      <Route path="/platform" element={<RequireRole role="platform_manager"><PlatformDashboard /></RequireRole>} />
      <Route path="/platform/dashboard" element={<RequireRole role="platform_manager"><PlatformDashboard /></RequireRole>} />
      <Route path="/platform/organisations" element={<RequireRole role="platform_manager"><PlatformOrganisations /></RequireRole>} />
      <Route path="/platform/requests" element={<RequireRole role="platform_manager"><OrganisationRequestReview /></RequireRole>} />
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>
  </>;
>>>>>>> 9936a65 (Token system)
}
