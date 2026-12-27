import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { toast } from 'sonner';
import * as customerAuthApi from '@/lib/api/customerAuth.api';
import { customerSession } from '@/lib/api/customerClient';
import { privateQueryKey } from '@/lib/privateQueries';
import type { CustomerUser } from '@/lib/api/types';

interface CustomerAuthContextValue {
  customer: CustomerUser | null;
  isLoading: boolean;
  generation: number;
  privateKey: (...key: unknown[]) => ReturnType<typeof privateQueryKey>;
  login: (email: string, password: string) => Promise<void>;
  register: (input: { name: string; email: string; password: string; phone?: string }) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: (updates: { name?: string; phone?: string; address?: string; district?: string }) => Promise<void>;
}

const CustomerAuthContext = createContext<CustomerAuthContextValue | null>(null);

export function CustomerAuthProvider({ children }: { children: ReactNode }) {
  const session = useSyncExternalStore(customerSession.subscribe, customerSession.getSnapshot);
  useEffect(() => { void customerSession.restore(); }, []);

  async function logout() {
    try {
      await customerSession.logout();
    } catch {
      toast.error('স্থানীয়ভাবে লগআউট হয়েছে। সার্ভার লগআউট নিশ্চিত করতে পারেনি।');
    }
  }

  return (
    <CustomerAuthContext.Provider value={{
      customer: session.user, isLoading: session.isLoading, generation: session.generation,
      privateKey: (...key) => privateQueryKey('customer', session, ...key),
      login: customerAuthApi.login, register: customerAuthApi.register,
      logout, refreshProfile: customerAuthApi.updateProfile,
    }}>
      {children}
    </CustomerAuthContext.Provider>
  );
}

export function useCustomerAuth(): CustomerAuthContextValue {
  const ctx = useContext(CustomerAuthContext);
  if (!ctx) throw new Error('useCustomerAuth must be used within CustomerAuthProvider');
  return ctx;
}
