import { useEffect, useMemo, useState } from 'react';
import type { AdminOverviewResponse, PurchaseMode } from '../shared/types.ts';
import {
  evaluateAmericaModePair,
  normalizeAxisNumbers,
  type GridCellSnapshot,
} from '../shared/americaMode.ts';
import { apiUrl, getBoardHeaders } from '../lib/boardClient.ts';
import { formatDollars, formatSquareCoord } from '../lib/format.ts';
import { AlertCircle, ArrowRightLeft, CheckCircle2, Star } from 'lucide-react';

interface AdminPurchaseFormProps {
  overview: AdminOverviewResponse;
  boardSlug: string | null;
  onSuccess: (updated: AdminOverviewResponse, message: string) => void;
}

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
const MAX_SQUARES_PER_PURCHASE = 5;
type PaymentMethod = 'Free Entry' | 'Venmo' | 'Cash' | 'Check' | 'Other';

function sanitizeDecimalInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const dotIdx = cleaned.indexOf('.');
  if (dotIdx === -1) return cleaned;
  return `${cleaned.slice(0, dotIdx + 1)}${cleaned.slice(dotIdx + 1).replace(/\./g, '').slice(0, 2)}`;
}

export function AdminPurchaseForm({ overview, boardSlug, onSuccess }: AdminPurchaseFormProps) {
  const { config, stats, supporters, squares } = overview;

  const [supporterType, setSupporterType] = useState<'new' | 'returning'>('new');
  const [selectedSupporterId, setSelectedSupporterId] = useState<string>('');
  const [supporterName, setSupporterName] = useState('');
  const [supporterContact, setSupporterContact] = useState('');

  const [purchaseMode, setPurchaseMode] = useState<PurchaseMode>('standard');
  const [entryType, setEntryType] = useState<'donation' | 'free'>('donation');
  const [squareCount, setSquareCount] = useState<number>(1);
  const [amountDollars, setAmountDollars] = useState<string>(
    String(config.squarePriceCents / 100)
  );
  const [teamADigit, setTeamADigit] = useState<number | null>(null);
  const [teamBDigit, setTeamBDigit] = useState<number | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Venmo');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const maxSelectableSquares = Math.min(
    MAX_SQUARES_PER_PURCHASE,
    Math.max(1, stats.squaresRemaining)
  );

  // Keep selected count valid if remaining squares drops below current selection
  useEffect(() => {
    if (squareCount > maxSelectableSquares) {
      setSquareCount(maxSelectableSquares);
    }
  }, [squareCount, maxSelectableSquares]);

  // Force standard mode whenever custom score-digit picks are disabled for this board
  useEffect(() => {
    if (!config.customPickEnabled && purchaseMode === 'america_mode') {
      setPurchaseMode('standard');
      setTeamADigit(null);
      setTeamBDigit(null);
    }
  }, [config.customPickEnabled, purchaseMode]);

  const effectiveMode: PurchaseMode = config.customPickEnabled ? purchaseMode : 'standard';

  // Keep default dollar amount synced when mode, entry type, quantity, or configured amounts change
  useEffect(() => {
    if (effectiveMode === 'america_mode') {
      setEntryType('donation');
      setAmountDollars(String(config.americaModePriceCents / 100));
      setPaymentMethod((prev) => (prev === 'Free Entry' ? 'Venmo' : prev));
    } else if (entryType === 'free') {
      setAmountDollars('0');
      setPaymentMethod('Free Entry');
    } else {
      setAmountDollars(String((squareCount * config.squarePriceCents) / 100));
    }
  }, [effectiveMode, entryType, squareCount, config.squarePriceCents, config.americaModePriceCents]);

  function handleEntryTypeChange(nextType: 'donation' | 'free') {
    setEntryType(nextType);
    if (nextType === 'free') {
      setAmountDollars('0');
      setPaymentMethod('Free Entry');
    } else {
      setAmountDollars(String((squareCount * config.squarePriceCents) / 100));
      setPaymentMethod((prev) => (prev === 'Free Entry' ? 'Venmo' : prev));
    }
  }

  function handleSquareCountSelect(nextCount: number) {
    const clamped = Math.max(1, Math.min(maxSelectableSquares, nextCount));
    setSquareCount(clamped);
    if (entryType === 'free') {
      setAmountDollars('0');
    } else {
      setAmountDollars(String((clamped * config.squarePriceCents) / 100));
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

    const numericAmount = entryType === 'free' && effectiveMode === 'standard' ? 0 : Number(amountDollars);
    if (!Number.isFinite(numericAmount) || numericAmount < 0) {
      setError('Enter a valid amount ($0 for a free entry).');
      return;
    }

    if (supporterType === 'returning' && !selectedSupporterId) {
      setError('Select a returning entrant.');
      return;
    }
    if (supporterType === 'new' && !supporterName.trim()) {
      setError('Enter the entrant name.');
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
        setError('That score combination is unavailable. Choose another pair.');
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
        amountPaidDollars: numericAmount,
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
        throw new Error(data.error || 'Could not record entry.');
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
        const relocNote = data.relocatedStandardSquare
          ? ` (${data.relocatedStandardSquare.supporterName || 'standard square'} moved to open cell)`
          : '';
        toastMsg = `Locked ${updatedOverview.config.customPickLabel} ${updatedOverview.config.teamAName} _${rd.teamADigit} · ${updatedOverview.config.teamBName} _${rd.teamBDigit}${relocNote}.`;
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
        toastMsg = `Assigned square(s): ${assignedList}`;
      }

      setSupporterName('');
      setSupporterContact('');
      setSelectedSupporterId('');
      setTeamADigit(null);
      setTeamBDigit(null);
      setSquareCount(1);
      setNotes('');
      setAmountDollars(
        entryType === 'free' && effectiveMode === 'standard'
          ? '0'
          : String(
              (effectiveMode === 'america_mode'
                ? updatedOverview.config.americaModePriceCents
                : updatedOverview.config.squarePriceCents) / 100
            )
      );

      onSuccess(updatedOverview, toastMsg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save entry.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl bg-surface border border-hairline p-4 sm:p-5 space-y-4"
    >
      <div className="flex items-baseline justify-between gap-2 pb-3 border-b border-hairline">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-ink">
          Record Entry / Donation
        </h2>
        <span className="font-mono text-xs text-field-800 dark:text-field-300 font-semibold tabular-nums">
          {stats.squaresRemaining} open
        </span>
      </div>

      {/* Supporter */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <label className="text-xs font-semibold text-ink">Entrant / Supporter</label>
          {supporters.length > 0 && (
            <div className="inline-flex p-0.5 rounded-lg bg-chalk border border-hairline">
              <button
                type="button"
                onClick={() => setSupporterType('new')}
                className={`min-h-[32px] px-2.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  supporterType === 'new'
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                New
              </button>
              <button
                type="button"
                onClick={() => setSupporterType('returning')}
                className={`min-h-[32px] px-2.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  supporterType === 'returning'
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Returning ({supporters.length})
              </button>
            </div>
          )}
        </div>

        {supporterType === 'returning' ? (
          <select
            value={selectedSupporterId}
            onChange={(e) => setSelectedSupporterId(e.target.value)}
            aria-label="Select returning supporter"
            className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface text-base sm:text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
          >
            <option value="">Choose supporter…</option>
            {supporters.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.totalSquares} sq)
              </option>
            ))}
          </select>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="sup-name" className="block text-xs font-medium text-ink-muted mb-1">
                Name *
              </label>
              <input
                id="sup-name"
                type="text"
                value={supporterName}
                onChange={(e) => setSupporterName(e.target.value)}
                placeholder="e.g. Jordan Rivera"
                maxLength={80}
                className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface text-base sm:text-sm text-ink placeholder:text-ink-muted/65 focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="sup-contact" className="block text-xs font-medium text-ink-muted mb-1">
                Phone or Venmo (Optional)
              </label>
              <input
                id="sup-contact"
                type="text"
                value={supporterContact}
                onChange={(e) => setSupporterContact(e.target.value)}
                placeholder="e.g. 555-0123 or @jordanr"
                maxLength={120}
                className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface text-base sm:text-sm text-ink placeholder:text-ink-muted/65 focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
              />
            </div>
          </div>
        )}
      </div>

      {/* Mode Switch (Only shown when Custom Pick Mode is enabled for this team) */}
      {config.customPickEnabled && (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setPurchaseMode('standard')}
            className={`min-h-[44px] px-3 py-2 rounded-lg border text-left transition-all cursor-pointer ${
              effectiveMode === 'standard'
                ? 'border-field-800 dark:border-field-400 bg-field-50 dark:bg-field-900/40 ring-1 ring-field-800/20'
                : 'border-hairline bg-surface hover:bg-chalk/60'
            }`}
          >
            <div className="flex items-center justify-between gap-1 text-xs sm:text-sm font-semibold text-ink">
              <span>Random</span>
              <span className="font-mono text-field-800 dark:text-field-300 tabular-nums">
                {formatDollars(config.squarePriceCents)}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setPurchaseMode('america_mode')}
            className={`min-h-[44px] px-3 py-2 rounded-lg border text-left transition-all cursor-pointer ${
              effectiveMode === 'america_mode'
                ? 'border-gold-600 dark:border-gold-400 bg-gold-50 dark:bg-pick-surface ring-1 ring-gold-500/30'
                : 'border-hairline bg-surface hover:bg-chalk/60'
            }`}
          >
            <div className="flex items-center justify-between gap-1 text-xs sm:text-sm font-semibold text-ink">
              <span className="inline-flex items-center gap-1 truncate">
                <Star className="w-3.5 h-3.5 fill-gold-500 text-gold-600 dark:fill-gold-400 dark:text-gold-300 shrink-0" aria-hidden="true" />
                <span className="truncate">{config.customPickLabel}</span>
              </span>
              <span className="font-mono text-gold-600 dark:text-gold-400 tabular-nums shrink-0">
                {formatDollars(config.americaModePriceCents)}
              </span>
            </div>
          </button>
        </div>
      )}

      {/* Quantity Select + Optional Donation / Free Entry Details (or Score-Digit Pickers) */}
      {effectiveMode === 'standard' ? (
        <div className="space-y-3">
          {/* Free Entry ($0) vs Optional Donation quick switch */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleEntryTypeChange('donation')}
              aria-pressed={entryType === 'donation'}
              className={`min-h-[42px] px-3 py-1.5 rounded-lg border text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                entryType === 'donation'
                  ? 'border-field-800 dark:border-field-400 bg-field-50 dark:bg-field-900/40 text-field-900 dark:text-field-200'
                  : 'border-hairline bg-surface text-ink-muted hover:text-ink'
              }`}
            >
              Optional Donation
            </button>
            <button
              type="button"
              onClick={() => handleEntryTypeChange('free')}
              aria-pressed={entryType === 'free'}
              className={`min-h-[42px] px-3 py-1.5 rounded-lg border text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                entryType === 'free'
                  ? 'border-field-800 dark:border-field-400 bg-field-50 dark:bg-field-900/40 text-field-900 dark:text-field-200'
                  : 'border-hairline bg-surface text-ink-muted hover:text-ink'
              }`}
            >
              Free Entry ($0)
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label htmlFor="square-qty" className="block text-xs font-medium text-ink-muted mb-1">
                Squares
              </label>
              <select
                id="square-qty"
                value={squareCount}
                onChange={(e) => handleSquareCountSelect(Number(e.target.value))}
                className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface text-base sm:text-sm font-medium text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
              >
                {Array.from({ length: maxSelectableSquares }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? 'square' : 'squares'}
                    {entryType === 'free'
                      ? ' (Free)'
                      : config.squarePriceCents > 0
                        ? ` (${formatDollars(n * config.squarePriceCents)} suggested)`
                        : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 sm:col-span-2 gap-2.5">
              <div>
                <label htmlFor="donation-amt" className="block text-xs font-medium text-ink-muted mb-1">
                  Donation ($)
                </label>
                <input
                  id="donation-amt"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  disabled={entryType === 'free'}
                  value={entryType === 'free' ? '0' : amountDollars}
                  onChange={(e) => setAmountDollars(sanitizeDecimalInput(e.target.value))}
                  className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface disabled:bg-chalk disabled:text-ink-muted font-mono text-base sm:text-sm text-ink tabular-nums focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="payment-method" className="block text-xs font-medium text-ink-muted mb-1">
                  Method
                </label>
                <select
                  id="payment-method"
                  value={paymentMethod}
                  onChange={(e) => {
                    const next = e.target.value as PaymentMethod;
                    setPaymentMethod(next);
                    if (next === 'Free Entry') {
                      setEntryType('free');
                      setAmountDollars('0');
                    } else if (entryType === 'free') {
                      setEntryType('donation');
                      setAmountDollars(String((squareCount * config.squarePriceCents) / 100));
                    }
                  }}
                  className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface text-base sm:text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                >
                  <option value="Free Entry">Free Entry</option>
                  <option value="Venmo">Venmo</option>
                  <option value="Cash">Cash</option>
                  <option value="Check">Check</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3.5">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="am-amount" className="block text-xs font-medium text-ink-muted mb-1">
                Donation ($)
              </label>
              <input
                id="am-amount"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={amountDollars}
                onChange={(e) => setAmountDollars(sanitizeDecimalInput(e.target.value))}
                className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface font-mono text-base sm:text-sm text-ink tabular-nums focus:border-gold-600 dark:focus:border-gold-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="am-method" className="block text-xs font-medium text-ink-muted mb-1">
                Method
              </label>
              <select
                id="am-method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface text-base sm:text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
              >
                <option value="Venmo">Venmo</option>
                <option value="Cash">Cash</option>
                <option value="Check">Check</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>

          {/* Score-Digit Selector Card */}
          <div className="rounded-xl border border-hairline bg-chalk p-3 sm:p-4 space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-ink">Score Ending Digits</span>
              <span className="font-mono text-xs font-semibold text-gold-600 dark:text-gold-400 tabular-nums">
                {teamADigit !== null || teamBDigit !== null
                  ? `${config.teamAName} ${teamADigit !== null ? `_${teamADigit}` : '_?'} · ${config.teamBName} ${teamBDigit !== null ? `_${teamBDigit}` : '_?'}`
                  : 'Pick 1 per team'}
              </span>
            </div>

            {/* Team A 0-9 Picker */}
            <div>
              <div className="text-[11px] font-semibold text-ink-muted mb-1.5">
                {config.teamAName} (Columns)
              </div>
              <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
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
                      className={`min-h-[44px] rounded-lg font-mono text-sm font-bold tabular-nums transition-all cursor-pointer flex items-center justify-center border ${
                        isSelected
                          ? 'bg-gold-500 text-field-950 border-gold-600 ring-2 ring-field-800/30 dark:ring-gold-400/50'
                          : isUnavailable
                            ? 'bg-surface/40 border-hairline text-ink-muted/45 line-through'
                            : isRevealed
                              ? 'bg-gold-50 dark:bg-pick-surface border-gold-500/60 text-ink'
                              : 'bg-surface border-hairline text-ink hover:border-field-800 dark:hover:border-gold-400'
                      }`}
                    >
                      _{d}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Team B 0-9 Picker */}
            <div>
              <div className="text-[11px] font-semibold text-ink-muted mb-1.5">
                {config.teamBName} (Rows)
              </div>
              <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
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
                      className={`min-h-[44px] rounded-lg font-mono text-sm font-bold tabular-nums transition-all cursor-pointer flex items-center justify-center border ${
                        isSelected
                          ? 'bg-gold-500 text-field-950 border-gold-600 ring-2 ring-field-800/30 dark:ring-gold-400/50'
                          : isUnavailable
                            ? 'bg-surface/40 border-hairline text-ink-muted/45 line-through'
                            : isRevealed
                              ? 'bg-gold-50 dark:bg-pick-surface border-gold-500/60 text-ink'
                              : 'bg-surface border-hairline text-ink hover:border-field-800 dark:hover:border-gold-400'
                      }`}
                    >
                      _{d}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Availability Status Preview */}
            {selectedPairEvaluation && (
              <div
                className={`rounded-lg p-2.5 text-xs leading-relaxed flex items-start gap-2 border ${
                  selectedPairEvaluation.status === 'open'
                    ? 'bg-field-50 dark:bg-field-900/40 border-field-800/20 dark:border-field-600/40 text-field-900 dark:text-field-300'
                    : selectedPairEvaluation.status === 'relocate_standard'
                      ? 'bg-gold-50 dark:bg-pick-surface border-gold-500/50 text-ink'
                      : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800/60 text-red-900 dark:text-red-200'
                }`}
              >
                {selectedPairEvaluation.status === 'open' ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-field-800 dark:text-field-300" aria-hidden="true" />
                    <span>
                      <strong>
                        _{teamADigit} / _{teamBDigit} available.
                      </strong>{' '}
                      Unrevealed digits reveal immediately on the grid.
                    </span>
                  </>
                ) : selectedPairEvaluation.status === 'relocate_standard' ? (
                  <>
                    <ArrowRightLeft className="w-4 h-4 shrink-0 mt-0.5 text-gold-600 dark:text-gold-400" aria-hidden="true" />
                    <span>
                      Will move {selectedPairEvaluation.ownerName || 'a random square'} to an open cell and lock _{teamADigit} / _{teamBDigit}.
                    </span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700 dark:text-red-300" aria-hidden="true" />
                    <span>
                      {selectedPairEvaluation.status === 'taken_america_mode'
                        ? `Already claimed${selectedPairEvaluation.ownerName ? ` by ${selectedPairEvaluation.ownerName}` : ''}.`
                        : selectedPairEvaluation.status === 'taken_locked'
                          ? `Already claimed${selectedPairEvaluation.ownerName ? ` by ${selectedPairEvaluation.ownerName}` : ''} (board locked).`
                          : 'No open squares left.'}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Optional Note */}
      <div>
        <label htmlFor="tx-notes" className="block text-xs font-medium text-ink-muted mb-1">
          Note (Optional)
        </label>
        <input
          id="tx-notes"
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. Free entry request or cash at practice"
          maxLength={240}
          className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface text-base sm:text-sm text-ink placeholder:text-ink-muted/65 focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
        />
      </div>

      {/* Live Split Summary + Submit */}
      <div className="pt-3 border-t border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs text-ink-muted">
          {financialPreview.paidCents === 0 ? (
            <span>
              <strong className="font-mono text-field-800 dark:text-field-300">Free entry ($0)</strong>
              {' · '}Equal odds
            </span>
          ) : config.potSplitPercent === 0 ? (
            <span>
              100% supports {config.orgName}{' '}
              <strong className="font-mono text-gold-600 dark:text-gold-400 tabular-nums">
                {formatDollars(financialPreview.teamNetCents)}
              </strong>
            </span>
          ) : (
            <>
              Pot{' '}
              <strong className="font-mono text-field-800 dark:text-field-300 tabular-nums">
                {formatDollars(financialPreview.potCents)}
              </strong>
              {' · '}
              {config.orgName}{' '}
              <strong className="font-mono text-gold-600 dark:text-gold-400 tabular-nums">
                {formatDollars(financialPreview.teamNetCents)}
              </strong>
            </>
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
          className="w-full sm:w-auto min-h-[48px] px-5 py-2.5 rounded-lg bg-field-800 dark:bg-field-700 text-white text-sm font-semibold hover:bg-field-700 dark:hover:bg-field-600 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {submitting
            ? 'Assigning…'
            : effectiveMode === 'america_mode'
              ? teamADigit !== null && teamBDigit !== null
                ? `Lock ${config.customPickLabel} (_${teamADigit} / _${teamBDigit})`
                : `Assign ${config.customPickLabel}`
              : `Assign ${squareCount} Square${squareCount === 1 ? '' : 's'}`}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/60 px-3.5 py-2.5 text-xs sm:text-sm text-red-900 dark:text-red-200"
        >
          {error}
        </div>
      )}
    </form>
  );
}
