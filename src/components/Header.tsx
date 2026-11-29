import {LogOut, Menu, PanelLeftClose, PanelLeftOpen} from 'lucide-react';
import {useEffect, useState} from 'react';

interface HeaderProps {
  sidebarCollapsed: boolean;
  onToggleSidebarCollapse: () => void;
  onOpenMobileSidebar: () => void;
  displayName: string;
  validatorUid: string;
  photoURL: string;
  onSignOut: () => void;
}

const HARI_ID = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
] as const;

const BULAN_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

function formatWaktuIndonesia(date: Date) {
  const hari = HARI_ID[date.getDay()];
  const tanggal = String(date.getDate()).padStart(2, '0');
  const bulan = BULAN_ID[date.getMonth()];
  const tahun = date.getFullYear();

  const jam = String(date.getHours()).padStart(2, '0');
  const menit = String(date.getMinutes()).padStart(2, '0');
  const detik = String(date.getSeconds()).padStart(2, '0');

  return {
    tanggalLengkap: `${hari}, ${tanggal} ${bulan} ${tahun}`,
    waktuLengkap: `${jam}:${menit}:${detik}`,
  };
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'BX';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function Header({
  sidebarCollapsed,
  onToggleSidebarCollapse,
  onOpenMobileSidebar,
  displayName,
  validatorUid,
  photoURL,
  onSignOut,
}: HeaderProps) {
  const [now, setNow] = useState<Date>(() => new Date());
  const [avatarError, setAvatarError] = useState(false);

  useEffect(() => {
    setAvatarError(false);
  }, [photoURL]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  const {tanggalLengkap, waktuLengkap} = formatWaktuIndonesia(now);
  const initials = getInitials(displayName);

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/85 px-4 backdrop-blur-md dark:border-white/[0.07] dark:bg-[#0D1017]/85 sm:px-6 lg:px-8">
      {/* Left: Sidebar Toggle & Live DateTime */}
      <div className="flex min-w-0 items-center gap-3.5">
        <button
          type="button"
          onClick={onOpenMobileSidebar}
          aria-label="Buka menu navigasi"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-950 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-300 dark:hover:bg-white/[0.06] dark:hover:text-white lg:hidden transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C9A24D]"
        >
          <Menu className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={onToggleSidebarCollapse}
          aria-label={sidebarCollapsed ? 'Lebarkan sidebar' : 'Ringkaskan sidebar'}
          className="hidden lg:flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-950 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C9A24D]"
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
        </button>

        <time
          dateTime={now.toISOString()}
          className="flex min-w-0 flex-col justify-center leading-tight"
        >
          <span className="font-mono text-sm sm:text-base font-semibold tracking-tight text-[#9A7426] dark:text-[#E8C76A] tabular-nums whitespace-nowrap">
            {waktuLengkap}
          </span>
          <span className="truncate font-display text-[11px] sm:text-xs font-medium text-slate-600 dark:text-slate-400 tabular-nums">
            {tanggalLengkap}
          </span>
        </time>
      </div>

      {/* Right Corner: Profile Photo, Username, UID & Logout */}
      <div className="flex shrink-0 items-center gap-2">
        <div className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 py-1.5 dark:border-white/[0.07] dark:bg-white/[0.025]">
          <div className="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#C9A24D]/45 bg-[#0B0F19] shadow-sm dark:border-[#E2BC5E]/40">
            {photoURL && !avatarError ? (
              <img
                src={photoURL}
                alt={`Foto profil ${displayName}`}
                onError={() => setAvatarError(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="font-display text-xs font-bold tracking-tight text-[#E8C76A]">
                {initials}
              </span>
            )}
          </div>
          <div className="min-w-0 leading-tight">
            <p className="truncate max-w-[140px] sm:max-w-[200px] font-display text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
              {displayName}
            </p>
            <p className="truncate font-mono text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
              UID: {validatorUid}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          title="Keluar akun"
          aria-label="Keluar akun"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-white text-slate-600 hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-600 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-400 dark:hover:border-rose-400/40 dark:hover:bg-rose-500/10 dark:hover:text-rose-400 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C9A24D]"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
