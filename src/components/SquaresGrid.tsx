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
import { isHotshotsOrg } from '../lib/orgTheme.ts';
import { RefreshCw, Search, Star, Trophy, X } from 'lucide-react';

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
  const [openOnly, setOpenOnly] = useState(false);
  const [selectedSquare, setSelectedSquare] = useState<SquareCell | null>(null);

  // Reset local filter & selected square when switching between boards
  useEffect(() => {
    setOpenOnly(false);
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
      open: squares.length - taken,
      taken,
      america,
    };
  }, [squares]);

  const showCustomPickLegend = config.customPickEnabled || counts.america > 0;

  const revealedColCount = countRevealedAxisNumbers(config.colNumbers);
  const revealedRowCount = countRevealedAxisNumbers(config.rowNumbers);
  const hasPartialReveal = !config.numbersLocked && (revealedColCount > 0 || revealedRowCount > 0);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const hasAnyFilter =
    openOnly ||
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
    if (openOnly && cell.supporterId !== null) return false;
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
  }, [squares, openOnly, normalizedQuery, highlightedSupporterId, highlightedSquareCoord]);

  const contactsDisplay = formatContactList(config.contactPrimary, config.contactSecondary);

  return (
    <section id="grid" aria-label="10 by 10 Squares Board" className="scroll-mt-16">
      {/* Compact Single-Row Toolbar */}
      <div className="flex items-center gap-2 mb-2">
        <div className="relative flex-1 min-w-0">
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
            className="w-full h-10 pl-9 pr-8 rounded-lg border border-hairline bg-surface text-base sm:text-sm text-ink placeholder:text-ink-muted/70 focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            onClearExternalHighlight();
            setOpenOnly((prev) => !prev);
          }}
          aria-pressed={openOnly}
          className={`h-10 px-3 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            openOnly && highlightedSupporterId === null && highlightedSquareCoord === null
              ? 'bg-field-800 dark:bg-field-700 border-field-800 dark:border-field-700 text-white'
              : 'bg-surface border-hairline text-ink hover:bg-field-50 dark:hover:bg-field-900/40'
          }`}
        >
          Open ({counts.open})
        </button>

        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label="Refresh board"
          title="Refresh board"
          className="h-10 w-10 rounded-lg border border-hairline bg-surface text-ink hover:bg-field-50 dark:hover:bg-field-900/40 transition-colors inline-flex items-center justify-center shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>
      </div>

      {/* Active Spotlight Banner */}
      {(highlightedSupporterId !== null || highlightedSquareCoord !== null || normalizedQuery.length > 0) && (
        <div className="mb-2 flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-field-50 dark:bg-field-900/40 border border-field-800/20 dark:border-field-600/40 text-xs">
          <span className="text-field-900 dark:text-field-300 font-medium">
            Showing <strong className="font-mono tabular-nums">{matchCount}</strong> square
            {matchCount === 1 ? '' : 's'}
          </span>
          <button
            type="button"
            onClick={() => {
              onClearExternalHighlight();
              onSearchChange('');
              setOpenOnly(false);
            }}
            className="text-field-800 dark:text-gold-400 font-semibold hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Clear
          </button>
        </div>
      )}

      {/* 10x10 Grid Container (Tight mobile fit with sticky Team B column; Full desktop fit) */}
      <div className="rounded-xl border border-hairline bg-surface overflow-hidden">
        {isHotshotsOrg(config.orgId) && (
          <div className="h-[3px] w-full hotshots-sunset-rule" aria-hidden="true" />
        )}
        {/* Top Team A Banner */}
        <div className="bg-field-800 dark:bg-field-900 text-white px-3 py-1.5 sm:px-4 sm:py-2 flex items-center justify-between border-b border-field-950/30">
          <span className="font-display text-base sm:text-xl font-bold tracking-wide">
            {config.teamAName}
          </span>
          <span className="text-[11px] text-white/80 font-mono">
            Tap any square for details
          </span>
        </div>

        <div className="overflow-x-auto">
          <div className="min-w-[540px] lg:min-w-0">
            <div className="grid grid-cols-[28px_34px_repeat(10,minmax(0,1fr))] sm:grid-cols-[36px_46px_repeat(10,minmax(0,1fr))]">
              {/* Top-left corner + Column Digit Headers */}
              <div className="bg-field-900 dark:bg-field-950 border-b border-field-950/40" />
              <div className="sticky left-0 z-20 bg-field-900 dark:bg-field-950 text-gold-400 border-b border-r border-field-950/40 flex items-center justify-center font-mono text-[10px] font-semibold">
                {config.numbersLocked || hasPartialReveal ? 'A/B' : '#'}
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
                    className={`border-b border-r last:border-r-0 border-hairline py-1.5 sm:py-2 flex items-center justify-center font-mono text-xs sm:text-sm font-bold tabular-nums ${
                      isPreLockRevealed
                        ? 'bg-gold-100 text-gold-600 dark:bg-pick-surface-strong dark:text-gold-300'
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
                  className="font-display text-base sm:text-xl font-bold tracking-wide whitespace-nowrap"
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
                      className={`sticky left-0 z-10 border-b last:border-b-0 border-r border-hairline flex items-center justify-center font-mono text-xs sm:text-sm font-bold tabular-nums ${
                        isRowPreLockRevealed
                          ? 'bg-gold-100 text-gold-600 dark:bg-pick-surface-strong dark:text-gold-300'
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
                          'bg-gold-50 dark:bg-pick-surface text-ink hover:bg-gold-100/80 dark:hover:bg-pick-surface-strong';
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
                          className={`relative min-h-[48px] sm:min-h-[58px] p-1 border-b border-r last:border-r-0 border-hairline flex flex-col items-center justify-center text-center transition-all duration-150 cursor-pointer ${cellClasses} ${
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
                            <span className="font-mono text-[9px] font-bold text-gold-400 leading-none mb-0.5">
                              {cell.winningQuarters.join('·')}
                            </span>
                          )}

                          {isTaken && cell.supporterName ? (
                            <span
                              className={`text-[10px] sm:text-xs font-semibold leading-tight line-clamp-2 break-words w-full ${
                                isWinner ? 'text-white' : 'text-ink'
                              }`}
                            >
                              {getShortName(cell.supporterName)}
                            </span>
                          ) : (
                            <span className="font-mono text-[9px] sm:text-[10px] text-ink-muted/60 tabular-nums">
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

      {/* Quiet Compact Legend Directly Below Grid */}
      <div className="mt-2 px-0.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-xs bg-surface border border-hairline inline-block" />
            Open
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-xs bg-field-100 dark:bg-field-900/70 border border-field-700/30 dark:border-field-600/50 inline-block" />
            Claimed
          </span>
          {showCustomPickLegend && (
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-gold-100 dark:bg-pick-surface-strong border border-gold-500 inline-block" />
              {config.customPickLabel}
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-xs bg-field-800 dark:bg-field-700 border border-gold-500 inline-block" />
            Winner
          </span>
        </div>
        <span className="sm:hidden text-ink-muted/80">Swipe grid horizontally →</span>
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
            className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-surface border border-hairline p-5 shadow-xl"
          >
            <div className="w-10 h-1 rounded-full bg-hairline mx-auto mb-3 sm:hidden" />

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

            <div className="mt-3 pt-3 border-t border-hairline space-y-2.5 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">Status</span>
                <span className="font-semibold text-ink">
                  {selectedSquare.supporterId === null
                    ? 'Available'
                    : selectedSquare.purchaseMode === 'america_mode'
                      ? `Claimed · ${config.customPickLabel}`
                      : 'Claimed · Random Draw'}
                </span>
              </div>

              {selectedSquare.purchaseMode === 'america_mode' &&
                config.colNumbers?.[selectedSquare.colIndex] !== null &&
                config.rowNumbers?.[selectedSquare.rowIndex] !== null && (
                  <div className="rounded-lg bg-gold-50 dark:bg-pick-surface border border-gold-500/40 p-2.5 text-xs text-ink flex items-center justify-between">
                    <span className="text-ink-muted">Locked Score Ending</span>
                    <span className="font-mono font-bold text-gold-600 dark:text-gold-300 tabular-nums">
                      {config.teamAName} _{config.colNumbers?.[selectedSquare.colIndex]} ·{' '}
                      {config.teamBName} _{config.rowNumbers?.[selectedSquare.rowIndex]}
                    </span>
                  </div>
                )}

              {selectedSquare.winningQuarters.length > 0 && (
                <div className="rounded-lg bg-field-50 dark:bg-field-900/40 border border-field-800/20 dark:border-field-600/40 p-2.5 space-y-1">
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
                      Standard random squares are{' '}
                      <strong className="text-ink font-mono">
                        {formatDollars(config.squarePriceCents)}
                      </strong>
                      , or pick exact score digits with {config.customPickLabel} for{' '}
                      <strong className="text-ink font-mono">
                        {formatDollars(config.americaModePriceCents)}
                      </strong>
                      .
                    </>
                  ) : (
                    <>
                      Squares are assigned randomly for{' '}
                      <strong className="text-ink font-mono">
                        {formatDollars(config.squarePriceCents)}
                      </strong>
                      .
                    </>
                  )}
                </p>
              )}
            </div>

            <div className="mt-4 flex items-center gap-3">
              {selectedSquare.supporterId === null ? (
                <a
                  href="#claim-squares"
                  onClick={() => setSelectedSquare(null)}
                  className="flex-1 min-h-[44px] px-4 py-2 rounded-lg bg-field-800 dark:bg-field-700 text-white text-sm font-semibold text-center hover:bg-field-700 dark:hover:bg-field-600 transition-colors flex items-center justify-center"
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
                  className="flex-1 min-h-[44px] px-4 py-2 rounded-lg bg-field-800 dark:bg-field-700 text-white text-sm font-semibold hover:bg-field-700 dark:hover:bg-field-600 transition-colors cursor-pointer"
                >
                  Highlight {getShortName(selectedSquare.supporterName ?? '')}&apos;s Squares
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
