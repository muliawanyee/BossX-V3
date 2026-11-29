import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  CandlestickChart,
  KeyRound,
  LayoutDashboard,
  Settings,
  Users,
} from 'lucide-react';
import type {NavMenuId} from '../types/navigation';
import {NAV_MENUS} from '../types/navigation';

interface EmptyPageCanvasProps {
  activeMenu: NavMenuId;
}

const PAGE_ICONS: Record<NavMenuId, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  accesskey: KeyRound,
  deposit: ArrowDownToLine,
  withdrawal: ArrowUpFromLine,
  p2p: ArrowLeftRight,
  market: CandlestickChart,
  referral: Users,
  setting: Settings,
};

export function EmptyPageCanvas({activeMenu}: EmptyPageCanvasProps) {
  const currentMenu = NAV_MENUS.find((item) => item.id === activeMenu) ?? NAV_MENUS[0];
  const Icon = PAGE_ICONS[activeMenu];

  return (
    <section
      key={activeMenu}
      aria-label={`Halaman ${currentMenu.label}`}
      className="relative flex min-h-[calc(100vh-8rem)] w-full items-center justify-center overflow-hidden rounded-2xl border border-slate-200/80 bg-white/80 p-8 dark:border-white/[0.07] dark:bg-[#0D1017]/90 sm:p-12"
    >
      {/* Subtle architectural grid & ambient champagne sheen */}
      <div className="luxury-grid-surface pointer-events-none absolute inset-0 opacity-70" />
      <div
        className="pointer-events-none absolute -top-28 left-1/2 h-64 w-[32rem] -translate-x-1/2 rounded-full bg-[#C9A24D]/[0.08] blur-3xl dark:bg-[#E2BC5E]/[0.08]"
        aria-hidden="true"
      />

      <div className="relative z-10 flex max-w-md flex-col items-center text-center">
        <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-[#C9A24D]/35 bg-gradient-to-br from-[#C9A24D]/15 to-transparent text-[#9A7426] dark:border-[#E2BC5E]/30 dark:from-[#E2BC5E]/15 dark:text-[#E8C76A]">
          <Icon className="h-6 w-6" strokeWidth={1.75} />
        </div>

        <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-[#F5F6F8] text-balance sm:text-3xl">
          {currentMenu.label}
        </h2>

        <p className="mt-2.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
          {currentMenu.description}. Konten halaman ini masih dikosongkan dan siap dirancang pada langkah berikutnya.
        </p>
      </div>
    </section>
  );
}
