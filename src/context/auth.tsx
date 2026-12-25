import * as React from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { AppRole, MyContext } from '@/lib/types';
import { toInternalAuthEmail } from '@/lib/identity';
import { errorMessage } from '@/lib/utils';

interface AuthState {
  loading: boolean;
  session: Session | null;
  user: User | null;
  context: MyContext | null;
  contextLoading: boolean;
  contextError: string | null;
  refreshContext: () => Promise<MyContext | null>;
  signIn: (portalId: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  hasRole: (...roles: AppRole[]) => boolean;
  primaryRole: AppRole | null;
}

const AuthContext = React.createContext<AuthState | null>(null);

const ROLE_PRIORITY: AppRole[] = ['super_admin', 'dy_hod', 'coordinator', 'faculty', 'student'];

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = React.useState(true);
  const [session, setSession] = React.useState<Session | null>(null);
  const [context, setContext] = React.useState<MyContext | null>(null);
  const [contextLoading, setContextLoading] = React.useState(false);
  const [contextError, setContextError] = React.useState<string | null>(null);
  const requestIdRef = React.useRef(0);

  const refreshContext = React.useCallback(async () => {
    const current = ++requestIdRef.current;
    setContextLoading(true);
    setContextError(null);
    try {
      const { data, error } = await supabase.rpc('get_my_context');
      if (error) throw error;
      if (current !== requestIdRef.current) return null;
      const ctx = (data ?? null) as MyContext | null;
      setContext(ctx);
      return ctx;
    } catch (err) {
      if (current === requestIdRef.current) {
        setContextError(errorMessage(err));
        setContext(null);
      }
      return null;
    } finally {
      if (current === requestIdRef.current) setContextLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session ?? null);
      setLoading(false);
      if (data.session) void refreshContext();
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, newSession) => {
      if (!mounted) return;
      setSession(newSession);
      setLoading(false);
      if (newSession) {
        void refreshContext();
      } else {
        requestIdRef.current++;
        setContext(null);
        setContextError(null);
      }
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [refreshContext]);

  const signIn = React.useCallback(async (portalId: string, password: string) => {
    const authEmail = toInternalAuthEmail(portalId);
    const { error } = await supabase.auth.signInWithPassword({ email: authEmail, password });
    if (error) throw new Error(errorMessage(error));
  }, []);

  const signOut = React.useCallback(async () => {
    await supabase.auth.signOut();
    setContext(null);
  }, []);

  const roles = React.useMemo(() => new Set((context?.roles ?? []).map((r) => r.role)), [context]);
  const hasRole = React.useCallback((...wanted: AppRole[]) => wanted.some((r) => roles.has(r)), [roles]);
  const primaryRole = React.useMemo(() => ROLE_PRIORITY.find((r) => roles.has(r)) ?? null, [roles]);

  const value: AuthState = {
    loading,
    session,
    user: session?.user ?? null,
    context,
    contextLoading,
    contextError,
    refreshContext,
    signIn,
    signOut,
    hasRole,
    primaryRole,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
