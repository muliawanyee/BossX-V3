import {LogOut, Moon, Settings, Sun, UserCheck} from 'lucide-react';
import {useEffect, useState} from 'react';
import {isSyntheticUsernameEmail, type UserProfile} from '../types/auth';

interface SettingsViewProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onSetTheme: (nextTheme: 'dark' | 'light') => void;
  profile: UserProfile;
  onSignOut: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'BX';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatProviderLabel(provider: UserProfile['authProvider']): string {
  if (provider === 'google') return 'Google Account';
  if (provider === 'email') return 'Email & Password';
  return 'Username & Password';
}

export function SettingsView({
  theme,
  onToggleTheme,
  onSetTheme,
  profile,
  onSignOut,
}: SettingsViewProps) {
  const isLight = theme === 'light';
  const [avatarError, setAvatarError] = useState(false);

  useEffect(() => {
    setAvatarError(false);
  }, [profile.photoURL]);

  const initials = getInitials(profile.displayName);
  const showEmail =
    Boolean(profile.email) && !isSyntheticUsernameEmail(profile.email);

  return (
    <div className="space-y-5">
      {/* Top Page Header Banner */}
      <section
        aria-label="Header Setting"
        className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200/85 bg-white p-5 dark:border-[#1E293B] dark:bg-[#0B1221] sm:p-6"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <Settings
              className="h-5 w-5 shrink-0 text-cyan-700 dark:text-[#22D3EE]"
              strokeWidth={2}
            />
            <h2 className="font-display text-lg font-bold tracking-tight text-cyan-700 dark:text-[#22D3EE] sm:text-xl">
              Setting
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
            Atur tampilan tema aplikasi dan detail akun masternode BossX
          </p>
        </div>

        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-500/25 bg-cyan-500/10 text-cyan-700 dark:border-[#22D3EE]/25 dark:bg-[#0E1E36] dark:text-[#22D3EE]"
        >
          <Settings className="h-4 w-4" />
        </span>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Theme Mode Card */}
        <section
          aria-label="Pengaturan Tampilan"
          className="rounded-2xl border border-slate-200/85 bg-white p-5 dark:border-[#1E293B] dark:bg-[#0B1221] sm:p-6"
        >
          <div className="flex items-start justify-between gap-4 pb-5 border-b border-slate-200/80 dark:border-white/[0.08]">
            <div>
              <h3 className="font-display text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                Mode Tampilan
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Pilih antara Mode Terang atau Mode Gelap sesuai kenyamanan Anda.
              </p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#C9A24D]/35 bg-[#C9A24D]/10 text-[#9A7426] dark:border-[#E2BC5E]/35 dark:bg-[#E2BC5E]/10 dark:text-[#E8C76A]">
              {isLight ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </span>
          </div>

          <div className="mt-5 space-y-4">
            <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200/80 bg-slate-50/80 px-4 py-3.5 dark:border-[#1F2D45] dark:bg-[#0E1729]">
              <div className="min-w-0">
                <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Mode Terang
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {isLight
                    ? 'Saat ini menggunakan tampilan terang'
                    : 'Saat ini menggunakan tampilan gelap'}
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={isLight}
                onClick={onToggleTheme}
                className={`relative inline-flex h-10 items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00E5FF] ${
                  isLight
                    ? 'border-amber-500 bg-amber-500 text-slate-950 hover:bg-amber-400'
                    : 'border-slate-300 bg-white text-slate-800 hover:border-[#00E5FF]/50 dark:border-[#25334D] dark:bg-[#0B1221] dark:text-slate-100 dark:hover:border-[#00E5FF]'
                }`}
              >
                {isLight ? (
                  <>
                    <Moon className="h-4 w-4" />
                    <span>Aktifkan Mode Gelap</span>
                  </>
                ) : (
                  <>
                    <Sun className="h-4 w-4 text-[#E8C76A]" />
                    <span>Mode Terang</span>
                  </>
                )}
              </button>
            </div>

            {/* Direct Theme Selector */}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onSetTheme('light')}
                aria-pressed={isLight}
                className={`flex h-11 items-center justify-center gap-2 rounded-xl border px-4 text-xs font-semibold transition-colors duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00E5FF] ${
                  isLight
                    ? 'border-cyan-600 bg-cyan-600 text-white'
                    : 'border-slate-200/85 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-[#1E293B] dark:bg-[#0E1729] dark:text-slate-300 dark:hover:border-slate-600 dark:hover:text-white'
                }`}
              >
                <Sun className="h-4 w-4" />
                <span>Mode Terang</span>
              </button>

              <button
                type="button"
                onClick={() => onSetTheme('dark')}
                aria-pressed={!isLight}
                className={`flex h-11 items-center justify-center gap-2 rounded-xl border px-4 text-xs font-semibold transition-colors duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00E5FF] ${
                  !isLight
                    ? 'border-[#00E5FF] bg-[#00E5FF] text-slate-950'
                    : 'border-slate-200/85 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-[#1E293B] dark:bg-[#0E1729] dark:text-slate-300 dark:hover:border-slate-600 dark:hover:text-white'
                }`}
              >
                <Moon className="h-4 w-4" />
                <span>Mode Gelap</span>
              </button>
            </div>
          </div>
        </section>

        {/* Account Profile Card */}
        <section
          aria-label="Informasi Akun"
          className="rounded-2xl border border-slate-200/85 bg-white p-5 dark:border-[#1E293B] dark:bg-[#0B1221] sm:p-6"
        >
          <div className="flex items-start justify-between gap-4 pb-5 border-b border-slate-200/80 dark:border-white/[0.08]">
            <div>
              <h3 className="font-display text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                Profil Akun Validator
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Identitas akun yang terhubung dengan node BossX Anda.
              </p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-500/25 bg-cyan-500/10 text-cyan-700 dark:border-[#22D3EE]/25 dark:bg-[#0E1E36] dark:text-[#22D3EE]">
              <UserCheck className="h-4 w-4" />
            </span>
          </div>

          <div className="mt-5 flex items-center gap-4 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5 dark:border-[#1F2D45] dark:bg-[#0E1729]">
            <div className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#C9A24D]/45 bg-[#0B0F19] shadow-sm dark:border-[#E2BC5E]/40">
              {profile.photoURL && !avatarError ? (
                <img
                  src={profile.photoURL}
                  alt={`Foto profil ${profile.displayName}`}
                  onError={() => setAvatarError(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="font-display text-sm font-bold tracking-tight text-[#E8C76A]">
                  {initials}
                </span>
              )}
            </div>
            <div className="min-w-0 leading-tight">
              <p className="truncate font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                {profile.displayName}
              </p>
              <p className="mt-1 font-mono text-xs text-[#9A7426] dark:text-[#E8C76A] tabular-nums">
                UID: {profile.validatorUid}
              </p>
            </div>
          </div>

          <dl className="mt-4 divide-y divide-slate-200/80 dark:divide-white/[0.06]">
            <div className="flex items-center justify-between gap-4 py-3 text-sm">
              <dt className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Nama Validator
              </dt>
              <dd className="font-display font-semibold text-slate-900 dark:text-slate-100 text-right truncate">
                {profile.displayName}
              </dd>
            </div>
            {profile.username && (
              <div className="flex items-center justify-between gap-4 py-3 text-sm">
                <dt className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  Username
                </dt>
                <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100 text-right">
                  @{profile.username}
                </dd>
              </div>
            )}
            {showEmail && (
              <div className="flex items-center justify-between gap-4 py-3 text-sm">
                <dt className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  Email
                </dt>
                <dd className="font-mono text-xs font-medium text-slate-700 dark:text-slate-300 text-right truncate">
                  {profile.email}
                </dd>
              </div>
            )}
            <div className="flex items-center justify-between gap-4 py-3 text-sm">
              <dt className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Metode Login
              </dt>
              <dd className="font-display text-xs font-semibold text-cyan-700 dark:text-[#22D3EE] text-right">
                {formatProviderLabel(profile.authProvider)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3 text-sm">
              <dt className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
                UID
              </dt>
              <dd className="font-mono font-semibold text-[#9A7426] dark:text-[#E8C76A] tabular-nums text-right">
                {profile.validatorUid}
              </dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={onSignOut}
            className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 text-xs font-semibold text-rose-700 hover:bg-rose-500/15 dark:border-rose-400/35 dark:text-rose-300 dark:hover:bg-rose-500/20 transition-colors"
          >
            <LogOut className="h-4 w-4" />
            <span>Keluar Akun</span>
          </button>
        </section>
      </div>
    </div>
  );
}
