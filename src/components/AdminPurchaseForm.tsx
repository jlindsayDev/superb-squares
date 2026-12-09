import { useEffect, useMemo, useState } from 'react';
import type { AdminOverviewResponse, PurchaseMode } from '../shared/types.ts';
import { formatDollars, formatSquareCoord, getInitials } from '../lib/format.ts';
import { Check, Star } from 'lucide-react';

interface AdminPurchaseFormProps {
  overview: AdminOverviewResponse;
  onSuccess: (updated: AdminOverviewResponse, message: string) => void;
}

export function AdminPurchaseForm({ overview, onSuccess }: AdminPurchaseFormProps) {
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
  const [selectedCell, setSelectedCell] = useState<{ rowIndex: number; colIndex: number } | null>(
    null
  );
  const [paymentMethod, setPaymentMethod] = useState<'Venmo' | 'Cash' | 'Other'>('Venmo');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Keep default dollar amount synced when mode or configured prices change
  useEffect(() => {
    if (purchaseMode === 'america_mode') {
      setAmountDollars(String(config.americaModePriceCents / 100));
    } else {
      setAmountDollars(String((squareCount * config.squarePriceCents) / 100));
    }
  }, [purchaseMode, config.squarePriceCents, config.americaModePriceCents]);

  const squarePriceDollars = config.squarePriceCents / 100;

  function handleSquareCountChange(nextCount: number) {
    const clamped = Math.max(1, Math.min(Math.max(1, stats.squaresRemaining), nextCount));
    setSquareCount(clamped);
    setAmountDollars(String(clamped * squarePriceDollars));
  }

  function handleAmountChange(rawValue: string) {
    setAmountDollars(rawValue);
    if (purchaseMode === 'standard') {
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
    if (purchaseMode === 'america_mode') {
      return {
        paidCents,
        potCents: 0,
        bobcatsCents: paidCents,
      };
    }
    const baseCents = squareCount * config.squarePriceCents;
    const potCents = Math.min(paidCents, Math.round((baseCents * config.potSplitPercent) / 100));
    return {
      paidCents,
      potCents,
      bobcatsCents: Math.max(0, paidCents - potCents),
    };
  }, [amountDollars, purchaseMode, squareCount, config.squarePriceCents, config.potSplitPercent]);

  const gridRows = useMemo(() => {
    const rows = Array.from({ length: 10 }, () => [] as typeof squares);
    for (const sq of squares) {
      rows[sq.rowIndex][sq.colIndex] = sq;
    }
    return rows;
  }, [squares]);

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
    if (purchaseMode === 'america_mode' && !selectedCell) {
      setError('Click an open square on the mini-grid below to lock in America Mode.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        supporterId: supporterType === 'returning' ? Number(selectedSupporterId) : undefined,
        supporterName: supporterType === 'new' ? supporterName.trim() : undefined,
        supporterContact: supporterType === 'new' ? supporterContact.trim() : undefined,
        purchaseMode,
        squareCount: purchaseMode === 'america_mode' ? 1 : squareCount,
        amountPaidDollars: Number(amountDollars),
        rowIndex: purchaseMode === 'america_mode' ? selectedCell?.rowIndex : undefined,
        colIndex: purchaseMode === 'america_mode' ? selectedCell?.colIndex : undefined,
        paymentMethod,
        notes: notes.trim(),
      };

      const res = await fetch('/api/admin/purchases', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'BobcatsAdmin',
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not record purchase.');
      }

      const assignedList = (data.assignedSquares as Array<{ rowIndex: number; colIndex: number }>)
        .map((s) =>
          formatSquareCoord(
            s.rowIndex,
            s.colIndex,
            data.overview.config.rowNumbers,
            data.overview.config.colNumbers
          )
        )
        .join(', ');

      // Reset form cleanly
      setSupporterName('');
      setSupporterContact('');
      setSelectedSupporterId('');
      setSelectedCell(null);
      setSquareCount(1);
      setNotes('');
      setAmountDollars(
        String(
          (purchaseMode === 'america_mode'
            ? data.overview.config.americaModePriceCents
            : data.overview.config.squarePriceCents) / 100
        )
      );

      onSuccess(
        data.overview as AdminOverviewResponse,
        `Recorded purchase and assigned ${
          purchaseMode === 'america_mode' ? 'America Mode square' : 'square(s)'
        }: ${assignedList}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save purchase.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-xl bg-white border border-hairline p-5 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-hairline">
        <div>
          <h2 className="font-display text-2xl font-bold text-ink">
            Record Supporter Purchase
          </h2>
          <p className="text-xs sm:text-sm text-ink-muted mt-0.5">
            Payments are collected via cash or Venmo. Submitting assigns squares immediately on the live grid.
          </p>
        </div>
        <span className="font-mono text-xs text-field-800 font-semibold tabular-nums">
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
                supporterType === 'new' ? 'bg-white text-ink shadow-xs' : 'text-ink-muted hover:text-ink'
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
                  ? 'bg-white text-ink shadow-xs'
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
            className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-white text-sm text-ink focus:border-field-800 focus:outline-none"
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
                className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-white text-sm text-ink focus:border-field-800 focus:outline-none"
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
                className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-white text-sm text-ink focus:border-field-800 focus:outline-none"
              />
            </div>
          </div>
        )}
      </div>

      {/* Step 2: Purchase Mode (Standard Random vs America Mode) */}
      <div className="space-y-3">
        <label className="block text-sm font-semibold text-ink">Assignment Mode</label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setPurchaseMode('standard')}
            className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
              purchaseMode === 'standard'
                ? 'border-field-800 bg-field-50 ring-2 ring-field-800/15'
                : 'border-hairline bg-white hover:bg-chalk/50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-ink">Standard Random Draw</span>
              <span className="font-mono text-sm font-bold text-field-800 tabular-nums">
                {formatDollars(config.squarePriceCents)}/sq
              </span>
            </div>
            <p className="text-xs text-ink-muted mt-1">
              Randomly assigns open squares · {config.potSplitPercent}/{100 - config.potSplitPercent} split (Pot / Bobcats)
            </p>
          </button>

          <button
            type="button"
            onClick={() => setPurchaseMode('america_mode')}
            className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
              purchaseMode === 'america_mode'
                ? 'border-gold-600 bg-gold-50 ring-2 ring-gold-500/25'
                : 'border-hairline bg-white hover:bg-chalk/50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-ink inline-flex items-center gap-1.5">
                <Star className="w-4 h-4 fill-gold-500 text-gold-600" aria-hidden="true" />
                <span>America Mode</span>
              </span>
              <span className="font-mono text-sm font-bold text-gold-600 tabular-nums">
                {formatDollars(config.americaModePriceCents)}/sq
              </span>
            </div>
            <p className="text-xs text-ink-muted mt-1">
              Hand-pick a specific open square · 100% goes straight to Bobcats
            </p>
          </button>
        </div>
      </div>

      {/* Step 3: Quantity / Donation & America Mode Grid Picker */}
      {purchaseMode === 'standard' ? (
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
              className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-white font-mono text-sm text-ink tabular-nums focus:border-field-800 focus:outline-none"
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
              className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-white font-mono text-sm text-ink tabular-nums focus:border-field-800 focus:outline-none"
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
              className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-white text-sm text-ink focus:border-field-800 focus:outline-none"
            >
              <option value="Venmo">Venmo</option>
              <option value="Cash">Cash</option>
              <option value="Other">Other</option>
            </select>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="am-amount" className="block text-xs font-medium text-ink-muted mb-1">
                America Mode Price Paid ($)
              </label>
              <input
                id="am-amount"
                type="number"
                min={1}
                step="0.01"
                value={amountDollars}
                onChange={(e) => setAmountDollars(e.target.value)}
                className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-white font-mono text-sm text-ink tabular-nums focus:border-gold-600 focus:outline-none"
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
                className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-white text-sm text-ink focus:border-field-800 focus:outline-none"
              >
                <option value="Venmo">Venmo</option>
                <option value="Cash">Cash</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold text-ink">
                Click an Open Square on the Grid ({config.teamAName} top · {config.teamBName} left)
              </span>
              <span className="font-mono text-xs font-semibold text-gold-600">
                {selectedCell
                  ? `Selected: ${formatSquareCoord(
                      selectedCell.rowIndex,
                      selectedCell.colIndex,
                      config.rowNumbers,
                      config.colNumbers
                    )}`
                  : 'None selected'}
              </span>
            </div>

            <div className="overflow-x-auto rounded-lg border border-hairline bg-chalk p-2">
              <div className="min-w-[440px] grid grid-cols-[28px_repeat(10,minmax(0,1fr))] gap-1">
                <div />
                {Array.from({ length: 10 }, (_, c) => (
                  <div
                    key={`picker-col-${c}`}
                    className="text-center font-mono text-[11px] font-bold text-field-900 py-0.5"
                  >
                    {config.colNumbers ? config.colNumbers[c] : `C${c + 1}`}
                  </div>
                ))}

                {gridRows.map((rowCells, r) => (
                  <div key={`picker-row-${r}`} className="contents">
                    <div className="flex items-center justify-center font-mono text-[11px] font-bold text-field-900">
                      {config.rowNumbers ? config.rowNumbers[r] : `R${r + 1}`}
                    </div>
                    {rowCells.map((cell) => {
                      const taken = cell.supporterId !== null;
                      const picked =
                        selectedCell?.rowIndex === cell.rowIndex &&
                        selectedCell?.colIndex === cell.colIndex;
                      return (
                        <button
                          key={`pick-${cell.id}`}
                          type="button"
                          disabled={taken}
                          onClick={() =>
                            setSelectedCell({ rowIndex: cell.rowIndex, colIndex: cell.colIndex })
                          }
                          title={
                            taken
                              ? `Taken by ${cell.supporterName}`
                              : `Pick Row ${cell.rowIndex + 1}, Col ${cell.colIndex + 1}`
                          }
                          className={`h-9 rounded text-[10px] font-mono font-semibold transition-colors flex items-center justify-center ${
                            picked
                              ? 'bg-gold-500 text-field-950 ring-2 ring-field-800 cursor-pointer'
                              : taken
                                ? 'bg-hairline/70 text-ink-muted/60 cursor-not-allowed'
                                : 'bg-white border border-hairline text-ink hover:border-gold-500 hover:bg-gold-50 cursor-pointer'
                          }`}
                        >
                          {picked ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : taken && cell.supporterName ? (
                            getInitials(cell.supporterName)
                          ) : (
                            '·'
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
          className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-white text-sm text-ink focus:border-field-800 focus:outline-none"
        />
      </div>

      {/* Live Split Summary + Submit */}
      <div className="pt-4 border-t border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="text-xs sm:text-sm text-ink-muted space-y-0.5">
          <div>
            Total: <strong className="font-mono text-ink tabular-nums">{formatDollars(financialPreview.paidCents)}</strong>
            {' · '}
            Prize Pot:{' '}
            <strong className="font-mono text-field-800 tabular-nums">
              {formatDollars(financialPreview.potCents)}
            </strong>
            {' · '}
            Bobcats Net:{' '}
            <strong className="font-mono text-gold-600 tabular-nums">
              {formatDollars(financialPreview.bobcatsCents)}
            </strong>
          </div>
          {purchaseMode === 'standard' &&
            financialPreview.paidCents > squareCount * config.squarePriceCents && (
              <div className="text-xs text-field-800">
                Extra {formatDollars(financialPreview.paidCents - squareCount * config.squarePriceCents)} above square price goes 100% to Bobcats.
              </div>
            )}
        </div>

        <button
          type="submit"
          disabled={submitting || stats.squaresRemaining === 0}
          className="min-h-[46px] px-6 py-2.5 rounded-lg bg-field-800 text-white text-sm font-semibold hover:bg-field-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {submitting
            ? 'Assigning Squares…'
            : purchaseMode === 'america_mode'
              ? 'Assign America Mode Square'
              : `Assign ${squareCount} Random Square${squareCount === 1 ? '' : 's'}`}
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-xs sm:text-sm text-red-900">
          {error}
        </div>
      )}
    </form>
  );
}
