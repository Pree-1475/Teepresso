import { SettingsPage } from '@/features/settings/SettingsPage';
import React, { useState, useEffect, useCallback } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import '@/common/styles/globals.css';
import {
  ADMIN_UNAUTHORIZED_EVENT,
  getStoredAdminUser,
  StoredAdminUser,
} from '@/common/config/api';
import { Sidebar } from '@/common/components/layout/Sidebar';
import { LoginPage } from '@/features/auth/LoginPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { OrdersPage } from '@/features/orders/OrdersPage';
import { OfflineOrdersPage } from '@/features/orders/OfflineOrdersPage';
import { MockupsQueuePage } from '@/features/mockups/MockupsQueuePage';
import { ProductsAdminPage } from '@/features/products/ProductsAdminPage';
import { AddEditProductPage } from '@/features/products/AddEditProductPage';
import { StockOverviewPage } from '@/features/products/StockOverviewPage';
import { CombosAdminPage } from '@/features/combos/CombosAdminPage';
import { CustomersAdminPage } from '@/features/customers/CustomersAdminPage';
import { AnalyticsPage } from '@/features/analytics/AnalyticsPage';
import { InventoryPage } from '@/features/inventory/InventoryPage';
import { DispatchPage } from '@/features/fulfillment/DispatchPage';
import { AttendancePage } from '@/features/attendance/AttendancePage';
import { UsersPage } from '@/features/auth/UsersPage';
import { CategoriesSnippetPage } from '@/features/snippets/CategoriesSnippetPage';
import { ColorsSnippetPage } from '@/features/snippets/ColorsSnippetPage';
import { SizesSnippetPage } from '@/features/snippets/SizesSnippetPage';
import { PatternsSnippetPage } from '@/features/snippets/PatternsSnippetPage';
import { SnippetsDashboardPage } from '@/features/snippets/SnippetsDashboardPage';
import { InternalNotesWidget } from '@/common/components/widgets/InternalNotesWidget';

function AnimatedRoutes() {
  const location = useLocation();

  return (
    <div key={location.pathname} className="page-transition-wrapper">
      <Routes location={location}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/offline-orders" element={<OfflineOrdersPage />} />
        <Route path="/mockups" element={<MockupsQueuePage />} />
        <Route path="/products" element={<ProductsAdminPage />} />
        <Route path="/products/add" element={<AddEditProductPage />} />
        <Route path="/products/edit/:id" element={<AddEditProductPage />} />
        <Route path="/combos" element={<CombosAdminPage />} />
        <Route path="/stock-overview" element={<StockOverviewPage />} />
        <Route path="/snippets" element={<SnippetsDashboardPage />} />
        <Route path="/snippets/categories" element={<CategoriesSnippetPage />} />
        <Route path="/snippets/colors" element={<ColorsSnippetPage />} />
        <Route path="/snippets/sizes" element={<SizesSnippetPage />} />
        <Route path="/snippets/patterns" element={<PatternsSnippetPage />} />
        <Route path="/customers" element={<CustomersAdminPage />} />
        <Route path="/inventory" element={<InventoryPage />} />
        <Route path="/dispatch" element={<DispatchPage />} />
        <Route path="/attendance" element={<AttendancePage />} />
                <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/users" element={<UsersPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<DashboardPage />} />
      </Routes>
    </div>
  );
}

export function App() {
  const [user, setUser] = useState<StoredAdminUser | null>(() => {
    const stored = getStoredAdminUser();
    if (!stored || !stored.token) {
      if (stored && !stored.token) {
        localStorage.removeItem('teepresso_user');
      }
      return null;
    }
    return stored;
  });

  const handleLogin = (
    role: 'admin' | 'manager' | 'editor',
    name: string,
    email: string,
    token: string,
    extraUser?: Partial<StoredAdminUser>
  ) => {
    const sessionUser: StoredAdminUser = {
      id: extraUser?.id,
      role,
      name,
      email,
      phone: extraUser?.phone,
      orgName: extraUser?.orgName,
      orgType: extraUser?.orgType,
      createdAt: extraUser?.createdAt,
      token,
    };
    localStorage.setItem('teepresso_user', JSON.stringify(sessionUser));
    setUser(sessionUser);
  };

  const handleLogout = useCallback(() => {
    localStorage.removeItem('teepresso_user');
    setUser(null);
  }, []);

  useEffect(() => {
    const onUnauthorized = () => handleLogout();
    window.addEventListener(ADMIN_UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(ADMIN_UNAUTHORIZED_EVENT, onUnauthorized);
  }, [handleLogout]);

  if (!user) {
    return <LoginPage onLogin={handleLogin} />;
  }

  return (
    <BrowserRouter>
      <div className="erp-shell" style={{ flexDirection: 'row' }}>
        {/* Wagtail-style Left Sidebar */}
        <Sidebar onLogout={handleLogout} />

        {/* Main Column */}
        <div className="erp-main-col" style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <main className="erp-workspace" style={{ flex: 1, overflowY: 'auto' }}>
            <AnimatedRoutes />
          </main>
        </div>

        {/* Global Internal Notes Widget */}
        <InternalNotesWidget userRole={user.role} />
      </div>
    </BrowserRouter>
  );
}

export default App;
