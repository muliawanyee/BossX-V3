import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Bot,
  CandlestickChart,
  ChevronRight,
  KeyRound,
  LayoutDashboard,
  Settings,
  Users,
  X,
} from 'lucide-react';
import type {NavMenuId} from '../types/navigation';
import {NAV_MENUS} from '../types/navigation';
import {BossXLogo} from './BossXLogo';

interface SidebarProps {
  activeMenu: NavMenuId;
  onSelectMenu: (id: NavMenuId) => void;
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  agentOpen: boolean;
  onToggleAgent: () => void;
  hasProactiveAlert?: boolean;
}

const MENU_ICONS: Record<NavMenuId, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  accesskey: KeyRound,
  deposit: ArrowDownToLine,
  withdrawal: ArrowUpFromLine,
  p2p: ArrowLeftRight,
  market: CandlestickChart,
  referral: Users,
  setting: Settings,
};

export function Sidebar({
  activeMenu,
  onSelectMenu,
  collapsed,
  mobileOpen,
  onCloseMobile,
  agentOpen,
  onToggleAgent,
  hasProactiveAlert = false,
}: SidebarProps) {
  const handleItemClick = (id: NavMenuId) => {
    onSelectMenu(id);
    onCloseMobile();
  };

  const handleAgentClick = () => {
    onToggleAgent();
    onCloseMobile();
  };

  const renderSidebarContent = (isMobileDrawer: boolean) => {
    const isCompact = !isMobileDrawer && collapsed;

    return (
      <div className="flex h-full flex-col bg-white dark:bg-[#0D1017] border-r border-slate-200/80 dark:border-white/[0.07]">
        {/* Brand Header Zone */}
        <div
          className={`flex h-16 shrink-0 items-center border-b border-slate-200/80 dark:border-white/[0.07] ${
            isCompact ? 'justify-center px-3' : 'justify-between px-6'
          }`}
        >
          <BossXLogo collapsed={isCompact} />

          {isMobileDrawer && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Tutup menu navigasi"
              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C9A24D]"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Navigation Menu Zone */}
        <nav
          aria-label="Navigasi utama"
          className={`flex-1 overflow-y-auto py-6 ${isCompact ? 'px-3' : 'px-4'}`}
        >
          {!isCompact && (
            <p className="mb-3 px-3 text-xs font-medium text-slate-400 dark:text-slate-500 whitespace-nowrap">
              Menu Utama
            </p>
          )}

          <ul className="space-y-1.5">
            {NAV_MENUS.map((item) => {
              const Icon = MENU_ICONS[item.id];
              const isActive = activeMenu === item.id;

              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => handleItemClick(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    title={isCompact ? item.label : undefined}
                    className={`group flex w-full min-h-[46px] items-center rounded-xl border text-left transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C9A24D] ${
                      isCompact ? 'justify-center px-2.5 py-2.5' : 'gap-3.5 px-3.5 py-2.5'
                    } ${
                      isActive
                        ? 'border-[#C9A24D]/45 bg-gradient-to-r from-[#C9A24D]/[0.14] via-[#C9A24D]/[0.07] to-transparent text-slate-950 dark:border-[#E2BC5E]/35 dark:from-[#E2BC5E]/[0.14] dark:via-[#E2BC5E]/[0.06] dark:to-transparent dark:text-[#F8F9FB]'
                        : 'border-transparent text-slate-600 hover:border-slate-200/70 hover:bg-slate-50 hover:text-slate-950 dark:text-slate-400 dark:hover:border-white/[0.06] dark:hover:bg-white/[0.04] dark:hover:text-slate-100'
                    }`}
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors duration-150 ${
                        isActive
                          ? 'border-[#C9A24D]/40 bg-[#C9A24D]/15 text-[#9A7426] dark:border-[#E2BC5E]/35 dark:bg-[#E2BC5E]/15 dark:text-[#E8C76A]'
                          : 'border-slate-200/80 bg-slate-100/70 text-slate-500 group-hover:text-slate-900 dark:border-white/[0.07] dark:bg-white/[0.03] dark:text-slate-400 dark:group-hover:text-slate-200'
                      }`}
                    >
                      <Icon className="h-4 w-4" strokeWidth={1.9} />
                    </span>

                    {!isCompact && (
                      <span className="font-display text-sm font-semibold tracking-tight whitespace-nowrap shrink-0">
                        {item.label}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Floating Bottom-Left BossX AI Agent Trigger */}
        <div className={`shrink-0 p-3.5 ${isCompact ? 'flex justify-center' : ''}`}>
          <button
            type="button"
            onClick={handleAgentClick}
            aria-expanded={agentOpen}
            title={
              hasProactiveAlert
                ? 'BossX AI Agent · Peringatan Node Off'
                : 'BossX AI Agent'
            }
            className={`group relative flex items-center rounded-2xl border transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] shadow-[0_10px_28px_rgba(15,23,42,0.14)] dark:shadow-[0_14px_34px_rgba(0,0,0,0.65)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00E5FF] ${
              isCompact ? 'h-12 w-12 justify-center p-0' : 'w-full justify-between gap-3 px-3.5 py-3 text-left'
            } ${
              hasProactiveAlert
                ? 'border-amber-500/75 bg-gradient-to-r from-amber-500/15 via-rose-500/10 to-white dark:border-amber-400/65 dark:from-amber-500/20 dark:via-rose-500/10 dark:to-[#0F172A]'
                : agentOpen
                  ? 'border-cyan-500/60 bg-gradient-to-r from-cyan-500/15 via-[#C9A24D]/10 to-white dark:border-[#00E5FF]/55 dark:from-[#00E5FF]/15 dark:via-[#E2BC5E]/10 dark:to-[#0F172A]'
                  : 'border-[#C9A24D]/45 bg-gradient-to-r from-white via-slate-50 to-white hover:border-cyan-500/50 dark:border-[#E2BC5E]/35 dark:from-[#121A2C] dark:via-[#0E1525] dark:to-[#111A2E] dark:hover:border-[#22D3EE]/50'
            }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                  hasProactiveAlert
                    ? 'border-amber-500/55 bg-amber-500/15 text-amber-600 dark:border-amber-400/50 dark:text-amber-300'
                    : 'border-[#C9A24D]/45 bg-gradient-to-br from-[#C9A24D]/20 to-cyan-500/15 text-[#9A7426] dark:border-[#E2BC5E]/40 dark:text-[#E8C76A]'
                }`}
              >
                <Bot className="h-4 w-4" strokeWidth={2.1} />
              </span>

              {!isCompact && (
                <div className="min-w-0 leading-tight">
                  <p className="truncate font-display text-xs font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    BossX AI Agent
                  </p>
                  <p
                    className={`mt-0.5 truncate text-[11px] whitespace-nowrap ${
                      hasProactiveAlert
                        ? 'font-semibold text-amber-600 dark:text-amber-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {hasProactiveAlert ? 'Peringatan · Node Off' : 'Audit & Pengawas Node'}
                  </p>
                </div>
              )}
            </div>

            {!isCompact && (
              <ChevronRight
                className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 dark:text-slate-500 ${
                  agentOpen ? 'rotate-90 text-cyan-600 dark:text-[#22D3EE]' : ''
                }`}
              />
            )}
          </button>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-[width] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          collapsed ? 'w-[76px]' : 'w-[264px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(false)}</div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi BossX"
        >
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs transition-opacity duration-200"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full w-[272px] max-w-[85vw]">
            {renderSidebarContent(true)}
          </div>
        </div>
      )}
    </>
  );
}
