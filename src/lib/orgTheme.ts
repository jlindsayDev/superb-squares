export const HOTSHOTS_ORG_ID = 'hotshots';

export const HOTSHOTS_BRAND_ASSETS = {
  orbitSunsetPurple: '/src/assets/brand/hotshots/Orbit-H-C2-Sunset-Purple.svg',
  orbitSunsetCream: '/src/assets/brand/hotshots/Orbit-H-C2-Sunset-Cream.svg',
  wordmarkPurple: '/src/assets/brand/hotshots/Hotshots-Wordmark-Purple.svg',
  wordmarkCream: '/src/assets/brand/hotshots/Hotshots-Wordmark-Cream.svg',
  lockupPurple: '/src/assets/brand/hotshots/Hotshots-Lockup-Purple.svg',
  lockupCream: '/src/assets/brand/hotshots/Hotshots-Lockup-Cream.svg',
  classicSun: '/src/assets/brand/hotshots/Hotshots-Classic-Sun.svg',
  desertLandscape: '/src/assets/brand/hotshots/Hotshots-Desert-Landscape.svg',
} as const;

export function isHotshotsOrg(orgId: string | null | undefined): boolean {
  return (orgId ?? '').trim().toLowerCase() === HOTSHOTS_ORG_ID;
}

export function getOrgQrColor(orgId: string | null | undefined): string {
  return isHotshotsOrg(orgId) ? '#352068' : '#14452F';
}

export function applyOrgTheme(orgId: string | null | undefined): void {
  if (typeof document === 'undefined') return;
  const hotshots = isHotshotsOrg(orgId);

  if (hotshots) {
    document.documentElement.dataset.org = HOTSHOTS_ORG_ID;
  } else {
    delete document.documentElement.dataset.org;
  }

  // Sync favicon to official Hotshots Orbit H when viewing HotShots board
  let iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (hotshots) {
    if (!iconLink) {
      iconLink = document.createElement('link');
      iconLink.rel = 'icon';
      iconLink.type = 'image/svg+xml';
      document.head.appendChild(iconLink);
    }
    iconLink.type = 'image/svg+xml';
    iconLink.href = HOTSHOTS_BRAND_ASSETS.orbitSunsetPurple;
  } else if (iconLink && iconLink.href.includes('Orbit-H-C2')) {
    iconLink.remove();
  }
}
