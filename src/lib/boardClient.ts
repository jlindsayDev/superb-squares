/**
 * Builds standard JSON / CSRF headers for admin & auth requests.
 */
export function getAdminHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    'X-Requested-With': 'SquaresAdmin',
    ...(extra ?? {}),
  };
}
