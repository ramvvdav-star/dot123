import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  LogOut,
  Menu,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSchoolData } from '../context/SchoolDataContext';
import { NotificationCentre } from '../components/NotificationCentre';
import { ConnectionBadge, OfflineStatusBanner, PWAInstallButton } from '../components/PwaControls';
import { SchoolCrest } from '../components/SchoolCrest';
import { AccountSecurityPanel } from '../components/auth/AccountSecurityPanel';
import { UniversalDirectorySearch } from '../components/erp/UniversalDirectorySearch';

export interface PortalNavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string | number;
}

export interface PortalNavGroup {
  id: string;
  label: string;
  items: PortalNavItem[];
  defaultOpen?: boolean;
}

interface PortalLayoutProps {
  portalTitle: string;
  portalSubtitle: string;
  navItems?: PortalNavItem[];
  navGroups?: PortalNavGroup[];
  mobileBottomTabs?: PortalNavItem[];
  activeTab: string;
  onSelectTab: (tabId: string) => void;
  headerRightExtra?: React.ReactNode;
  quickActions?: React.ReactNode;
  children: React.ReactNode;
}

const SIDEBAR_COLLAPSED_KEY = 'ris_erp_sidebar_collapsed_v1';

export const PortalLayout: React.FC<PortalLayoutProps> = ({
  portalTitle,
  portalSubtitle,
  navItems,
  navGroups,
  mobileBottomTabs,
  activeTab,
  onSelectTab,
  headerRightExtra,
  quickActions,
  children,
}) => {
  const { user, signOut, isSupabaseMode, isSensitiveRole } = useAuth();
  const { data, syncErpForRole, erpLoadErrors, dismissErpLoadErrors } = useSchoolData();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const syncedRoleRef = useRef<string | null>(null);

  const resolvedGroups = useMemo<PortalNavGroup[]>(() => {
    if (navGroups && navGroups.length > 0) return navGroups;
    return [
      {
        id: 'workspace',
        label: 'Workspace',
        items: navItems || [],
        defaultOpen: true,
      },
    ];
  }, [navGroups, navItems]);

  // Track which accordion groups are open; always ensure the group containing activeTab opens
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const g of resolvedGroups) {
      const hasActive = g.items.some((i) => i.id === activeTab);
      initial[g.id] = hasActive || g.defaultOpen !== false;
    }
    return initial;
  });

  useEffect(() => {
    for (const g of resolvedGroups) {
      if (g.items.some((i) => i.id === activeTab)) {
        setOpenGroups((prev) => (prev[g.id] ? prev : { ...prev, [g.id]: true }));
        break;
      }
    }
  }, [activeTab, resolvedGroups]);

  useEffect(() => {
    if (user && syncedRoleRef.current !== `${user.id}:${user.role}:${user.mode}`) {
      syncedRoleRef.current = `${user.id}:${user.role}:${user.mode}`;
      if (user.mode === 'supabase') {
        const matchedTeacher =
          user.role === 'teacher'
            ? data.teachers.find((t) => t.id === user.linkedEntityId || t.user_id === user.id)
            : undefined;
        void syncErpForRole(user.role, Boolean(matchedTeacher?.can_access_finance));
      }
    }
  }, [user, syncErpForRole, data.teachers]);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const toggleGroup = (groupId: string) => {
    setOpenGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const roleLabels: Record<string, string> = {
    super_admin: 'Super Admin',
    admin: 'Administrator',
    accountant: 'Accountant',
    principal: 'Principal',
    teacher: 'Teacher',
    parent: 'Parent',
    student: 'Student',
    librarian: 'Librarian',
    employee: 'Employee',
  };

  // Breadcrumb context
  const activeLocation = useMemo(() => {
    for (const g of resolvedGroups) {
      const found = g.items.find((i) => i.id === activeTab);
      if (found) return { groupLabel: g.label, itemLabel: found.label };
    }
    return { groupLabel: '', itemLabel: portalTitle };
  }, [resolvedGroups, activeTab, portalTitle]);

  const showMobileBottomBar = Boolean(mobileBottomTabs && mobileBottomTabs.length > 0);
  const bottomSlots = (mobileBottomTabs || []).slice(0, 4);

  const renderNavContent = (isCompactRail: boolean, closeDrawerOnSelect = false) => (
    <div className="space-y-4">
      {resolvedGroups.map((group) => {
        const isGroupHeaderVisible = resolvedGroups.length > 1 && !isCompactRail;
        const isOpen = isCompactRail || !isGroupHeaderVisible || openGroups[group.id] !== false;
        const groupBadgeTotal = group.items.reduce(
          (acc, item) => acc + (typeof item.badge === 'number' ? item.badge : 0),
          0
        );

        return (
          <div key={group.id} className="space-y-0.5">
            {isGroupHeaderVisible && (
              <button
                type="button"
                onClick={() => toggleGroup(group.id)}
                aria-expanded={isOpen}
                className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-xs font-semibold text-[#D4AD60]/90 hover:text-[#D4AD60] transition-colors cursor-pointer"
              >
                <span className="truncate">{group.label}</span>
                <span className="inline-flex items-center gap-1.5 shrink-0">
                  {!isOpen && groupBadgeTotal > 0 && (
                    <span className="font-mono tabular-nums text-[11px] text-[#F7F6F1]/70">
                      {groupBadgeTotal}
                    </span>
                  )}
                  {isOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 opacity-75" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 opacity-75" aria-hidden="true" />
                  )}
                </span>
              </button>
            )}

            {isCompactRail && resolvedGroups.length > 1 && (
              <div className="h-px bg-white/10 mx-2 my-2" aria-hidden="true" />
            )}

            {isOpen && (
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const active = activeTab === item.id;
                  const hasBadge =
                    item.badge !== undefined &&
                    item.badge !== '' &&
                    (typeof item.badge === 'string' || item.badge > 0);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={isCompactRail ? item.label : undefined}
                      aria-label={isCompactRail ? item.label : undefined}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => {
                        onSelectTab(item.id);
                        if (closeDrawerOnSelect) setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center ${
                        isCompactRail ? 'justify-center px-0 py-2.5' : 'justify-between gap-3 px-3 py-2'
                      } rounded-lg text-[13px] transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#D4AD60] text-[#091B33] font-semibold'
                          : 'text-[#F7F6F1]/82 hover:bg-white/[0.07] hover:text-white font-medium'
                      }`}
                    >
                      <span
                        className={`inline-flex items-center ${
                          isCompactRail ? 'justify-center' : 'gap-2.5 min-w-0'
                        }`}
                      >
                        <item.icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                        {!isCompactRail && <span className="truncate">{item.label}</span>}
                      </span>
                      {!isCompactRail && hasBadge && (
                        <span
                          className={`font-mono tabular-nums text-[11px] font-semibold shrink-0 ${
                            active ? 'text-[#091B33]' : 'text-[#D4AD60]'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F7F6F1] text-[#1E242B] flex flex-col lg:flex-row">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col bg-[#091B33] text-[#F7F6F1] shrink-0 border-r border-white/10 transition-[width] duration-200 ease-out no-print sticky top-0 h-screen ${
          collapsed ? 'lg:w-[72px]' : 'lg:w-[264px]'
        }`}
      >
        <div
          className={`h-16 border-b border-white/10 flex items-center shrink-0 ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4 gap-2.5'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <SchoolCrest className="w-8 h-8 shrink-0" />
            {!collapsed && (
              <div className="min-w-0">
                <p className="font-serif text-sm font-semibold text-white truncate leading-tight">
                  Royal International
                </p>
                <p className="text-[11px] text-[#D4AD60] truncate">
                  {user ? roleLabels[user.role] : portalTitle}
                </p>
              </div>
            )}
          </div>
          {!collapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              className="p-1.5 rounded-md text-[#F7F6F1]/65 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
            >
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <nav
          aria-label={`${portalTitle} navigation`}
          className="flex-1 p-3 overflow-y-auto"
        >
          {collapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="w-full mb-3 py-2 rounded-lg flex items-center justify-center text-[#F7F6F1]/70 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          {renderNavContent(collapsed)}
        </nav>

        <div className="p-3 border-t border-white/10 space-y-2 text-xs shrink-0">
          {!collapsed && user && (
            <div className="px-2.5 py-2 rounded-lg bg-white/[0.04]">
              <p className="font-semibold text-white truncate">{user.fullName}</p>
              <p className="text-[#F7F6F1]/60 truncate font-mono text-[11px]">{user.email}</p>
            </div>
          )}
          <div className={`flex ${collapsed ? 'flex-col' : 'flex-row'} gap-1.5`}>
            <Link
              to="/"
              title="Public Website"
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border border-white/15 text-[#F7F6F1]/90 hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {!collapsed && <span>Website</span>}
            </Link>
            <button
              type="button"
              title="Sign Out"
              onClick={() => void signOut()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-white/10 hover:bg-rose-700/85 text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {!collapsed && <span>Sign out</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        <OfflineStatusBanner />

        {/* Single-Row Top Header with Breadcrumbs & Actions */}
        <header className="sticky top-0 z-30 bg-white border-b border-[#0F294A]/10 px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden min-w-[40px] min-h-[40px] rounded-lg inline-flex items-center justify-center text-[#0F294A] hover:bg-[#F7F6F1] cursor-pointer"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs text-[#525B66] min-w-0">
                <span className="hidden sm:inline truncate">{portalTitle}</span>
                {activeLocation.groupLabel && resolvedGroups.length > 1 && (
                  <>
                    <span className="hidden sm:inline text-[#0F294A]/30" aria-hidden="true">
                      /
                    </span>
                    <span className="hidden md:inline truncate">{activeLocation.groupLabel}</span>
                  </>
                )}
              </div>
              <h1 className="font-serif text-base sm:text-lg font-semibold text-[#0F294A] truncate leading-tight">
                {activeLocation.itemLabel}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <UniversalDirectorySearch />
            {headerRightExtra}
            <div className="hidden xl:flex items-center gap-2">
              <ConnectionBadge />
              <PWAInstallButton compact />
            </div>
            {user && (
              <NotificationCentre
                role={user.role}
                userId={user.id}
                linkedEntityId={user.linkedEntityId}
                onNavigateTab={(link) => {
                  const clean = link.replace(/^#/, '').trim();
                  if (clean) onSelectTab(clean);
                }}
              />
            )}
            {user && (
              <button
                type="button"
                onClick={() => setSecurityOpen(true)}
                title="Account Security & MFA"
                aria-label="Account security and MFA"
                className={`inline-flex items-center gap-1.5 px-2.5 h-9 rounded-lg text-xs font-medium border cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  isSupabaseMode && isSensitiveRole(user.role) && user.aal !== 'aal2'
                    ? 'border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100'
                    : 'border-[#0F294A]/15 text-[#0F294A] hover:bg-[#F7F6F1]'
                }`}
              >
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="hidden md:inline">Security</span>
              </button>
            )}
          </div>
        </header>

        {/* Quiet Demo Mode Bar — clearly separated from production */}
        {user && user.mode !== 'supabase' && (
          <div className="bg-[#ECE9DF] border-b border-[#0F294A]/10 px-4 sm:px-6 lg:px-8 py-2 text-xs text-[#0F294A] flex flex-wrap items-center justify-between gap-2 no-print">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold text-[#0F294A]">Demo Mode</span>
              <span aria-hidden="true" className="text-[#0F294A]/35">
                ·
              </span>
              <span className="text-[#525B66]">
                Local synthetic workspace. Payments, messages, and RFID events are simulated.
              </span>
            </p>
            <div className="flex items-center gap-4 text-xs font-medium shrink-0">
              <Link to="/demo-accounts" className="hover:underline underline-offset-4 whitespace-nowrap">
                Switch role
              </Link>
              <Link to="/config" className="hover:underline underline-offset-4 whitespace-nowrap">
                Production setup
              </Link>
            </div>
          </div>
        )}

        {/* Contextual Quick Actions Row (when provided) */}
        {quickActions && (
          <div className="bg-white/70 border-b border-[#0F294A]/8 px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-2 no-print">
            <p className="text-xs text-[#525B66] truncate hidden sm:block">{portalSubtitle}</p>
            <div className="flex flex-wrap items-center gap-2">{quickActions}</div>
          </div>
        )}

        {user && user.mode === 'supabase' && erpLoadErrors.length > 0 && (
          <div
            role="alert"
            className="bg-rose-50 border-b border-rose-200 px-4 sm:px-6 lg:px-8 py-2.5 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-2 no-print"
          >
            <p>
              <strong>Database sync error ({erpLoadErrors.length}):</strong>{' '}
              {erpLoadErrors
                .slice(0, 3)
                .map((e) => `${e.module}.${e.table}: ${e.message}`)
                .join(' · ')}
            </p>
            <button
              type="button"
              onClick={dismissErpLoadErrors}
              className="font-semibold underline underline-offset-4 cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        <main
          className={`flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto ${
            showMobileBottomBar ? 'pb-24 lg:pb-8' : ''
          }`}
        >
          {children}
        </main>
      </div>

      {/* Mobile Bottom Thumb Navigation Bar (for Parent / Student / Teacher mobile app experience) */}
      {showMobileBottomBar && (
        <nav
          aria-label="Primary mobile navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#0F294A]/12 no-print"
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          <div className="grid grid-cols-5 h-16">
            {bottomSlots.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSelectTab(tab.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] cursor-pointer transition-colors ${
                    active ? 'text-[#0F294A] font-semibold' : 'text-[#525B66]'
                  }`}
                >
                  <tab.icon
                    className={`w-5 h-5 ${active ? 'text-[#B68F43]' : 'text-[#525B66]'}`}
                    aria-hidden="true"
                  />
                  <span className="text-[11px] leading-tight truncate max-w-[68px]">
                    {tab.label}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[#525B66] hover:text-[#0F294A] cursor-pointer"
            >
              <MoreHorizontal className="w-5 h-5" aria-hidden="true" />
              <span className="text-[11px] leading-tight">More</span>
            </button>
          </div>
        </nav>
      )}

      {/* Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-[#091B33]/60 lg:hidden flex"
            onClick={() => setMobileMenuOpen(false)}
          >
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="w-72 max-w-[85vw] bg-[#091B33] text-[#F7F6F1] h-full flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="h-16 px-4 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <SchoolCrest className="w-8 h-8 shrink-0" />
                  <span className="font-serif text-sm font-semibold truncate">{portalTitle}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center text-white/75 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
              <nav className="flex-1 p-3 overflow-y-auto">{renderNavContent(false, true)}</nav>
              <div className="p-4 border-t border-white/10 space-y-2 text-xs shrink-0">
                {user && (
                  <p className="text-[#F7F6F1]/70 truncate font-mono text-[11px]">{user.email}</p>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    to="/"
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border border-white/20 text-white"
                  >
                    Website
                  </Link>
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-white/10 text-white cursor-pointer"
                  >
                    Sign out
                  </button>
                </div>
              </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      <AccountSecurityPanel open={securityOpen} onClose={() => setSecurityOpen(false)} />
    </div>
  );
};
