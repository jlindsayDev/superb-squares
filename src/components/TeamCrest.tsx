import { useEffect, useState } from 'react';
import { HOTSHOTS_BRAND_ASSETS, isHotshotsOrg } from '../lib/orgTheme.ts';

interface TeamCrestProps {
  orgId?: string;
  orgName?: string;
  shortMark?: string;
  surface?: 'auto' | 'dark';
  className?: string;
}

const BOBCATS_CREST_SRC = '/src/assets/images/bobcats_crest_1796852248450.jpg';

export function TeamCrest({
  orgId = 'bobcats',
  orgName = 'Super Bowl Squares',
  shortMark = 'SB',
  surface = 'auto',
  className = 'w-12 h-12',
}: TeamCrestProps) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [orgId]);

  const isBobcats = orgId === 'bobcats';
  const isHotshots = isHotshotsOrg(orgId);
  const monogram = (shortMark || orgName.slice(0, 2) || 'SB').trim().toUpperCase().slice(0, 3);

  if (isHotshots && !imageFailed) {
    if (surface === 'dark') {
      return (
        <div
          className={`${className} rounded-xl bg-[#352068] flex items-center justify-center shrink-0`}
        >
          <img
            src={HOTSHOTS_BRAND_ASSETS.orbitSunsetCream}
            alt={`${orgName} Orbit H insignia`}
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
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
          onError={() => setImageFailed(true)}
          className="w-full h-full object-contain dark:hidden"
        />
        <img
          src={HOTSHOTS_BRAND_ASSETS.orbitSunsetCream}
          alt={`${orgName} Orbit H insignia`}
          referrerPolicy="no-referrer"
          onError={() => setImageFailed(true)}
          className="w-full h-full object-contain hidden dark:block"
        />
      </div>
    );
  }

  if (!isBobcats || imageFailed) {
    return (
      <div
        className={`${className} rounded-xl bg-field-800 dark:bg-field-900 border border-gold-500/60 flex items-center justify-center shrink-0`}
        aria-label={`${orgName} team emblem`}
      >
        <svg viewBox="0 0 40 40" className="w-4/5 h-4/5" fill="none" aria-hidden="true">
          <path
            d="M20 3.5L34.5 9.5V20.8C34.5 28.9 28.1 34.4 20 37C11.9 34.4 5.5 28.9 5.5 20.8V9.5L20 3.5Z"
            fill="currentColor"
            className="text-field-800"
            stroke="#D4A017"
            strokeWidth="2.4"
          />
          <path
            d="M20 7.2L30.8 11.7V20.4C30.8 26.6 26 30.8 20 33C14 30.8 9.2 26.6 9.2 20.4V11.7L20 7.2Z"
            stroke="#D4A017"
            strokeOpacity="0.35"
            strokeWidth="1"
          />
          <text
            x="20"
            y="25.2"
            textAnchor="middle"
            fill="#F4C747"
            fontFamily="Barlow Condensed, sans-serif"
            fontWeight="700"
            fontSize={monogram.length >= 3 ? '12.5' : '15.5'}
            letterSpacing="0.5"
          >
            {monogram}
          </text>
        </svg>
      </div>
    );
  }

  return (
    <img
      src={BOBCATS_CREST_SRC}
      alt={`${orgName} varsity shield crest`}
      referrerPolicy="no-referrer"
      onError={() => setImageFailed(true)}
      className={`${className} object-contain rounded-lg bg-white shrink-0`}
    />
  );
}
