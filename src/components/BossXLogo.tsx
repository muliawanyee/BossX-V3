import {useState} from 'react';

export const BOSSX_LOGO_URL =
  'https://i.ibb.co/qYBkPDH3/Picsart-25-04-01-16-25-47-054.png';

interface BossXLogoMarkProps {
  className?: string;
  roundedClassName?: string;
}

export function BossXLogoMark({
  className = 'h-9 w-9',
  roundedClassName = 'rounded-xl',
}: BossXLogoMarkProps) {
  const [imgError, setImgError] = useState(false);

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden border border-[#C9A24D]/40 bg-[#0B0F19] shadow-sm dark:border-[#E2BC5E]/35 ${roundedClassName} ${className}`}
    >
      {!imgError ? (
        <img
          src={BOSSX_LOGO_URL}
          alt="Logo BossX"
          onError={() => setImgError(true)}
          className="h-full w-full object-contain p-0.5"
        />
      ) : (
        <span className="font-display text-xs font-bold tracking-tight text-[#E8C76A]">
          BX
        </span>
      )}
    </div>
  );
}

interface BossXLogoProps {
  collapsed?: boolean;
}

export function BossXLogo({collapsed = false}: BossXLogoProps) {
  return (
    <div className="flex items-center gap-3 min-w-0">
      <BossXLogoMark className="h-9 w-9" />

      {!collapsed && (
        <div className="min-w-0 leading-tight">
          <span className="block font-display text-lg font-bold tracking-tight text-slate-900 dark:text-[#F5F6F8] whitespace-nowrap">
            BossX
          </span>
          <span className="mt-0.5 block font-display text-[11px] font-medium tracking-wide text-[#9A7426] dark:text-[#E8C76A] whitespace-nowrap">
            Masternode Validator
          </span>
        </div>
      )}
    </div>
  );
}
