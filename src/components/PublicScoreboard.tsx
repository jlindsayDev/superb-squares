import type { BoardConfig, QuarterResult } from '../shared/types.ts';
import { countRevealedAxisNumbers } from '../shared/americaMode.ts';
import { formatDollars } from '../lib/format.ts';
import { Trophy } from 'lucide-react';

interface PublicScoreboardProps {
  config: BoardConfig;
  quarters: QuarterResult[];
  activeQuarter: string | null;
  onSelectQuarter: (q: QuarterResult) => void;
}

export function PublicScoreboard({
  config,
  quarters,
  activeQuarter,
  onSelectQuarter,
}: PublicScoreboardProps) {
  const revealedCols = countRevealedAxisNumbers(config.colNumbers);
  const revealedRows = countRevealedAxisNumbers(config.rowNumbers);
  const hasPartialReveal = !config.numbersLocked && (revealedCols > 0 || revealedRows > 0);

  return (
    <section id="scoreboard" aria-labelledby="scoreboard-heading" className="scroll-mt-20">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
        <h2
          id="scoreboard-heading"
          className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink"
        >
          Quarterly Scoreboard &amp; Winners
        </h2>
        <p className="text-xs sm:text-sm text-ink-muted">
          {config.numbersLocked
            ? 'Numbers locked · Click a quarter to spotlight its square'
            : hasPartialReveal
              ? `${config.customPickLabel} digits revealed early · Remaining digits lock before kickoff`
              : 'Axis numbers will be drawn and locked before kickoff'}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {quarters.map((q) => {
          const hasScore = q.teamAScore !== null && q.teamBScore !== null;
          const isSelected = activeQuarter === q.quarter;
          const hasWinner = q.winningSquare !== null;

          return (
            <button
              key={q.quarter}
              type="button"
              onClick={() => onSelectQuarter(q)}
              disabled={!hasWinner}
              className={`text-left rounded-xl border p-4 transition-all duration-150 ${
                isSelected
                  ? 'border-field-800 dark:border-gold-400 bg-field-50 dark:bg-field-900/40 ring-2 ring-field-800/20 dark:ring-gold-400/25'
                  : hasWinner
                    ? 'border-hairline bg-surface hover:border-field-700/50 dark:hover:border-field-400/50 cursor-pointer'
                    : 'border-hairline bg-surface cursor-default'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs text-ink-muted mb-2.5">
                <span className="font-semibold text-ink">{q.label}</span>
                <span className="font-mono tabular-nums">
                  {q.payoutPercent}% of pot
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 py-2.5 border-y border-hairline/80">
                <div>
                  <div className="text-xs text-ink-muted truncate">{config.teamAName}</div>
                  <div className="font-display text-3xl font-bold text-ink tabular-nums leading-tight">
                    {hasScore ? q.teamAScore : '—'}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-ink-muted truncate">{config.teamBName}</div>
                  <div className="font-display text-3xl font-bold text-ink tabular-nums leading-tight">
                    {hasScore ? q.teamBScore : '—'}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex items-end justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs text-ink-muted">
                    {hasScore && q.teamADigit !== null && q.teamBDigit !== null
                      ? `Digits ${q.teamADigit}–${q.teamBDigit}`
                      : 'Pending score'}
                  </div>
                  <div className="text-sm font-semibold text-ink truncate mt-0.5 flex items-center gap-1.5">
                    {hasWinner && q.winningSquare?.supporterName ? (
                      <>
                        <Trophy className="w-3.5 h-3.5 text-gold-600 dark:text-gold-400 shrink-0" aria-hidden="true" />
                        <span className="truncate">{q.winningSquare.supporterName}</span>
                      </>
                    ) : hasWinner ? (
                      <span className="text-ink-muted font-medium">Unsold square</span>
                    ) : (
                      <span className="text-ink-muted font-normal">TBD</span>
                    )}
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="text-[11px] text-ink-muted">Prize</div>
                  <div className="font-mono text-base font-bold text-field-800 dark:text-field-300 tabular-nums">
                    {formatDollars(q.prizeCents)}
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
