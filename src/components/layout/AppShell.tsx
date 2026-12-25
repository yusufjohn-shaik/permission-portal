import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Bell,
  BookOpen,
  Building2,
  ChevronDown,
  ClipboardCheck,
  FileText,
  FolderLock,
  GraduationCap,
  LayoutDashboard,
  Layers,
  LogOut,
  Menu,
  PlusCircle,
  ScrollText,
  Settings,
  ShieldCheck,
  UserCircle,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/auth';
import type { AppRole } from '@/lib/types';
import { ROLE_LABELS } from '@/lib/types';
import { cn, initials } from '@/lib/utils';
import { usePublicSettings } from '@/hooks/useSettings';
import { listMyNotifications } from '@/lib/api';
import { useClickOutside, useRealtimeInvalidation } from '@/hooks/useRealtime';
import { NotificationBell } from '@/components/layout/NotificationBell';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles?: AppRole[];
  end?: boolean;
}

const SECTIONS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Workspace',
    items: [
      { to: '/student', label: 'Overview', icon: LayoutDashboard, roles: ['student'], end: true },
      { to: '/student/requests/new', label: 'New Request', icon: PlusCircle, roles: ['student'] },
      { to: '/student/requests', label: 'My Requests', icon: FileText, roles: ['student'] },
      { to: '/faculty', label: 'My Classes', icon: GraduationCap, roles: ['faculty'] },
      { to: '/review', label: 'Review Queue', icon: ClipboardCheck, roles: ['coordinator', 'dy_hod', 'super_admin'] },
      { to: '/requests', label: 'All Requests', icon: FileText, roles: ['coordinator', 'dy_hod', 'super_admin'], end: true },
    ],
  },
  {
    title: 'Administration',
    items: [
      { to: '/admin', label: 'Overview', icon: LayoutDashboard, roles: ['super_admin'], end: true },
      { to: '/admin/categories', label: 'Permission Categories', icon: Layers, roles: ['super_admin'] },
      { to: '/admin/attendance', label: 'Attendance Outcomes', icon: GraduationCap, roles: ['super_admin'] },
      { to: '/admin/evidence', label: 'Evidence Deletion', icon: FolderLock, roles: ['super_admin'] },
      { to: '/admin/notifications', label: 'Notification Outbox', icon: Bell, roles: ['super_admin'] },
      { to: '/admin/users', label: 'Users & Roles', icon: UserCog, roles: ['super_admin'] },
      { to: '/admin/roster', label: 'Roster', icon: Users, roles: ['super_admin'] },
      { to: '/admin/academics', label: 'Departments & Calendar', icon: Building2, roles: ['super_admin'] },
      { to: '/admin/courses', label: 'Courses & Timetable', icon: BookOpen, roles: ['super_admin'] },
      { to: '/admin/audit', label: 'Audit Log', icon: ScrollText, roles: ['super_admin'] },
      { to: '/admin/settings', label: 'Settings', icon: Settings, roles: ['super_admin'] },
    ],
  },
  {
    title: 'Account',
    items: [
      { to: '/notifications', label: 'Notifications', icon: Bell },
      { to: '/profile', label: 'My Profile', icon: UserCircle },
    ],
  },
];

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const auth = useAuth();
  const settings = usePublicSettings();
  const roles = new Set((auth.context?.roles ?? []).map((r) => r.role));

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center gap-2.5 border-b border-slate-200 px-4">
        <div className="flex size-8 items-center justify-center rounded-lg bg-brand-600 text-white shadow-sm">
          <ShieldCheck className="size-5" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold leading-tight text-slate-900">Permission Portal</p>
          <p className="truncate text-[11px] leading-tight text-slate-500">{settings.collegeName}</p>
        </div>
      </div>
      <nav className="scrollbar-thin flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {SECTIONS.map((section) => {
          const items = section.items.filter((item) => !item.roles || item.roles.some((r) => roles.has(r)));
          if (items.length === 0) return null;
          return (
            <div key={section.title}>
              <p className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{section.title}</p>
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        end={item.end}
                        onClick={onNavigate}
                        className={({ isActive }) =>
                          cn(
                            'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
                            isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                          )
                        }
                      >
                        <Icon className="size-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>
      <div className="border-t border-slate-200 px-4 py-3 text-[11px] leading-relaxed text-slate-400">
        <p>All approvals and evidence access are recorded in the audit trail.</p>
      </div>
    </div>
  );
}

function UserMenu() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useClickOutside<HTMLDivElement>(close);
  const profile = auth.context?.profile;
  const roleLabel = auth.primaryRole ? ROLE_LABELS[auth.primaryRole] : 'No role';

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-slate-100"
        aria-expanded={open}
      >
        <span className="flex size-8 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">
          {initials(profile?.full_name)}
        </span>
        <span className="hidden min-w-0 sm:block">
          <span className="block max-w-[10rem] truncate text-sm font-medium leading-tight text-slate-800">{profile?.full_name}</span>
          <span className="block text-[11px] leading-tight text-slate-500">{roleLabel}</span>
        </span>
        <ChevronDown className="hidden size-4 text-slate-400 sm:block" />
      </button>
      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-[var(--shadow-pop)]">
          <div className="border-b border-slate-100 px-3 py-2.5">
            <p className="truncate text-sm font-medium text-slate-900">{profile?.full_name}</p>
            <p className="truncate text-xs text-slate-500">{profile?.email}</p>
            <p className="mt-1 text-[11px] text-slate-400">
              {profile?.roll_number ?? profile?.staff_id ?? ''} · {roleLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              navigate('/profile');
            }}
            className="flex w-full items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
          >
            <UserCircle className="size-4 text-slate-400" /> My profile
          </button>
          <button
            type="button"
            onClick={async () => {
              setOpen(false);
              await auth.signOut();
              navigate('/login', { replace: true });
            }}
            className="flex w-full items-center gap-2 px-3 py-2 text-sm text-rose-600 hover:bg-rose-50"
          >
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function AppShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const auth = useAuth();
  const settings = usePublicSettings();
  useRealtimeInvalidation();

  // Keep the unread badge fresh in this shared query cache entry.
  useQuery({ queryKey: ['notifications', 'mine'], queryFn: listMyNotifications, refetchInterval: 60_000 });

  // Close the mobile drawer whenever navigation happens (adjusting state during render is the documented pattern).
  const [lastPath, setLastPath] = useState(location.pathname);
  if (lastPath !== location.pathname) {
    setLastPath(location.pathname);
    setMobileOpen(false);
  }

  useEffect(() => {
    document.title = `${settings.collegeName} · Permission Portal`;
  }, [settings.collegeName]);

  const roleLabel = auth.primaryRole ? ROLE_LABELS[auth.primaryRole] : '';

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-slate-200 bg-white lg:block">
        <SidebarContent />
      </aside>

      {/* Mobile sidebar */}
      {mobileOpen ? (
        <div className="no-print fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/50" onClick={() => setMobileOpen(false)} aria-hidden />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r border-slate-200 bg-white shadow-xl">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-2 top-2.5 rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
              aria-label="Close menu"
            >
              <X className="size-4" />
            </button>
            <SidebarContent onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      ) : null}

      <div className="flex min-h-screen flex-col lg:pl-64">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="flex size-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="size-5" />
            </button>
            <div className="min-w-0 lg:hidden">
              <p className="truncate text-sm font-semibold text-slate-900">{settings.collegeName}</p>
            </div>
            <p className="hidden text-sm text-slate-500 lg:block">
              Signed in as <span className="font-medium text-slate-700">{auth.context?.profile?.full_name}</span>
              {roleLabel ? <span className="text-slate-400"> · {roleLabel}</span> : null}
            </p>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <NotificationBell />
            <UserMenu />
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>

        <footer className="no-print border-t border-slate-200 bg-white px-4 py-3 text-center text-[11px] text-slate-400 sm:px-6">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="size-3.5" /> Permission Portal — approvals, attendance treatment and evidence handling are auditable.
          </span>
          <Link to="/profile" className="sr-only">
            Profile
          </Link>
        </footer>
      </div>
    </div>
  );
}
