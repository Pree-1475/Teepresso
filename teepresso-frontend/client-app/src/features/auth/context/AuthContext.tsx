'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { CUSTOMER_STORAGE_KEY, CUSTOMER_UNAUTHORIZED_EVENT } from '@/common/config/api';

export interface CustomerUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  orgName?: string;
  orgType?: string;
  createdAt?: string;
  token?: string;
}

interface AuthContextType {
  user: CustomerUser | null;
  isAuthenticated: boolean;
  setUserSession: (user: CustomerUser) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function readStoredCustomerSession(): CustomerUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const savedUser = localStorage.getItem(CUSTOMER_STORAGE_KEY);
    if (!savedUser) return null;
    const parsed = JSON.parse(savedUser) as CustomerUser;
    if (parsed && typeof parsed.token === 'string' && parsed.token.trim()) {
      return parsed;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CustomerUser | null>(readStoredCustomerSession);

  const logout = useCallback(() => {
    setUser(null);
    try {
      localStorage.removeItem(CUSTOMER_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Validate stored customer session on mount (clear stale pre-JWT sessions)
  // and listen for 401 unauthorized events from protected API calls.
  useEffect(() => {
    try {
      const savedUser = localStorage.getItem(CUSTOMER_STORAGE_KEY);
      if (savedUser) {
        const parsed = JSON.parse(savedUser) as CustomerUser;
        if (parsed && typeof parsed.token === 'string' && parsed.token.trim()) {
          setUser(parsed);
        } else {
          localStorage.removeItem(CUSTOMER_STORAGE_KEY);
          setUser(null);
        }
      }
    } catch {
      try {
        localStorage.removeItem(CUSTOMER_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      setUser(null);
    }

    const handleUnauthorized = () => {
      logout();
    };
    window.addEventListener(CUSTOMER_UNAUTHORIZED_EVENT, handleUnauthorized);
    return () => {
      window.removeEventListener(CUSTOMER_UNAUTHORIZED_EVENT, handleUnauthorized);
    };
  }, [logout]);

  const setUserSession = (userData: CustomerUser) => {
    setUser(userData);
    try {
      localStorage.setItem(CUSTOMER_STORAGE_KEY, JSON.stringify(userData));
    } catch {
      // Ignore storage errors
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user?.token),
        setUserSession,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
