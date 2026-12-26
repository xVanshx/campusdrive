'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { apiFetch, clientErrorMessage } from '@/lib/client/api';
import type { TenantSummary } from '@/lib/client/types';

export type SessionUser = { id: string; email: string | null };

type WorkspaceContextValue = {
  user: SessionUser;
  tenants: TenantSummary[];
  tenant: TenantSummary | null;
  role: 'owner' | 'member';
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  retry: () => Promise<void>;
  switchTenant: (tenantId: string) => void;
};

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function useWorkspace(): WorkspaceContextValue {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error('useWorkspace must be used inside WorkspaceProvider.');
  return context;
}

export function WorkspaceProvider({ user, children }: { user: SessionUser; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [tenants, setTenants] = useState<TenantSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    const data = await apiFetch<{ tenants: TenantSummary[] }>('/api/tenants');
    if (mounted.current) {
      setTenants(data.tenants);
      setError(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data = await apiFetch<{ tenants: TenantSummary[] }>('/api/tenants');
        if (!active) return;
        setTenants(data.tenants);
        setError(null);
      } catch (caught) {
        if (active) setError(clientErrorMessage(caught, 'We could not load your workspaces.'));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Append-only refresh: keeps the current UI responsive and logs failures quietly.
  const refresh = useCallback(async () => {
    try {
      await load();
    } catch (caught) {
      console.error('[workspace] refresh failed:', caught);
    }
  }, [load]);

  const retry = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      await load();
    } catch (caught) {
      if (mounted.current) setError(clientErrorMessage(caught, 'We could not load your workspaces.'));
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [load]);

  const requested = searchParams.get('w');
  const tenant = useMemo(() => {
    if (tenants.length === 0) return null;
    return tenants.find((item) => item.id === requested) ?? tenants[0];
  }, [tenants, requested]);

  // If the URL points at a workspace the user cannot access, normalise it to
  // the workspace that is actually shown (404-style ids never stick around).
  useEffect(() => {
    if (!tenant || !requested || requested === tenant.id) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set('w', tenant.id);
    router.replace(`${pathname}?${params.toString()}`);
  }, [tenant, requested, pathname, router, searchParams]);

  const switchTenant = useCallback(
    (tenantId: string) => {
      if (!tenantId || tenantId === tenant?.id) return;
      router.push(`${pathname}?w=${tenantId}`);
    },
    [pathname, router, tenant?.id],
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      user,
      tenants,
      tenant,
      role: tenant?.role ?? 'member',
      loading,
      error,
      refresh,
      retry,
      switchTenant,
    }),
    [user, tenants, tenant, loading, error, refresh, retry, switchTenant],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}
