import { normalizeOrgSlug } from '../shared/orgs.ts';

/**
 * Reads an explicit `?board=<slug>` preview override from the current URL.
 * Returns null on standard subdomain visits or when no valid slug is present.
 */
export function getPreviewBoardSlugFromSearch(search?: string): string | null {
  if (typeof window === 'undefined' && search === undefined) return null;
  const rawSearch = search !== undefined ? search : window.location.search;
  const params = new URLSearchParams(rawSearch);
  return normalizeOrgSlug(params.get('board'));
}

/**
 * Builds an API URL, appending `?board=<slug>` (or `&board=<slug>`) when
 * a preview board override is active. On real team subdomains the server
 * authoritatively resolves the tenant from the Host header and ignores this param.
 */
export function apiUrl(path: string, boardSlug?: string | null): string {
  const slug = normalizeOrgSlug(boardSlug ?? getPreviewBoardSlugFromSearch());
  if (!slug) return path;
  const separator = path.includes('?') ? '&' : '?';
  return `${path}${separator}board=${encodeURIComponent(slug)}`;
}

/**
 * Builds standard JSON / CSRF headers for admin & auth requests.
 */
export function getBoardHeaders(
  boardSlug?: string | null,
  extra?: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'SquaresAdmin',
    ...(extra ?? {}),
  };
  const slug = normalizeOrgSlug(boardSlug ?? getPreviewBoardSlugFromSearch());
  if (slug) {
    headers['X-Board-Slug'] = slug;
  }
  return headers;
}

/**
 * Builds a client path (`/` or `/admin`) preserving `?board=<slug>` when active.
 */
export function buildClientPath(targetPath: '/' | '/admin', boardSlug?: string | null): string {
  const slug = normalizeOrgSlug(boardSlug ?? getPreviewBoardSlugFromSearch());
  if (!slug) return targetPath;
  return `${targetPath}?board=${encodeURIComponent(slug)}`;
}
