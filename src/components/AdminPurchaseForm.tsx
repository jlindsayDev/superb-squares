import { useEffect, useMemo, useState } from 'react';
import type { AdminOverviewResponse, PurchaseMode } from '../shared/types.ts';
import {
  evaluateAmericaModePair,
  normalizeAxisNumbers,
  type GridCellSnapshot,
} from '../shared/americaMode.ts';
import { apiUrl, getBoardHeaders } from '../lib/boardClient.ts';
import { formatDollars, formatSquareCoord } from '../lib/format.ts';
import { AlertCircle, ArrowRightLeft, CheckCircle2, Sparkles, Star } from 'lucide-react';

interface AdminPurchaseFormProps {
  overview: AdminOverviewResponse;
  boardSlug: string | null;
  onSuccess: (updated: AdminOverviewResponse, message: string) => void;
}

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export function AdminPurchaseForm({ overview, boardSlug, onSuccess }: AdminPurchaseFormProps) {
  const { config, stats, supporters, squares } = overview;

  const [supporterType, setSupporterType] = useState<'new' | 'returning'>('new');
  const [selectedSupporterId, setSelectedSupporterId] = useState<string>('');
  const [supporterName, setSupporterName] = useState('');
  const [supporterContact, setSupporterContact] = useState('');

  const [purchaseMode, setPurchaseMode] = useState<PurchaseMode>('standard');
  const [squareCount, setSquareCount] = useState<number>(1);
  const [amountDollars, setAmountDollars] = useState<string>(
    String(config.squarePriceCents / 100)
  );
  const [teamADigit, setTeamADigit] = useState<number | null>(null);
  const [teamBDigit, setTeamBDigit] = useState<number | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'Venmo' | 'Cash' | 'Other'>('Venmo');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Force standard mode whenever custom score-digit picks are disabled for this board
  useEffect(() => {
    if (!config.customPickEnabled && purchaseMode === 'america_mode') {
      setPurchaseMode('standard');
      setTeamADigit(null);
      setTeamBDigit(null);
    }
  }, [config.customPickEnabled, purchaseMode]);

  const effectiveMode: PurchaseMode = config.customPickEnabled ? purchaseMode : 'standard';

  // Keep default dollar amount synced when mode or configured prices change
  useEffect(() => {
    if (effectiveMode === 'america_mode') {
      setAmountDollars(String(config.americaModePriceCents / 100));
    } else {
      setAmountDollars(String((squareCount * config.squarePriceCents) / 100));
    }
  }, [effectiveMode, config.squarePriceCents, config.americaModePriceCents]);

  const squarePriceDollars = config.squarePriceCents / 100;

  function handleSquareCountChange(nextCount: number) {
    const clamped = Math.max(1, Math.min(Math.max(1, stats.squaresRemaining), nextCount));
    setSquareCount(clamped);
    setAmountDollars(String(clamped * squarePriceDollars));
  }

  function handleAmountChange(rawValue: string) {
    setAmountDollars(rawValue);
    if (effectiveMode === 'standard') {
      const parsed = Number(rawValue);
      if (Number.isFinite(parsed) && parsed >= squarePriceDollars) {
        const inferred = Math.min(
          Math.max(1, stats.squaresRemaining),
          Math.floor(parsed / squarePriceDollars)
        );
        if (inferred >= 1) setSquareCount(inferred);
      }
    }
  }

  const financialPreview = useMemo(() => {
    const paidCents = Math.max(0, Math.round((Number(amountDollars) || 0) * 100));
    if (effectiveMode === 'america_mode') {
      return {
        paidCents,
        potCents: 0,
        teamNetCents: paidCents,
      };
    }
    const baseCents = squareCount * config.squarePriceCents;
    const potCents = Math.min(paidCents, Math.round((baseCents * config.potSplitPercent) / 100));
    return {
      paidCents,
      potCents,
      teamNetCents: Math.max(0, paidCents - potCents),
    };
  }, [amountDollars, effectiveMode, squareCount, config.squarePriceCents, config.potSplitPercent]);

  const cellSnapshots: GridCellSnapshot[] = useMemo(
    () =>
      squares.map((sq) => ({
        id: sq.id,
        rowIndex: sq.rowIndex,
        colIndex: sq.colIndex,
        supporterId: sq.supporterId,
        supporterName: sq.supporterName,
        purchaseMode: sq.purchaseMode,
        assignedAt: sq.assignedAt,
      })),
    [squares]
  );

  const revealedColSet = useMemo(() => {
    const set = new Set<number>();
    for (const d of normalizeAxisNumbers(config.colNumbers)) {
      if (d !== null) set.add(d);
    }
    return set;
  }, [config.colNumbers]);

  const revealedRowSet = useMemo(() => {
    const set = new Set<number>();
    for (const d of normalizeAxisNumbers(config.rowNumbers)) {
      if (d !== null) set.add(d);
    }
    return set;
  }, [config.rowNumbers]);

  const selectedPairEvaluation = useMemo(() => {
    if (teamADigit === null || teamBDigit === null) return null;
    return evaluateAmericaModePair({
      teamADigit,
      teamBDigit,
      colNumbers: config.colNumbers,
      rowNumbers: config.rowNumbers,
      numbersLocked: config.numbersLocked,
      squares: cellSnapshots,
    });
  }, [
    teamADigit,
    teamBDigit,
    config.colNumbers,
    config.rowNumbers,
    config.numbersLocked,
    cellSnapshots,
  ]);

  const pairIsBookable =
    selectedPairEvaluation?.status === 'open' ||
    selectedPairEvaluation?.status === 'relocate_standard';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (supporterType === 'returning' && !selectedSupporterId) {
      setError('Select a returning supporter from the dropdown.');
      return;
    }
    if (supporterType === 'new' && !supporterName.trim()) {
      setError('Enter the supporter name.');
      return;
    }
    if (effectiveMode === 'america_mode') {
      if (teamADigit === null || teamBDigit === null) {
        setError(
          `Pick a last score digit (0–9) for both ${config.teamAName} and ${config.teamBName}.`
        );
        return;
      }
      if (!pairIsBookable) {
        setError('That score combination is unavailable. Choose another digit pair.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload = {
        supporterId: supporterType === 'returning' ? Number(selectedSupporterId) : undefined,
        supporterName: supporterType === 'new' ? supporterName.trim() : undefined,
        supporterContact: supporterType === 'new' ? supporterContact.trim() : undefined,
        purchaseMode: effectiveMode,
        squareCount: effectiveMode === 'america_mode' ? 1 : squareCount,
        amountPaidDollars: Number(amountDollars),
        teamADigit: effectiveMode === 'america_mode' ? teamADigit : undefined,
        teamBDigit: effectiveMode === 'america_mode' ? teamBDigit : undefined,
        paymentMethod,
        notes: notes.trim(),
      };

      const res = await fetch(apiUrl('/api/admin/purchases', boardSlug), {
        method: 'POST',
        credentials: 'include',
        headers: getBoardHeaders(boardSlug, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not record purchase.');
      }

      const updatedOverview = data.overview as AdminOverviewResponse;
      let toastMsg: string;

      if (effectiveMode === 'america_mode' && data.revealedDigits) {
        const rd = data.revealedDigits as {
          teamADigit: number;
          teamBDigit: number;
          newlyRevealedCol: boolean;
          newlyRevealedRow: boolean;
        };
        const revealNote =
          rd.newlyRevealedCol || rd.newlyRevealedRow
            ? ' and revealed the axis digit(s) on the live grid'
            : '';
        const relocNote = data.relocatedStandardSquare
          ? ` (${data.relocatedStandardSquare.supporterName || 'An existing standard square'} was moved to an open cell)`
          : '';
        toastMsg = `Assigned ${updatedOverview.config.customPickLabel} square ${updatedOverview.config.teamAName} _${rd.teamADigit} · ${updatedOverview.config.teamBName} _${rd.teamBDigit}${revealNote}${relocNote}.`;
      } else {
        const assignedList = (data.assignedSquares as Array<{ rowIndex: number; colIndex: number }>)
          .map((s) =>
            formatSquareCoord(
              s.rowIndex,
              s.colIndex,
              updatedOverview.config.rowNumbers,
              updatedOverview.config.colNumbers
            )
          )
          .join(', ');
        toastMsg = `Recorded purchase and assigned random square(s): ${assignedList}`;
      }

      // Reset form cleanly
      setSupporterName('');
      setSupporterContact('');
      setSelectedSupporterId('');
      setTeamADigit(null);
      setTeamBDigit(null);
      setSquareCount(1);
      setNotes('');
      setAmountDollars(
        String(
          (effectiveMode === 'america_mode'
            ? updatedOverview.config.americaModePriceCents
            : updatedOverview.config.squarePriceCents) / 100
        )
      );

      onSuccess(updatedOverview, toastMsg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save purchase.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl bg-surface border border-hairline p-5 sm:p-6 space-y-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-hairline">
        <div>
          <h2 className="font-display text-2xl font-bold text-ink">
            Record Supporter Purchase
          </h2>
          <p className="text-xs sm:text-sm text-ink-muted mt-0.5">
            Payments are collected via cash or Venmo. Submitting updates the live {config.orgName} grid immediately.
          </p>
        </div>
        <span className="font-mono text-xs text-field-800 dark:text-field-300 font-semibold tabular-nums">
          {stats.squaresRemaining} open squares left
        </span>
      </div>

      {/* Step 1: New vs Returning Supporter */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <label className="text-sm font-semibold text-ink">Supporter</label>
          <div className="inline-flex p-0.5 rounded-lg bg-chalk border border-hairline">
            <button
              type="button"
              onClick={() => setSupporterType('new')}
              className={`min-h-[34px] px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                supporterType === 'new'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              New Supporter
            </button>
            <button
              type="button"
              onClick={() => setSupporterType('returning')}
              disabled={supporters.length === 0}
              className={`min-h-[34px] px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                supporterType === 'returning'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Returning ({supporters.length})
            </button>
          </div>
        </div>

        {supporterType === 'returning' ? (
          <select
            value={selectedSupporterId}
            onChange={(e) => setSelectedSupporterId(e.target.value)}
            aria-label="Select returning supporter"
            className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
          >
            <option value="">Choose an existing supporter…</option>
            {supporters.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} {s.contact ? `(${s.contact})` : ''} — {s.totalSquares} sq
              </option>
            ))}
          </select>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="sup-name" className="block text-xs font-medium text-ink-muted mb-1">
                Full Name *
              </label>
              <input
                id="sup-name"
                type="text"
                value={supporterName}
                onChange={(e) => setSupporterName(e.target.value)}
                placeholder="e.g. Jordan Rivera"
                maxLength={80}
                className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface text-sm text-ink placeholder:text-ink-muted/65 focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="sup-contact" className="block text-xs font-medium text-ink-muted mb-1">
                Contact (Phone, Email, or Venmo)
              </label>
              <input
                id="sup-contact"
                type="text"
                value={supporterContact}
                onChange={(e) => setSupporterContact(e.target.value)}
                placeholder="e.g. 555-0123 or @jordanr"
                maxLength={120}
                className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface text-sm text-ink placeholder:text-ink-muted/65 focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
              />
            </div>
          </div>
        )}
      </div>

      {/* Step 2: Purchase Mode (Two-Card Selector when custom pick mode is enabled; concise bar otherwise) */}
      {config.customPickEnabled ? (
        <div className="space-y-3">
          <label className="block text-sm font-semibold text-ink">Assignment Mode</label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setPurchaseMode('standard')}
              className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                effectiveMode === 'standard'
                  ? 'border-field-800 dark:border-field-400 bg-field-50 dark:bg-field-900/40 ring-2 ring-field-800/15 dark:ring-field-400/20'
                  : 'border-hairline bg-surface hover:bg-chalk/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-ink">Standard Random Draw</span>
                <span className="font-mono text-sm font-bold text-field-800 dark:text-field-300 tabular-nums">
                  {formatDollars(config.squarePriceCents)}/sq
                </span>
              </div>
              <p className="text-xs text-ink-muted mt-1">
                Randomly assigns open squares · {config.potSplitPercent}/{100 - config.potSplitPercent} split (Pot / {config.orgName})
              </p>
            </button>

            <button
              type="button"
              onClick={() => setPurchaseMode('america_mode')}
              className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                effectiveMode === 'america_mode'
                  ? 'border-gold-600 dark:border-gold-400 bg-gold-50 dark:bg-[#2a2310] ring-2 ring-gold-500/25'
                  : 'border-hairline bg-surface hover:bg-chalk/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-ink inline-flex items-center gap-1.5">
                  <Star className="w-4 h-4 fill-gold-500 text-gold-600 dark:fill-gold-400 dark:text-gold-300" aria-hidden="true" />
                  <span>{config.customPickLabel}</span>
                </span>
                <span className="font-mono text-sm font-bold text-gold-600 dark:text-gold-400 tabular-nums">
                  {formatDollars(config.americaModePriceCents)}/sq
                </span>
              </div>
              <p className="text-xs text-ink-muted mt-1">
                Pick exact score endings (_0–_9) and reveal on grid · 100% to {config.orgName}
              </p>
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-xl bg-field-50 dark:bg-field-900/35 border border-field-800/15 dark:border-field-600/35 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-field-900 dark:text-field-300">
            <strong className="font-semibold">Standard Random Draw:</strong> {formatDollars(config.squarePriceCents)}/sq · {config.potSplitPercent}/{100 - config.potSplitPercent} split (Pot / {config.orgName})
          </span>
          <span className="text-ink-muted">
            Custom score-digit picks are off (toggle in Settings)
          </span>
        </div>
      )}

      {/* Step 3: Quantity / Donation OR Fast 0–9 Score-Digit Pickers */}
      {effectiveMode === 'standard' ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="square-qty" className="block text-xs font-medium text-ink-muted mb-1">
              Number of Squares
            </label>
            <input
              id="square-qty"
              type="number"
              min={1}
              max={Math.max(1, stats.squaresRemaining)}
              value={squareCount}
              onChange={(e) => handleSquareCountChange(Number(e.target.value))}
              className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface font-mono text-sm text-ink tabular-nums focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="donation-amt" className="block text-xs font-medium text-ink-muted mb-1">
              Amount Donated ($)
            </label>
            <input
              id="donation-amt"
              type="number"
              min={1}
              step="0.01"
              value={amountDollars}
              onChange={(e) => handleAmountChange(e.target.value)}
              className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface font-mono text-sm text-ink tabular-nums focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="payment-method" className="block text-xs font-medium text-ink-muted mb-1">
              Payment Method
            </label>
            <select
              id="payment-method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as 'Venmo' | 'Cash' | 'Other')}
              className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
            >
              <option value="Venmo">Venmo</option>
              <option value="Cash">Cash</option>
              <option value="Other">Other</option>
            </select>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="am-amount" className="block text-xs font-medium text-ink-muted mb-1">
                {config.customPickLabel} Price Paid ($)
              </label>
              <input
                id="am-amount"
                type="number"
                min={1}
                step="0.01"
                value={amountDollars}
                onChange={(e) => setAmountDollars(e.target.value)}
                className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface font-mono text-sm text-ink tabular-nums focus:border-gold-600 dark:focus:border-gold-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="am-method" className="block text-xs font-medium text-ink-muted mb-1">
                Payment Method
              </label>
              <select
                id="am-method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as 'Venmo' | 'Cash' | 'Other')}
                className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
              >
                <option value="Venmo">Venmo</option>
                <option value="Cash">Cash</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>

          {/* Score-Digit Selector Card */}
          <div className="rounded-xl border border-hairline bg-chalk p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-semibold text-ink">
                Choose Score Ending Digits
              </span>
              <span className="font-mono text-xs font-semibold text-gold-600 dark:text-gold-400 tabular-nums">
                {teamADigit !== null || teamBDigit !== null
                  ? `${config.teamAName} ${teamADigit !== null ? `_${teamADigit}` : '_?'} · ${config.teamBName} ${teamBDigit !== null ? `_${teamBDigit}` : '_?'}`
                  : 'Select one digit for each team'}
              </span>
            </div>

            {/* Team A 0-9 Picker */}
            <div>
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-semibold text-ink">
                  {config.teamAName} Last Digit <span className="text-ink-muted font-normal">(Columns)</span>
                </span>
                {teamADigit !== null && (
                  <span className="font-mono text-ink-muted">
                    {revealedColSet.has(teamADigit) ? 'Already on grid' : 'Will reveal on random column'}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
                {DIGITS.map((d) => {
                  const isSelected = teamADigit === d;
                  const isRevealed = revealedColSet.has(d);
                  const pairEval =
                    teamBDigit !== null
                      ? evaluateAmericaModePair({
                          teamADigit: d,
                          teamBDigit,
                          colNumbers: config.colNumbers,
                          rowNumbers: config.rowNumbers,
                          numbersLocked: config.numbersLocked,
                          squares: cellSnapshots,
                        })
                      : null;
                  const isUnavailable =
                    pairEval !== null &&
                    pairEval.status !== 'open' &&
                    pairEval.status !== 'relocate_standard';

                  return (
                    <button
                      key={`team-a-digit-${d}`}
                      type="button"
                      onClick={() => setTeamADigit(d)}
                      aria-pressed={isSelected}
                      title={
                        isUnavailable && pairEval?.ownerName
                          ? `${config.teamAName} _${d} / ${config.teamBName} _${teamBDigit} unavailable (${pairEval.ownerName})`
                          : isRevealed
                            ? `${config.teamAName} _${d} (already revealed on grid)`
                            : `${config.teamAName} _${d}`
                      }
                      className={`min-h-[44px] rounded-lg font-mono text-sm font-bold tabular-nums transition-all cursor-pointer flex flex-col items-center justify-center border ${
                        isSelected
                          ? 'bg-gold-500 text-field-950 border-gold-600 ring-2 ring-field-800/30 dark:ring-gold-400/50'
                          : isUnavailable
                            ? 'bg-surface/40 border-hairline text-ink-muted/45 line-through'
                            : isRevealed
                              ? 'bg-gold-50 dark:bg-[#2a2310] border-gold-500/60 text-ink hover:border-gold-500'
                              : 'bg-surface border-hairline text-ink hover:border-field-800 dark:hover:border-gold-400'
                      }`}
                    >
                      <span>_{d}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Team B 0-9 Picker */}
            <div>
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-semibold text-ink">
                  {config.teamBName} Last Digit <span className="text-ink-muted font-normal">(Rows)</span>
                </span>
                {teamBDigit !== null && (
                  <span className="font-mono text-ink-muted">
                    {revealedRowSet.has(teamBDigit) ? 'Already on grid' : 'Will reveal on random row'}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
                {DIGITS.map((d) => {
                  const isSelected = teamBDigit === d;
                  const isRevealed = revealedRowSet.has(d);
                  const pairEval =
                    teamADigit !== null
                      ? evaluateAmericaModePair({
                          teamADigit,
                          teamBDigit: d,
                          colNumbers: config.colNumbers,
                          rowNumbers: config.rowNumbers,
                          numbersLocked: config.numbersLocked,
                          squares: cellSnapshots,
                        })
                      : null;
                  const isUnavailable =
                    pairEval !== null &&
                    pairEval.status !== 'open' &&
                    pairEval.status !== 'relocate_standard';

                  return (
                    <button
                      key={`team-b-digit-${d}`}
                      type="button"
                      onClick={() => setTeamBDigit(d)}
                      aria-pressed={isSelected}
                      title={
                        isUnavailable && pairEval?.ownerName
                          ? `${config.teamAName} _${teamADigit} / ${config.teamBName} _${d} unavailable (${pairEval.ownerName})`
                          : isRevealed
                            ? `${config.teamBName} _${d} (already revealed on grid)`
                            : `${config.teamBName} _${d}`
                      }
                      className={`min-h-[44px] rounded-lg font-mono text-sm font-bold tabular-nums transition-all cursor-pointer flex flex-col items-center justify-center border ${
                        isSelected
                          ? 'bg-gold-500 text-field-950 border-gold-600 ring-2 ring-field-800/30 dark:ring-gold-400/50'
                          : isUnavailable
                            ? 'bg-surface/40 border-hairline text-ink-muted/45 line-through'
                            : isRevealed
                              ? 'bg-gold-50 dark:bg-[#2a2310] border-gold-500/60 text-ink hover:border-gold-500'
                              : 'bg-surface border-hairline text-ink hover:border-field-800 dark:hover:border-gold-400'
                      }`}
                    >
                      <span>_{d}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Availability Status Preview */}
            {selectedPairEvaluation && (
              <div
                className={`rounded-lg p-3 text-xs leading-relaxed flex items-start gap-2.5 border ${
                  selectedPairEvaluation.status === 'open'
                    ? 'bg-field-50 dark:bg-field-900/40 border-field-800/20 dark:border-field-600/40 text-field-900 dark:text-field-300'
                    : selectedPairEvaluation.status === 'relocate_standard'
                      ? 'bg-gold-50 dark:bg-[#2a2310] border-gold-500/50 text-ink'
                      : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800/60 text-red-900 dark:text-red-200'
                }`}
              >
                {selectedPairEvaluation.status === 'open' ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-field-800 dark:text-field-300" aria-hidden="true" />
                    <div>
                      <strong>
                        {config.teamAName} _{teamADigit} · {config.teamBName} _{teamBDigit} is available.
                      </strong>{' '}
                      {selectedPairEvaluation.existingColIndex === null ||
                      selectedPairEvaluation.existingRowIndex === null
                        ? 'Unrevealed digit(s) will be randomly assigned to an open column/row and immediately revealed on the public grid.'
                        : 'Both digits are already on the board and their intersection is open.'}
                    </div>
                  </>
                ) : selectedPairEvaluation.status === 'relocate_standard' ? (
                  <>
                    <ArrowRightLeft className="w-4 h-4 shrink-0 mt-0.5 text-gold-600 dark:text-gold-400" aria-hidden="true" />
                    <div>
                      <strong>Pre-lock automatic relocation:</strong> That intersection currently holds a random standard square
                      {selectedPairEvaluation.ownerName ? ` (${selectedPairEvaluation.ownerName})` : ''}. Submitting will move that standard square to another open cell and lock{' '}
                      <span className="font-mono font-semibold">
                        _{teamADigit} / _{teamBDigit}
                      </span>{' '}
                      for this {config.customPickLabel} buyer.
                    </div>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700 dark:text-red-300" aria-hidden="true" />
                    <div>
                      {selectedPairEvaluation.status === 'taken_america_mode'
                        ? `Already claimed via ${config.customPickLabel}${selectedPairEvaluation.ownerName ? ` by ${selectedPairEvaluation.ownerName}` : ''}. Pick another score combination.`
                        : selectedPairEvaluation.status === 'taken_locked'
                          ? `Already claimed${selectedPairEvaluation.ownerName ? ` by ${selectedPairEvaluation.ownerName}` : ''} and axis numbers are locked.`
                          : 'No open squares remain on the board to complete this assignment.'}
                    </div>
                  </>
                )}
              </div>
            )}

            {!selectedPairEvaluation && (
              <p className="text-xs text-ink-muted flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-gold-600 dark:text-gold-400 shrink-0" aria-hidden="true" />
                <span>
                  Gold-outlined digits are already revealed on the board. Unrevealed digits are placed randomly on open rows/columns.
                </span>
              </p>
            )}
          </div>
        </div>
      )}

      {/* Optional Note */}
      <div>
        <label htmlFor="tx-notes" className="block text-xs font-medium text-ink-muted mb-1">
          Notes (Optional)
        </label>
        <input
          id="tx-notes"
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. Paid cash at Thursday practice"
          maxLength={240}
          className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface text-sm text-ink placeholder:text-ink-muted/65 focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
        />
      </div>

      {/* Live Split Summary + Submit */}
      <div className="pt-4 border-t border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="text-xs sm:text-sm text-ink-muted space-y-0.5">
          <div>
            Total:{' '}
            <strong className="font-mono text-ink tabular-nums">
              {formatDollars(financialPreview.paidCents)}
            </strong>
            {' · '}
            Prize Pot:{' '}
            <strong className="font-mono text-field-800 dark:text-field-300 tabular-nums">
              {formatDollars(financialPreview.potCents)}
            </strong>
            {' · '}
            {config.orgName} Net:{' '}
            <strong className="font-mono text-gold-600 dark:text-gold-400 tabular-nums">
              {formatDollars(financialPreview.teamNetCents)}
            </strong>
          </div>
          {effectiveMode === 'standard' &&
            financialPreview.paidCents > squareCount * config.squarePriceCents && (
              <div className="text-xs text-field-800 dark:text-field-300">
                Extra {formatDollars(financialPreview.paidCents - squareCount * config.squarePriceCents)} above square price goes 100% to {config.orgName}.
              </div>
            )}
        </div>

        <button
          type="submit"
          disabled={
            submitting ||
            stats.squaresRemaining === 0 ||
            (effectiveMode === 'america_mode' &&
              (teamADigit === null || teamBDigit === null || !pairIsBookable))
          }
          className="min-h-[46px] px-6 py-2.5 rounded-lg bg-field-800 dark:bg-field-700 text-white text-sm font-semibold hover:bg-field-700 dark:hover:bg-field-600 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {submitting
            ? 'Assigning Squares…'
            : effectiveMode === 'america_mode'
              ? teamADigit !== null && teamBDigit !== null
                ? `Lock ${config.customPickLabel} (_${teamADigit} / _${teamBDigit})`
                : `Assign ${config.customPickLabel} Square`
              : `Assign ${squareCount} Random Square${squareCount === 1 ? '' : 's'}`}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/60 px-4 py-3 text-xs sm:text-sm text-red-900 dark:text-red-200"
        >
          {error}
        </div>
      )}
    </form>
  );
}
