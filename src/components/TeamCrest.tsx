import { HOTSHOTS_BRAND_ASSETS } from '../lib/orgTheme.ts';

interface TeamCrestProps {
  orgName?: string;
  surface?: 'auto' | 'dark';
  className?: string;
}

export function TeamCrest({
  orgName = 'HotShots',
  surface = 'auto',
  className = 'w-12 h-12',
}: TeamCrestProps) {
  if (surface === 'dark') {
    return (
      <div
        className={`${className} rounded-xl bg-[#352068] flex items-center justify-center shrink-0`}
      >
        <img
          src={HOTSHOTS_BRAND_ASSETS.orbitSunsetCream}
          alt={`${orgName} Orbit H insignia`}
          referrerPolicy="no-referrer"
          className="w-full h-full object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className={`${className} rounded-xl bg-[#FFF2E1] dark:bg-[#352068] flex items-center justify-center shrink-0`}
    >
      <img
        src={HOTSHOTS_BRAND_ASSETS.orbitSunsetPurple}
        alt={`${orgName} Orbit H insignia`}
        referrerPolicy="no-referrer"
        className="w-full h-full object-contain dark:hidden"
      />
      <img
        src={HOTSHOTS_BRAND_ASSETS.orbitSunsetCream}
        alt={`${orgName} Orbit H insignia`}
        referrerPolicy="no-referrer"
        className="w-full h-full object-contain hidden dark:block"
      />
    </div>
  );
}
