import React, { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import ErrorBoundary from './components/ErrorBoundary';
import { ShopProvider } from './context/ShopContext';
import { ClientProvider } from './context/ClientContext';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Clients = lazy(() => import('./pages/Clients'));
const ClientProfile = lazy(() => import('./pages/ClientProfile'));
const SuperAdminView = lazy(() => import('./pages/SuperAdminView'));
const PublicBookingView = lazy(() => import('./pages/PublicBookingView'));
const TenantLoginView = lazy(() => import('./pages/TenantLoginView'));

const RouteLoader = () => (
  <div className="min-h-[100dvh] bg-[#0A0C0F] text-[#9CA3AF] flex items-center justify-center p-6 text-xs font-semibold">
    Cargando…
  </div>
);

function App() {
  return (
    <ErrorBoundary>
      <Router>
        <ShopProvider>
          <ClientProvider>
            <Suspense fallback={<RouteLoader />}>
              <Routes>
                {/* Standalone Public Client Booking Web (Outside Barber Hub) */}
                <Route path="/reservar" element={<PublicBookingView />} />
                <Route path="/r/:shopSlug" element={<PublicBookingView />} />

                {/* Standalone Super-Admin & Tenant Login Panels */}
                <Route path="/admin" element={<SuperAdminView />} />
                <Route path="/entrar" element={<TenantLoginView />} />

                {/* Private Barber Hub Core Routes */}
                <Route path="/" element={<Layout />}>
                  <Route index element={<Dashboard />} />
                  <Route path="dashboard" element={<Dashboard />} />
                  <Route path="clients" element={<Clients />} />
                  <Route path="clients/:id" element={<ClientProfile />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Routes>
            </Suspense>
          </ClientProvider>
        </ShopProvider>
      </Router>
    </ErrorBoundary>
  );
}

export default App;
