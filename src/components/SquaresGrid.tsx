import { useEffect, useMemo, useState } from 'react';
import type { BoardConfig, QuarterResult, SquareCell } from '../shared/types.ts';
import { countRevealedAxisNumbers } from '../shared/americaMode.ts';
import { formatContactList } from '../shared/orgs.ts';
import {
  formatDollars,
  formatScoreEndingLabel,
  formatSquareCoord,
  getShortName,
} from '../lib/format.ts';
import { RefreshCw, Search, Star, Trophy, X } from 'lucide-react';

type GridFilter = 'all' | 'open' | 'taken' | 'america_mode';

interface SquaresGridProps {
  config: BoardConfig;
  squares: SquareCell[];
  quarters: QuarterResult[];
  searchQuery: string;
  onSearchChange: (value: string) => void;
  highlightedSupporterId: number | null;
  highlightedSquareCoord: { rowIndex: number; colIndex: number } | null;
  onClearExternalHighlight: () => void;
  onRefresh: () => void;
  refreshing: boolean;
}

export function SquaresGrid({
  config,
  squares,
  quarters,
  searchQuery,
  onSearchChange,
  highlightedSupporterId,
  highlightedSquareCoord,
  onClearExternalHighlight,
  onRefresh,
  refreshing,
}: SquaresGridProps) {
  const [filter, setFilter] = useState<GridFilter>('all');
  const [selectedSquare, setSelectedSquare] = useState<SquareCell | null>(null);

  // Reset local filter & selected square when switching between boards
  useEffect(() => {
    setFilter('all');
    setSelectedSquare(null);
  }, [config.orgId]);

  const gridRows = useMemo(() => {
    const rows: SquareCell[][] = Array.from({ length: 10 }, () => []);
    for (const sq of squares) {
      if (rows[sq.rowIndex]) {
        rows[sq.rowIndex][sq.colIndex] = sq;
      }
    }
    return rows;
  }, [squares]);

  const counts = useMemo(() => {
    let taken = 0;
    let america = 0;
    for (const sq of squares) {
      if (sq.supporterId !== null) {
        taken++;
        if (sq.purchaseMode === 'america_mode') america++;
      }
    }
    return {
      all: squares.length,
      open: squares.length - taken,
      taken,
      america,
    };
  }, [squares]);

  const showCustomPickUi = config.customPickEnabled || counts.america > 0;
  const effectiveFilter: GridFilter =
    filter === 'america_mode' && !showCustomPickUi ? 'all' : filter;

  const revealedColCount = countRevealedAxisNumbers(config.colNumbers);
  const revealedRowCount = countRevealedAxisNumbers(config.rowNumbers);
  const hasPartialReveal = !config.numbersLocked && (revealedColCount > 0 || revealedRowCount > 0);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const hasAnyFilter =
    effectiveFilter !== 'all' ||
    normalizedQuery.length > 0 ||
    highlightedSupporterId !== null ||
    highlightedSquareCoord !== null;

  function matchesActiveCriteria(cell: SquareCell): boolean {
    if (highlightedSquareCoord) {
      return (
        cell.rowIndex === highlightedSquareCoord.rowIndex &&
        cell.colIndex === highlightedSquareCoord.colIndex
      );
    }
    if (highlightedSupporterId !== null) {
      return cell.supporterId === highlightedSupporterId;
    }
    if (effectiveFilter === 'open' && cell.supporterId !== null) return false;
    if (effectiveFilter === 'taken' && cell.supporterId === null) return false;
    if (effectiveFilter === 'america_mode' && cell.purchaseMode !== 'america_mode') return false;
    if (normalizedQuery.length > 0) {
      return (cell.supporterName ?? '').toLowerCase().includes(normalizedQuery);
    }
    return true;
  }

  const quarterByKey = useMemo(() => {
    const map = new Map<string, QuarterResult>();
    for (const q of quarters) map.set(q.quarter, q);
    return map;
  }, [quarters]);

  const matchCount = useMemo(() => {
    if (!hasAnyFilter) return squares.length;
    return squares.filter((sq) => matchesActiveCriteria(sq)).length;
  }, [squares, effectiveFilter, normalizedQuery, highlightedSupporterId, highlightedSquareCoord]);

  const filterOptions: Array<{ key: GridFilter; label: string }> = [
    { key: 'all', label: `All (${counts.all})` },
    { key: 'open', label: `Open (${counts.open})` },
    { key: 'taken', label: `Taken (${counts.taken})` },
    ...(showCustomPickUi
      ? [{ key: 'america_mode' as const, label: `${config.customPickLabel} (${counts.america})` }]
      : []),
  ];

  const contactsDisplay = formatContactList(config.contactPrimary, config.contactSecondary);

  return (
    <section id="grid" aria-labelledby="grid-heading" className="scroll-mt-20">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-4">
        <div>
          <h2
            id="grid-heading"
            className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink"
          >
            The 10×10 Squares Board
          </h2>
          <p className="text-xs sm:text-sm text-ink-muted mt-1">
            Tap any square for details ·{' '}
            {config.numbersLocked
              ? `${config.teamAName} across top, ${config.teamBName} down left`
              : hasPartialReveal
                ? `Gold axis numbers are live ${config.customPickLabel} picks · Remaining ? digits lock before kickoff`
                : config.customPickEnabled
                  ? `${config.customPickLabel} picks reveal their score digits immediately · Remaining digits lock before kickoff`
                  : 'Axis numbers will be randomly drawn and locked before kickoff'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:flex-initial sm:w-56">
            <Search
              className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                onClearExternalHighlight();
                onSearchChange(e.target.value);
              }}
              placeholder="Find supporter name…"
              aria-label="Find supporter on the grid"
              className="w-full h-11 pl-9 pr-8 rounded-lg border border-hairline bg-surface text-sm text-ink placeholder:text-ink-muted/70 focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-ink-muted hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="h-11 px-3.5 rounded-lg border border-hairline bg-surface text-sm font-medium text-ink hover:bg-field-50 dark:hover:bg-field-900/40 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Filter Bar & Legend */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div
          role="group"
          aria-label="Filter squares"
          className="inline-flex items-center gap-1 p-1 rounded-lg bg-surface border border-hairline overflow-x-auto max-w-full"
        >
          {filterOptions.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                onClearExternalHighlight();
                setFilter(item.key);
              }}
              className={`min-h-[36px] px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                effectiveFilter === item.key &&
                highlightedSupporterId === null &&
                highlightedSquareCoord === null
                  ? 'bg-field-800 dark:bg-field-700 text-white'
                  : 'text-ink-muted hover:text-ink hover:bg-chalk'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-surface border border-hairline inline-block" />
            Open
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-field-100 dark:bg-field-900/70 border border-field-700/30 dark:border-field-600/50 inline-block" />
            Claimed
          </span>
          {showCustomPickUi && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-gold-100 dark:bg-[#352b11] border border-gold-500 inline-block" />
              {config.customPickLabel}
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-field-800 dark:bg-field-700 border border-gold-500 inline-block" />
            Quarter Winner
          </span>
        </div>
      </div>

      {/* Active Spotlight Banner */}
      {(highlightedSupporterId !== null || highlightedSquareCoord !== null || normalizedQuery.length > 0) && (
        <div className="mb-3 flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-field-50 dark:bg-field-900/40 border border-field-800/20 dark:border-field-600/40 text-xs sm:text-sm">
          <span className="text-field-900 dark:text-field-300 font-medium">
            Showing <strong className="font-mono tabular-nums">{matchCount}</strong> matching square
            {matchCount === 1 ? '' : 's'} on the board
          </span>
          <button
            type="button"
            onClick={() => {
              onClearExternalHighlight();
              onSearchChange('');
              setFilter('all');
            }}
            className="text-field-800 dark:text-gold-400 font-semibold hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Clear filter
          </button>
        </div>
      )}

      {/* 10x10 Grid Container (Mobile horizontal scroll with sticky Team B column; Full desktop fit) */}
      <div className="rounded-xl border border-hairline bg-surface overflow-hidden">
        {/* Top Team A Banner */}
        <div className="bg-field-800 dark:bg-field-900 text-white px-4 py-2.5 flex items-center justify-between border-b border-field-950/30">
          <span className="font-display text-lg sm:text-xl font-bold tracking-wide">
            {config.teamAName}
          </span>
          <span className="text-xs text-white/80 font-mono">
            Columns · Last Digit of Score
          </span>
        </div>

        <div className="overflow-x-auto">
          <div className="min-w-[680px] lg:min-w-0">
            <div className="grid grid-cols-[36px_44px_repeat(10,minmax(0,1fr))] sm:grid-cols-[42px_52px_repeat(10,minmax(0,1fr))]">
              {/* Top-left corner + Column Digit Headers */}
              <div className="bg-field-900 dark:bg-field-950 border-b border-field-950/40" />
              <div className="sticky left-0 z-20 bg-field-900 dark:bg-field-950 text-gold-400 border-b border-r border-field-950/40 flex items-center justify-center font-mono text-[11px] font-semibold">
                {config.numbersLocked || hasPartialReveal ? 'A/B' : 'GRID'}
              </div>
              {Array.from({ length: 10 }, (_, colIdx) => {
                const digit = config.colNumbers?.[colIdx] ?? null;
                const isPreLockRevealed = !config.numbersLocked && digit !== null;
                return (
                  <div
                    key={`col-header-${colIdx}`}
                    title={
                      isPreLockRevealed
                        ? `${config.teamAName} _${digit} (revealed by ${config.customPickLabel})`
                        : digit !== null
                          ? `${config.teamAName} _${digit}`
                          : 'Unrevealed column digit'
                    }
                    className={`border-b border-r last:border-r-0 border-hairline py-2.5 flex items-center justify-center font-mono text-sm sm:text-base font-bold tabular-nums ${
                      isPreLockRevealed
                        ? 'bg-gold-100 text-gold-600 dark:bg-[#342a10] dark:text-gold-300'
                        : digit !== null
                          ? 'bg-field-100/80 text-field-900 dark:bg-field-900/70 dark:text-field-300'
                          : 'bg-field-100/50 text-ink-muted/70 dark:bg-surface-alt dark:text-ink-muted'
                    }`}
                  >
                    {digit !== null ? digit : '?'}
                  </div>
                );
              })}

              {/* Team B Vertical Banner spanning all 10 rows */}
              <div
                className="row-span-10 bg-field-900 dark:bg-field-950 text-white flex items-center justify-center border-r border-field-950/40"
                style={{ gridRow: 'span 10 / span 10' }}
              >
                <span
                  className="font-display text-lg sm:text-xl font-bold tracking-wide whitespace-nowrap"
                  style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
                >
                  {config.teamBName}
                </span>
              </div>

              {/* 10 Rows */}
              {gridRows.map((rowCells, rowIdx) => {
                const rowDigit = config.rowNumbers?.[rowIdx] ?? null;
                const isRowPreLockRevealed = !config.numbersLocked && rowDigit !== null;

                return (
                  <div key={`row-wrap-${rowIdx}`} className="contents">
                    {/* Sticky Row Digit Header */}
                    <div
                      title={
                        isRowPreLockRevealed
                          ? `${config.teamBName} _${rowDigit} (revealed by ${config.customPickLabel})`
                          : rowDigit !== null
                            ? `${config.teamBName} _${rowDigit}`
                            : 'Unrevealed row digit'
                      }
                      className={`sticky left-0 z-10 border-b last:border-b-0 border-r border-hairline flex items-center justify-center font-mono text-sm sm:text-base font-bold tabular-nums ${
                        isRowPreLockRevealed
                          ? 'bg-gold-100 text-gold-600 dark:bg-[#342a10] dark:text-gold-300'
                          : rowDigit !== null
                            ? 'bg-field-100/95 text-field-900 dark:bg-field-900/85 dark:text-field-300'
                            : 'bg-field-100/50 text-ink-muted/70 dark:bg-surface-alt dark:text-ink-muted'
                      }`}
                    >
                      {rowDigit !== null ? rowDigit : '?'}
                    </div>

                    {/* 10 Square Cells */}
                    {rowCells.map((cell) => {
                      const isTaken = cell.supporterId !== null;
                      const isAmerica = cell.purchaseMode === 'america_mode';
                      const isWinner = cell.winningQuarters.length > 0;
                      const isMatch = matchesActiveCriteria(cell);
                      const isDimmed = hasAnyFilter && !isMatch;
                      const isSelected = selectedSquare?.id === cell.id;

                      const cellColDigit = config.colNumbers?.[cell.colIndex] ?? null;
                      const cellRowDigit = config.rowNumbers?.[cell.rowIndex] ?? null;
                      const hasBothDigits = cellColDigit !== null && cellRowDigit !== null;

                      let cellClasses =
                        'bg-surface text-ink-muted hover:bg-field-50/70 dark:hover:bg-field-900/35';
                      if (isWinner) {
                        cellClasses =
                          'bg-field-800 dark:bg-field-700 text-white hover:bg-field-700 dark:hover:bg-field-600';
                      } else if (isAmerica) {
                        cellClasses =
                          'bg-gold-50 dark:bg-[#2a2310] text-ink hover:bg-gold-100/80 dark:hover:bg-[#382e14]';
                      } else if (isTaken) {
                        cellClasses =
                          'bg-field-50 dark:bg-field-900/40 text-ink hover:bg-field-100/80 dark:hover:bg-field-900/65';
                      }

                      return (
                        <button
                          key={cell.id}
                          type="button"
                          onClick={() => setSelectedSquare(cell)}
                          aria-label={`Square ${formatScoreEndingLabel(
                            config.teamAName,
                            config.teamBName,
                            cell.rowIndex,
                            cell.colIndex,
                            config.rowNumbers,
                            config.colNumbers
                          )}: ${
                            cell.supporterName
                              ? `${cell.supporterName}${isAmerica ? ` (${config.customPickLabel})` : ''}`
                              : 'Open'
                          }`}
                          className={`relative min-h-[60px] sm:min-h-[68px] p-1.5 border-b border-r last:border-r-0 border-hairline flex flex-col items-center justify-center text-center transition-all duration-150 cursor-pointer ${cellClasses} ${
                            isDimmed ? 'opacity-25' : 'opacity-100'
                          } ${
                            isSelected
                              ? 'ring-2 ring-inset ring-gold-500 dark:ring-gold-400 z-10'
                              : hasAnyFilter && isMatch
                                ? 'ring-2 ring-inset ring-field-800 dark:ring-gold-400 z-10'
                                : ''
                          }`}
                        >
                          {isAmerica && !isWinner && (
                            <span
                              title={`${config.customPickLabel} Score Pick`}
                              className="inline-flex items-center gap-0.5 text-[9px] font-mono font-bold text-gold-600 dark:text-gold-300 leading-none mb-0.5 tabular-nums"
                            >
                              <Star className="w-2.5 h-2.5 fill-gold-500 text-gold-600 dark:fill-gold-400 dark:text-gold-300" aria-hidden="true" />
                              {hasBothDigits ? `${cellColDigit}–${cellRowDigit}` : 'PICK'}
                            </span>
                          )}

                          {isWinner && (
                            <span className="font-mono text-[10px] font-bold text-gold-400 leading-none mb-0.5">
                              {cell.winningQuarters.join('·')}
                            </span>
                          )}

                          {isTaken && cell.supporterName ? (
                            <span
                              className={`text-[11px] sm:text-xs font-semibold leading-tight line-clamp-2 break-words w-full ${
                                isWinner ? 'text-white' : 'text-ink'
                              }`}
                            >
                              {getShortName(cell.supporterName)}
                            </span>
                          ) : (
                            <span className="font-mono text-[10px] text-ink-muted/65 tabular-nums">
                              {formatSquareCoord(
                                cell.rowIndex,
                                cell.colIndex,
                                config.rowNumbers,
                                config.colNumbers
                              )}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Square Detail Modal / Mobile Bottom Sheet */}
      {selectedSquare && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedSquare(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="square-inspector-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-surface border border-hairline p-5 sm:p-6 shadow-xl"
          >
            <div className="w-10 h-1 rounded-full bg-hairline mx-auto mb-4 sm:hidden" />

            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-mono text-ink-muted tabular-nums">
                  {formatScoreEndingLabel(
                    config.teamAName,
                    config.teamBName,
                    selectedSquare.rowIndex,
                    selectedSquare.colIndex,
                    config.rowNumbers,
                    config.colNumbers
                  )}
                </div>
                <h3
                  id="square-inspector-title"
                  className="font-display text-2xl font-bold text-ink mt-0.5"
                >
                  {selectedSquare.supporterName ?? 'Open Square'}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setSelectedSquare(null)}
                aria-label="Close square details"
                className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-chalk cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 pt-4 border-t border-hairline space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">Status</span>
                <span className="font-semibold text-ink">
                  {selectedSquare.supporterId === null
                    ? 'Available to claim'
                    : selectedSquare.purchaseMode === 'america_mode'
                      ? `Claimed · ${config.customPickLabel}`
                      : 'Claimed · Random Draw'}
                </span>
              </div>

              {selectedSquare.purchaseMode === 'america_mode' &&
                config.colNumbers?.[selectedSquare.colIndex] !== null &&
                config.rowNumbers?.[selectedSquare.rowIndex] !== null && (
                  <div className="rounded-lg bg-gold-50 dark:bg-[#2a2310] border border-gold-500/40 p-3 text-xs text-ink flex items-center justify-between">
                    <span className="text-ink-muted">Locked Score Ending</span>
                    <span className="font-mono font-bold text-gold-600 dark:text-gold-300 tabular-nums">
                      {config.teamAName} _{config.colNumbers?.[selectedSquare.colIndex]} ·{' '}
                      {config.teamBName} _{config.rowNumbers?.[selectedSquare.rowIndex]}
                    </span>
                  </div>
                )}

              {selectedSquare.winningQuarters.length > 0 && (
                <div className="rounded-lg bg-field-50 dark:bg-field-900/40 border border-field-800/20 dark:border-field-600/40 p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-field-900 dark:text-field-300">
                    <Trophy className="w-4 h-4 text-gold-600 dark:text-gold-400" aria-hidden="true" />
                    <span>Quarter Winner</span>
                  </div>
                  {selectedSquare.winningQuarters.map((qk) => {
                    const qInfo = quarterByKey.get(qk);
                    return (
                      <div key={qk} className="flex items-center justify-between text-xs text-ink">
                        <span>{qInfo?.label ?? qk}</span>
                        <span className="font-mono font-bold text-field-800 dark:text-field-300 tabular-nums">
                          {qInfo ? formatDollars(qInfo.prizeCents) : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {selectedSquare.supporterId === null && (
                <p className="text-xs text-ink-muted leading-relaxed">
                  {config.customPickEnabled ? (
                    <>
                      Regular squares are assigned randomly for{' '}
                      <strong className="text-ink font-mono">
                        {formatDollars(config.squarePriceCents)}
                      </strong>
                      , or lock in your exact last-digit score pairing with {config.customPickLabel} for{' '}
                      <strong className="text-ink font-mono">
                        {formatDollars(config.americaModePriceCents)}
                      </strong>{' '}
                      (100% supports {config.orgName}).
                    </>
                  ) : (
                    <>
                      Squares are assigned randomly for{' '}
                      <strong className="text-ink font-mono">
                        {formatDollars(config.squarePriceCents)}
                      </strong>{' '}
                      ({config.potSplitPercent}% prize pot / {100 - config.potSplitPercent}% supports{' '}
                      {config.orgName}).
                    </>
                  )}
                </p>
              )}
            </div>

            <div className="mt-5 flex items-center gap-3">
              {selectedSquare.supporterId === null ? (
                <a
                  href="#claim-squares"
                  onClick={() => setSelectedSquare(null)}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-lg bg-field-800 dark:bg-field-700 text-white text-sm font-semibold text-center hover:bg-field-700 dark:hover:bg-field-600 transition-colors flex items-center justify-center"
                >
                  Contact {contactsDisplay} to Claim
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (selectedSquare.supporterName) {
                      onSearchChange(selectedSquare.supporterName);
                    }
                    setSelectedSquare(null);
                  }}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-lg bg-field-800 dark:bg-field-700 text-white text-sm font-semibold hover:bg-field-700 dark:hover:bg-field-600 transition-colors cursor-pointer"
                >
                  Highlight All Squares for {getShortName(selectedSquare.supporterName ?? '')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
