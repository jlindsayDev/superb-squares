import { useMemo, useState } from 'react';
import type { BoardConfig, QuarterResult, SquareCell } from '../shared/types.ts';
import { formatDollars, formatSquareCoord, getShortName } from '../lib/format.ts';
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

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const hasAnyFilter =
    filter !== 'all' ||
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
    if (filter === 'open' && cell.supporterId !== null) return false;
    if (filter === 'taken' && cell.supporterId === null) return false;
    if (filter === 'america_mode' && cell.purchaseMode !== 'america_mode') return false;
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
  }, [squares, filter, normalizedQuery, highlightedSupporterId, highlightedSquareCoord]);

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
            Tap any square to view details ·{' '}
            {config.numbersLocked
              ? `${config.teamAName} across top, ${config.teamBName} down left`
              : 'Random 0–9 digits lock before kickoff'}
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
              className="w-full h-11 pl-9 pr-8 rounded-lg border border-hairline bg-white text-sm text-ink placeholder:text-ink-muted/70 focus:border-field-800 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-ink-muted hover:text-ink"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="h-11 px-3.5 rounded-lg border border-hairline bg-white text-sm font-medium text-ink hover:bg-field-50 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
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
          className="inline-flex items-center gap-1 p-1 rounded-lg bg-white border border-hairline overflow-x-auto max-w-full"
        >
          {(
            [
              { key: 'all', label: `All (${counts.all})` },
              { key: 'open', label: `Open (${counts.open})` },
              { key: 'taken', label: `Taken (${counts.taken})` },
              { key: 'america_mode', label: `America Mode (${counts.america})` },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                onClearExternalHighlight();
                setFilter(item.key);
              }}
              className={`min-h-[36px] px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === item.key && highlightedSupporterId === null && highlightedSquareCoord === null
                  ? 'bg-field-800 text-white'
                  : 'text-ink-muted hover:text-ink hover:bg-chalk'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-white border border-hairline inline-block" />
            Open
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-field-100 border border-field-700/30 inline-block" />
            Claimed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-gold-100 border border-gold-500 inline-block" />
            America Mode
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-field-800 border border-gold-500 inline-block" />
            Quarter Winner
          </span>
        </div>
      </div>

      {/* Active Spotlight Banner */}
      {(highlightedSupporterId !== null || highlightedSquareCoord !== null || normalizedQuery.length > 0) && (
        <div className="mb-3 flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-field-50 border border-field-800/20 text-xs sm:text-sm">
          <span className="text-field-900 font-medium">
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
            className="text-field-800 font-semibold hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Clear filter
          </button>
        </div>
      )}

      {/* 10x10 Grid Container (Mobile horizontal scroll with sticky Team B column; Full desktop fit) */}
      <div className="rounded-xl border border-hairline bg-white overflow-hidden">
        {/* Top Team A Banner */}
        <div className="bg-field-800 text-white px-4 py-2.5 flex items-center justify-between">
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
              <div className="bg-field-900 border-b border-field-950/30" />
              <div className="sticky left-0 z-20 bg-field-900 text-gold-400 border-b border-r border-field-950/30 flex items-center justify-center font-mono text-[11px] font-semibold">
                {config.numbersLocked ? 'A/B' : 'GRID'}
              </div>
              {Array.from({ length: 10 }, (_, colIdx) => (
                <div
                  key={`col-header-${colIdx}`}
                  className="bg-field-100/80 border-b border-r last:border-r-0 border-hairline py-2.5 flex items-center justify-center font-mono text-sm sm:text-base font-bold text-field-900 tabular-nums"
                >
                  {config.colNumbers ? config.colNumbers[colIdx] : '?'}
                </div>
              ))}

              {/* Team B Vertical Banner spanning all 10 rows */}
              <div
                className="row-span-10 bg-field-900 text-white flex items-center justify-center border-r border-field-950/30"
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
              {gridRows.map((rowCells, rowIdx) => (
                <div key={`row-wrap-${rowIdx}`} className="contents">
                  {/* Sticky Row Digit Header */}
                  <div className="sticky left-0 z-10 bg-field-100/95 border-b last:border-b-0 border-r border-hairline flex items-center justify-center font-mono text-sm sm:text-base font-bold text-field-900 tabular-nums">
                    {config.rowNumbers ? config.rowNumbers[rowIdx] : '?'}
                  </div>

                  {/* 10 Square Cells */}
                  {rowCells.map((cell) => {
                    const isTaken = cell.supporterId !== null;
                    const isAmerica = cell.purchaseMode === 'america_mode';
                    const isWinner = cell.winningQuarters.length > 0;
                    const isMatch = matchesActiveCriteria(cell);
                    const isDimmed = hasAnyFilter && !isMatch;
                    const isSelected = selectedSquare?.id === cell.id;

                    let cellClasses =
                      'bg-white text-ink-muted hover:bg-field-50/70';
                    if (isWinner) {
                      cellClasses =
                        'bg-field-800 text-white hover:bg-field-700';
                    } else if (isAmerica) {
                      cellClasses =
                        'bg-gold-50 text-ink hover:bg-gold-100/80';
                    } else if (isTaken) {
                      cellClasses =
                        'bg-field-50 text-ink hover:bg-field-100/80';
                    }

                    return (
                      <button
                        key={cell.id}
                        type="button"
                        onClick={() => setSelectedSquare(cell)}
                        aria-label={`Square ${formatSquareCoord(cell.rowIndex, cell.colIndex, config.rowNumbers, config.colNumbers)}: ${
                          cell.supporterName
                            ? `${cell.supporterName}${isAmerica ? ' (America Mode)' : ''}`
                            : 'Open'
                        }`}
                        className={`relative min-h-[58px] sm:min-h-[66px] p-1.5 border-b border-r last:border-r-0 border-hairline flex flex-col items-center justify-center text-center transition-all duration-150 cursor-pointer ${cellClasses} ${
                          isDimmed ? 'opacity-25' : 'opacity-100'
                        } ${
                          isSelected
                            ? 'ring-2 ring-inset ring-gold-500 z-10'
                            : hasAnyFilter && isMatch
                              ? 'ring-2 ring-inset ring-field-800 z-10'
                              : ''
                        }`}
                      >
                        {isAmerica && !isWinner && (
                          <span
                            title="America Mode Pick"
                            className="absolute top-1 right-1 text-[9px] font-mono font-bold text-gold-600 leading-none inline-flex items-center gap-0.5"
                          >
                            <Star className="w-2.5 h-2.5 fill-gold-500 text-gold-600" aria-hidden="true" />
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
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Square Detail Modal / Mobile Bottom Sheet */}
      {selectedSquare && (
        <div
          className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedSquare(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="square-inspector-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white border border-hairline p-5 sm:p-6 shadow-xl"
          >
            <div className="w-10 h-1 rounded-full bg-hairline mx-auto mb-4 sm:hidden" />

            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-mono text-ink-muted tabular-nums">
                  {config.numbersLocked && config.colNumbers && config.rowNumbers
                    ? `${config.teamAName} ${config.colNumbers[selectedSquare.colIndex]} · ${config.teamBName} ${config.rowNumbers[selectedSquare.rowIndex]}`
                    : `Row ${selectedSquare.rowIndex + 1} · Column ${selectedSquare.colIndex + 1}`}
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
                      ? 'Claimed · America Mode Pick'
                      : 'Claimed · Random Draw'}
                </span>
              </div>

              {selectedSquare.winningQuarters.length > 0 && (
                <div className="rounded-lg bg-field-50 border border-field-800/20 p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-field-900">
                    <Trophy className="w-4 h-4 text-gold-600" aria-hidden="true" />
                    <span>Quarter Winner</span>
                  </div>
                  {selectedSquare.winningQuarters.map((qk) => {
                    const qInfo = quarterByKey.get(qk);
                    return (
                      <div key={qk} className="flex items-center justify-between text-xs text-ink">
                        <span>{qInfo?.label ?? qk}</span>
                        <span className="font-mono font-bold text-field-800 tabular-nums">
                          {qInfo ? formatDollars(qInfo.prizeCents) : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {selectedSquare.supporterId === null && (
                <p className="text-xs text-ink-muted leading-relaxed">
                  Regular squares are assigned randomly for{' '}
                  <strong className="text-ink font-mono">
                    {formatDollars(config.squarePriceCents)}
                  </strong>
                  , or lock in this exact square with America Mode for{' '}
                  <strong className="text-ink font-mono">
                    {formatDollars(config.americaModePriceCents)}
                  </strong>{' '}
                  (100% supports the Bobcats).
                </p>
              )}
            </div>

            <div className="mt-5 flex items-center gap-3">
              {selectedSquare.supporterId === null ? (
                <a
                  href="#claim-squares"
                  onClick={() => setSelectedSquare(null)}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-lg bg-field-800 text-white text-sm font-semibold text-center hover:bg-field-700 transition-colors flex items-center justify-center"
                >
                  Contact Doug or Josh to Claim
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
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-lg bg-field-800 text-white text-sm font-semibold hover:bg-field-700 transition-colors cursor-pointer"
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
