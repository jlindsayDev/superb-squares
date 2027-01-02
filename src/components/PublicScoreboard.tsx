import type { BoardConfig, QuarterResult } from '../shared/types.ts';
import { countRevealedAxisNumbers } from '../shared/americaMode.ts';
import { formatDollars, getShortName } from '../lib/format.ts';
import { Trophy } from 'lucide-react';

interface PublicScoreboardProps {
  config: BoardConfig;
  quarters: QuarterResult[];
  activeQuarter: string | null;
  onSelectQuarter: (q: QuarterResult) => void;
}

const SHORT_QUARTER_LABELS: Record<string, string> = {
  Q1: 'Q1',
  Q2: 'Half',
  Q3: 'Q3',
  Q4: 'Final',
};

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
    <section id="scoreboard" aria-label="Quarterly Scoreboard" className="scroll-mt-16">
      <div className="flex items-center justify-between gap-2 mb-1.5 px-0.5">
        <span className="text-xs font-semibold text-ink">Payouts &amp; Scores</span>
        <span className="text-[11px] text-ink-muted truncate">
          {config.numbersLocked
            ? 'Numbers locked · Tap winner'
            : hasPartialReveal
              ? `${config.customPickLabel} digits live`
              : 'Numbers lock before kickoff'}
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-hairline rounded-xl overflow-hidden border border-hairline">
        {quarters.map((q) => {
          const hasScore = q.teamAScore !== null && q.teamBScore !== null;
          const isSelected = activeQuarter === q.quarter;
          const hasWinner = q.winningSquare !== null;
          const payoutDisplay =
            config.payoutMode === 'percentage' && q.prizeCents === 0
              ? `${q.payoutPercent}%`
              : formatDollars(q.prizeCents);

          return (
            <button
              key={q.quarter}
              type="button"
              onClick={() => onSelectQuarter(q)}
              disabled={!hasWinner}
              className={`text-left px-3 py-2 min-h-[54px] transition-colors flex flex-col justify-between gap-1 ${
                isSelected
                  ? 'bg-field-50 dark:bg-field-900/55 ring-2 ring-inset ring-field-800 dark:ring-gold-400'
                  : hasWinner
                    ? 'bg-surface hover:bg-field-50/70 dark:hover:bg-field-900/35 cursor-pointer'
                    : 'bg-surface cursor-default'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-ink-muted">
                  {SHORT_QUARTER_LABELS[q.quarter] ?? q.label}
                </span>
                <span className="font-mono text-xs font-bold text-field-800 dark:text-field-300 tabular-nums">
                  {payoutDisplay}
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-2 min-w-0">
                <span className="font-mono text-sm font-bold text-ink tabular-nums shrink-0">
                  {hasScore ? `${q.teamAScore}–${q.teamBScore}` : '—'}
                </span>

                <span className="text-xs font-medium text-ink truncate inline-flex items-center gap-1 min-w-0">
                  {hasWinner && q.winningSquare?.supporterName ? (
                    <>
                      <Trophy
                        className="w-3 h-3 text-gold-600 dark:text-gold-400 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="truncate">{getShortName(q.winningSquare.supporterName)}</span>
                    </>
                  ) : hasWinner ? (
                    <span className="text-ink-muted">Unsold</span>
                  ) : (
                    <span className="text-ink-muted/75">TBD</span>
                  )}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
