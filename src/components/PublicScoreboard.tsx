import type { BoardConfig, QuarterResult } from '../shared/types.ts';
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
                  ? 'border-field-800 bg-field-50 ring-2 ring-field-800/20'
                  : hasWinner
                    ? 'border-hairline bg-white hover:border-field-700/50 cursor-pointer'
                    : 'border-hairline bg-white cursor-default'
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
                        <Trophy className="w-3.5 h-3.5 text-gold-600 shrink-0" aria-hidden="true" />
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
                  <div className="font-mono text-base font-bold text-field-800 tabular-nums">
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
