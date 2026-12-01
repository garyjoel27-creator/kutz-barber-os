import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Clients from './pages/Clients';
import ClientProfile from './pages/ClientProfile';
import SuperAdminView from './pages/SuperAdminView';
import PublicBookingView from './pages/PublicBookingView';
import TenantLoginView from './pages/TenantLoginView';
import { ShopProvider } from './context/ShopContext';
import { ClientProvider } from './context/ClientContext';

function App() {
  return (
    <Router>
      <ShopProvider>
        <ClientProvider>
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
        </ClientProvider>
      </ShopProvider>
    </Router>
  );
}

export default App;
