export const DEFAULT_ORG_SLUG = 'bobcats';

export const DEFAULT_CUSTOM_PICK_LABEL = 'Pick-Your-Numbers';

export interface DefaultOrgSeed {
  id: string;
  subdomain: string;
  name: string;
  subtitle: string;
  shortMark: string;
  fundraiserNote: string;
  customPickEnabled: boolean;
  customPickLabel: string;
  squarePriceCents: number;
  americaModePriceCents: number;
  potSplitPercent: number;
  fixedPrizePoolCents: number;
  venmoHandle: string;
  venmoUrl: string;
  contactPrimary: string;
  contactSecondary: string;
  q1Pct: number;
  q2Pct: number;
  q3Pct: number;
  q4Pct: number;
}

export const DEFAULT_ORG_SEEDS: readonly DefaultOrgSeed[] = [
  {
    id: 'bobcats',
    subdomain: 'bobcats',
    name: 'Bobcats',
    subtitle: 'Bobcats Softball Team Fundraiser',
    shortMark: 'BC',
    fundraiserNote: 'Gear, fields & tournament fees',
    customPickEnabled: false,
    customPickLabel: 'America Mode',
    squarePriceCents: 2000,
    americaModePriceCents: 10000,
    potSplitPercent: 0,
    fixedPrizePoolCents: 20000,
    venmoHandle: '@BobcatsSoftball',
    venmoUrl: 'https://venmo.com/u/BobcatsSoftball',
    contactPrimary: 'Doug Smith',
    contactSecondary: 'Josh Lindsay',
    q1Pct: 15,
    q2Pct: 25,
    q3Pct: 20,
    q4Pct: 40,
  },
  {
    id: 'hotshots',
    subdomain: 'hotshots',
    name: 'HotShots',
    subtitle: 'HotShots Team Fundraiser',
    shortMark: 'HS',
    fundraiserNote: 'Team gear, travel & tournament fees',
    customPickEnabled: false,
    customPickLabel: DEFAULT_CUSTOM_PICK_LABEL,
    squarePriceCents: 2000,
    americaModePriceCents: 10000,
    potSplitPercent: 0,
    fixedPrizePoolCents: 20000,
    venmoHandle: '@HotShotsSoftball',
    venmoUrl: 'https://venmo.com/u/HotShotsSoftball',
    contactPrimary: 'Mikey',
    contactSecondary: 'Ivory & Josh',
    q1Pct: 15,
    q2Pct: 25,
    q3Pct: 20,
    q4Pct: 40,
  },
];

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;

export function normalizeOrgSlug(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase();
  return SLUG_RE.test(cleaned) ? cleaned : null;
}

export function stripHostPort(rawHost: string): string {
  const first = rawHost.split(',')[0].trim().toLowerCase();
  if (first.startsWith('[')) {
    const endBracket = first.indexOf(']');
    return endBracket > 0 ? first.slice(0, endBracket + 1) : first;
  }
  return first.split(':')[0].trim();
}

export function isPreviewOrLocalHost(rawHost: string): boolean {
  const host = stripHostPort(rawHost);
  if (
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '[::1]'
  ) {
    return true;
  }
  return (
    host.endsWith('.run.app') ||
    host.endsWith('.workers.dev') ||
    host.endsWith('.pages.dev')
  );
}

/**
 * Extracts a candidate subdomain slug from a request host header.
 * Returns null for bare localhost, IP addresses, or platform preview hosts
 * (*.run.app, *.workers.dev, *.pages.dev). Supports *.localhost for local testing.
 */
export function extractSubdomainSlug(rawHost: string): string | null {
  const host = stripHostPort(rawHost);
  if (!host || isPreviewOrLocalHost(host)) {
    return null;
  }
  // Ignore IPv4 addresses
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    return null;
  }
  const parts = host.split('.').filter(Boolean);
  if (parts.length === 2 && parts[1] === 'localhost') {
    return normalizeOrgSlug(parts[0]);
  }
  if (parts.length < 3) {
    return null;
  }
  const firstLabel = parts[0];
  if (firstLabel === 'www') {
    return null;
  }
  return normalizeOrgSlug(firstLabel);
}

export function getSessionCookieName(orgId: string): string {
  const safe = normalizeOrgSlug(orgId) ?? DEFAULT_ORG_SLUG;
  return `squares_admin_session_${safe}`;
}

export const LEGACY_BOBCATS_SESSION_COOKIE = 'bobcats_admin_session';

export function formatContactList(primary: string, secondary: string): string {
  const p = primary.trim();
  const s = secondary.trim();
  if (p && s) return `${p} or ${s}`;
  return p || s || 'the organizers';
}
