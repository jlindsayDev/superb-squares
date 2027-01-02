import type { PayoutMode } from './types.ts';

export const DEFAULT_ORG_SLUG = 'hotshots';

export const DEFAULT_CUSTOM_PICK_LABEL = 'Pick-Your-Numbers';

export const DEFAULT_EVENT_NAME = 'Super Bowl LXI';
export const DEFAULT_EVENT_DATE = 'February 14, 2027';

export interface DefaultOrgSeed {
  id: string;
  subdomain: string;
  name: string;
  subtitle: string;
  shortMark: string;
  fundraiserNote: string;
  eventName: string;
  eventDate: string;
  payoutMode: PayoutMode;
  fixedQ1Cents: number;
  fixedQ2Cents: number;
  fixedQ3Cents: number;
  fixedQ4Cents: number;
  customPickEnabled: boolean;
  customPickLabel: string;
  squarePriceCents: number;
  americaModePriceCents: number;
  potSplitPercent: number;
  venmoHandle: string;
  venmoUrl: string;
  organizers: readonly string[];
  q1Pct: number;
  q2Pct: number;
  q3Pct: number;
  q4Pct: number;
}

export const HOTSHOTS_ORG_SEED: DefaultOrgSeed = {
  id: 'hotshots',
  subdomain: 'hotshots',
  name: 'HotShots',
  subtitle: 'Palm Springs Hotshots Fundraiser',
  shortMark: 'HS',
  fundraiserNote: 'Team gear, travel & tournament fees',
  eventName: DEFAULT_EVENT_NAME,
  eventDate: DEFAULT_EVENT_DATE,
  payoutMode: 'fixed',
  fixedQ1Cents: 15000,
  fixedQ2Cents: 15000,
  fixedQ3Cents: 15000,
  fixedQ4Cents: 30000,
  customPickEnabled: false,
  customPickLabel: DEFAULT_CUSTOM_PICK_LABEL,
  squarePriceCents: 2000,
  americaModePriceCents: 10000,
  potSplitPercent: 10,
  venmoHandle: '@HotShotsSoftball',
  venmoUrl: 'https://venmo.com/u/HotShotsSoftball',
  organizers: ['Mikey', 'Ivory', 'Josh'],
  q1Pct: 20,
  q2Pct: 20,
  q3Pct: 20,
  q4Pct: 40,
};

export const DEFAULT_ORG_SEEDS: readonly DefaultOrgSeed[] = [HOTSHOTS_ORG_SEED];

export function getSessionCookieName(orgId: string = DEFAULT_ORG_SLUG): string {
  const safe = orgId.trim().toLowerCase() || DEFAULT_ORG_SLUG;
  return `squares_admin_session_${safe}`;
}

/**
 * Sanitizes an organizer name array (trims, removes empty entries, caps length & count).
 */
export function sanitizeOrganizersList(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const cleaned: string[] = [];
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, 60);
    if (trimmed) {
      cleaned.push(trimmed);
    }
    if (cleaned.length >= 20) break;
  }
  return cleaned;
}

/**
 * Parses organizers from `organizers_json`, gracefully falling back to legacy
 * `contact_primary` / `contact_secondary` columns if `organizers_json` is null.
 */
export function parseOrganizersList(
  organizersJson: string | null | undefined,
  fallbackPrimary?: string | null,
  fallbackSecondary?: string | null
): string[] {
  if (organizersJson) {
    try {
      const parsed = JSON.parse(organizersJson);
      const list = sanitizeOrganizersList(parsed);
      if (list.length > 0) return list;
    } catch {
      // Fall through to legacy columns
    }
  }

  const legacy: string[] = [];
  for (const raw of [fallbackPrimary, fallbackSecondary]) {
    if (!raw || typeof raw !== 'string') continue;
    for (const part of raw.split(/\s*(?:&|,|\band\b|\bor\b)\s*/i)) {
      const trimmed = part.trim().slice(0, 60);
      if (trimmed) legacy.push(trimmed);
    }
  }
  return legacy.length > 0 ? legacy : [...HOTSHOTS_ORG_SEED.organizers];
}

/**
 * Formats a variable list of organizer names into natural English:
 *   [] -> "the organizers"
 *   ["Mikey"] -> "Mikey"
 *   ["Mikey", "Josh"] -> "Mikey or Josh"
 *   ["Mikey", "Ivory", "Josh"] -> "Mikey, Ivory, or Josh"
 */
export function formatOrganizerList(organizers: readonly string[]): string {
  const names = organizers.map((n) => n.trim()).filter(Boolean);
  if (names.length === 0) return 'the organizers';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} or ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, or ${names[names.length - 1]}`;
}
