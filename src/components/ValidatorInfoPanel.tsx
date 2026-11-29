import {Info} from 'lucide-react';

interface ValidatorInfoPanelProps {
  isRunning: boolean;
  hasActiveContract: boolean;
  hasStarted: boolean;
  remainingSeconds: number;
  activeStakeAmount: number;
  rewardPerSecond: number;
}

function formatRemainingText(seconds: number, isRunning: boolean): string {
  const clamped = Math.max(0, Math.floor(seconds));
  if (clamped <= 0) {
    return '0 detik (Masa Berlaku Habis)';
  }
  return `${clamped.toLocaleString('id-ID')} detik (${isRunning ? 'Berjalan · Node Aktif' : 'Tetap Berjalan · Node Off'})`;
}

export function ValidatorInfoPanel({
  isRunning,
  hasActiveContract,
  hasStarted,
  remainingSeconds,
  activeStakeAmount,
  rewardPerSecond,
}: ValidatorInfoPanelProps) {
  const validityLabel = hasStarted
    ? formatRemainingText(remainingSeconds, isRunning)
    : '40.000.000 detik (Belum dimulai)';

  const nodeStatusLabel = isRunning
    ? 'Aktif (Running · Terkunci s/d 06:00:00)'
    : hasActiveContract
      ? 'Siap / Off (Klik Power ON)'
      : 'Non-Aktif';

  return (
    <section
      aria-label="Informasi Sistem BossX Validator"
      className="rounded-2xl border border-slate-200/85 bg-white p-5 dark:border-[#1E293B] dark:bg-[#0B1221] sm:p-6"
    >
      <div className="flex items-center gap-2.5 pb-4">
        <Info
          className="h-4 w-4 shrink-0 text-cyan-700 dark:text-[#22D3EE]"
          strokeWidth={2.1}
        />
        <h2 className="font-display text-base font-semibold tracking-tight text-cyan-700 dark:text-[#22D3EE] whitespace-nowrap">
          Informasi Sistem BossX Validator
        </h2>
      </div>

      <div className="grid grid-cols-1 gap-x-10 lg:grid-cols-2">
        {/* Left Specification Column */}
        <dl className="divide-y divide-slate-200/80 dark:divide-white/[0.06]">
          <div className="flex items-center justify-between gap-4 py-3 text-xs sm:text-sm">
            <dt className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Node Status:
            </dt>
            <dd
              className={`font-semibold text-right ${
                isRunning
                  ? 'text-emerald-600 dark:text-[#22C55E]'
                  : hasActiveContract
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {nodeStatusLabel}
            </dd>
          </div>

          <div className="flex items-center justify-between gap-4 py-3 text-xs sm:text-sm">
            <dt className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Contract Status:
            </dt>
            <dd
              className={`font-semibold whitespace-nowrap ${
                hasActiveContract
                  ? 'text-emerald-600 dark:text-[#22C55E]'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {hasActiveContract ? 'Aktif' : 'Non-Aktif'}
            </dd>
          </div>

          <div className="flex items-center justify-between gap-4 py-3 text-xs sm:text-sm">
            <dt className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Auto Stop:
            </dt>
            <dd className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums text-right">
              Setiap hari jam 06:00:00 (Aktifkan lagi 06:00:01)
            </dd>
          </div>

          <div className="flex items-center justify-between gap-4 py-3 text-xs sm:text-sm">
            <dt className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Auto Claim:
            </dt>
            <dd className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums text-right">
              Setiap 60 detik (masuk Reward Validasi)
            </dd>
          </div>

          <div className="flex items-center justify-between gap-4 py-3 text-xs sm:text-sm">
            <dt className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Rate Reward (15%/bln):
            </dt>
            <dd className="font-mono font-semibold text-emerald-600 dark:text-[#22C55E] tabular-nums text-right">
              {activeStakeAmount > 0
                ? `${rewardPerSecond.toFixed(8)} BossX/detik`
                : '15% / 30 hari (2.592.000 dtk)'}
            </dd>
          </div>
        </dl>

        {/* Right Specification Column */}
        <dl className="divide-y divide-slate-200/80 border-t border-slate-200/80 dark:divide-white/[0.06] dark:border-white/[0.06] lg:border-t-0">
          <div className="flex items-center justify-between gap-4 py-3 text-xs sm:text-sm">
            <dt className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Masa Berlaku Validasi:
            </dt>
            <dd className="font-semibold text-red-600 dark:text-red-400 tabular-nums text-right">
              {validityLabel}
            </dd>
          </div>

          <div className="flex items-center justify-between gap-4 py-3 text-xs sm:text-sm">
            <dt className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Minimal Stake:
            </dt>
            <dd className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums text-right">
              10 BossX (via Access Key)
            </dd>
          </div>

          <div className="flex items-center justify-between gap-4 py-3 text-xs sm:text-sm">
            <dt className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Stake Aktif:
            </dt>
            <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums text-right">
              {activeStakeAmount > 0
                ? `${activeStakeAmount.toFixed(2)} BossX`
                : '0.00 BossX'}
            </dd>
          </div>

          <div className="flex items-center justify-between gap-4 py-3 text-xs sm:text-sm">
            <dt className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Fee Generate Key:
            </dt>
            <dd className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums text-right">
              1 BossX
            </dd>
          </div>

          <div className="flex items-center justify-between gap-4 py-3 text-xs sm:text-sm">
            <dt className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Claim Reward:
            </dt>
            <dd className="font-semibold text-slate-900 dark:text-slate-100 text-right">
              Tanpa minimal (kapan saja)
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
