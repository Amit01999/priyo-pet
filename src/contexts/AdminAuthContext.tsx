import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { toast } from 'sonner';
import * as authApi from '@/lib/api/adminAuth.api';
import { adminSession } from '@/lib/api/client';
import { privateQueryKey } from '@/lib/privateQueries';
import type { AdminUser } from '@/lib/api/types';

interface AdminAuthContextValue {
  admin: AdminUser | null;
  isLoading: boolean;
  generation: number;
  privateKey: (...key: unknown[]) => ReturnType<typeof privateQueryKey>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const session = useSyncExternalStore(adminSession.subscribe, adminSession.getSnapshot);
  useEffect(() => { void adminSession.restore(); }, []);

  async function logout() {
    try {
      await adminSession.logout();
    } catch {
      toast.error('Signed out locally. The server could not confirm logout.');
    }
  }

  return (
    <AdminAuthContext.Provider value={{
      admin: session.user, isLoading: session.isLoading, generation: session.generation,
      privateKey: (...key) => privateQueryKey('admin', session, ...key),
      login: authApi.login, logout,
    }}>
      {children}
    </AdminAuthContext.Provider>
  );
}

export function useAdminAuth(): AdminAuthContextValue {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) throw new Error('useAdminAuth must be used within AdminAuthProvider');
  return ctx;
}
