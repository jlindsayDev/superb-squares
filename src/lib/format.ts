export function formatDollars(cents: number): string {
  const value = cents / 100;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatExactDollars(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function getShortName(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 12) return trimmed;
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    const first = parts[0];
    const lastInitial = parts[parts.length - 1][0];
    const compact = `${first} ${lastInitial}.`;
    if (compact.length <= 13) return compact;
    return `${first.slice(0, 9)} ${lastInitial}.`;
  }
  return `${trimmed.slice(0, 11)}…`;
}

export function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function getSquareNumber(rowIndex: number, colIndex: number): number {
  return rowIndex * 10 + colIndex + 1;
}

export function formatSquareCoord(
  rowIndex: number,
  colIndex: number,
  rowNumbers: (number | null)[] | null,
  colNumbers: (number | null)[] | null
): string {
  const colDigit = colNumbers?.[colIndex] ?? null;
  const rowDigit = rowNumbers?.[rowIndex] ?? null;
  if (colDigit !== null || rowDigit !== null) {
    const colLabel = colDigit !== null ? String(colDigit) : '?';
    const rowLabel = rowDigit !== null ? String(rowDigit) : '?';
    return `${colLabel}-${rowLabel}`;
  }
  return `#${getSquareNumber(rowIndex, colIndex)}`;
}

export function formatScoreEndingLabel(
  teamAName: string,
  teamBName: string,
  rowIndex: number,
  colIndex: number,
  rowNumbers: (number | null)[] | null,
  colNumbers: (number | null)[] | null
): string {
  const squareNum = getSquareNumber(rowIndex, colIndex);
  const colDigit = colNumbers?.[colIndex] ?? null;
  const rowDigit = rowNumbers?.[rowIndex] ?? null;
  if (colDigit !== null || rowDigit !== null) {
    const aPart = colDigit !== null ? `_${colDigit}` : '?';
    const bPart = rowDigit !== null ? `_${rowDigit}` : '?';
    return `Square #${squareNum} · ${teamAName} ${aPart} · ${teamBName} ${bPart}`;
  }
  return `Square #${squareNum}`;
}

export function formatTimestamp(isoOrSqliteUtc: string): string {
  const normalized = isoOrSqliteUtc.includes('T')
    ? isoOrSqliteUtc
    : `${isoOrSqliteUtc.replace(' ', 'T')}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return isoOrSqliteUtc;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function getSafeExternalHref(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return '#claim-squares';
}
