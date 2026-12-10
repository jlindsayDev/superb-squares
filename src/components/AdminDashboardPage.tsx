import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AdminOverviewResponse, QuarterKey } from '../shared/types.ts';
import {
  formatDollars,
  formatExactDollars,
  formatSquareCoord,
  formatTimestamp,
} from '../lib/format.ts';
import { countRevealedAxisNumbers } from '../shared/americaMode.ts';
import { AdminPasskeyGate } from './AdminPasskeyGate.tsx';
import { AdminPurchaseForm } from './AdminPurchaseForm.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Link2,
  Lock,
  LogOut,
  RotateCcw,
  Search,
  Shuffle,
  Trash2,
} from 'lucide-react';

type AdminTab = 'purchase' | 'scores' | 'transactions' | 'settings';

interface AdminDashboardPageProps {
  onNavigateHome: () => void;
}

function readAndStripInviteParam(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const invite = params.get('invite');
  if (invite) {
    // Strip the single-use invite token from the address bar immediately
    window.history.replaceState({}, '', '/admin');
    return invite.trim();
  }
  return null;
}

const CSRF_HEADERS = {
  'X-Requested-With': 'BobcatsAdmin',
};

export function AdminDashboardPage({ onNavigateHome }: AdminDashboardPageProps) {
  const [inviteToken, setInviteToken] = useState<string | null>(() => readAndStripInviteParam());
  const [authenticated, setAuthenticated] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [passkeyLabel, setPasskeyLabel] = useState<string>('');
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTab>('purchase');
  const [toast, setToast] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Score form state
  const [scoreDraft, setScoreDraft] = useState<
    Record<QuarterKey, { teamAScore: string; teamBScore: string; isFinalized: boolean }>
  >({
    Q1: { teamAScore: '', teamBScore: '', isFinalized: false },
    Q2: { teamAScore: '', teamBScore: '', isFinalized: false },
    Q3: { teamAScore: '', teamBScore: '', isFinalized: false },
    Q4: { teamAScore: '', teamBScore: '', isFinalized: false },
  });
  const [savingScores, setSavingScores] = useState(false);
  const [confirmLockNumbers, setConfirmLockNumbers] = useState(false);
  const [lockingNumbers, setLockingNumbers] = useState(false);

  // Transactions filter state
  const [txSearch, setTxSearch] = useState('');
  const [txModeFilter, setTxModeFilter] = useState<'all' | 'standard' | 'america_mode'>('all');

  // Settings form state
  const [settingsDraft, setSettingsDraft] = useState({
    teamAName: '',
    teamBName: '',
    squarePriceDollars: '20',
    americaModePriceDollars: '100',
    potSplitPercent: '50',
    venmoHandle: '',
    venmoUrl: '',
    contactPrimary: '',
    contactSecondary: '',
    q1Pct: '15',
    q2Pct: '25',
    q3Pct: '20',
    q4Pct: '40',
  });
  const [savingSettings, setSavingSettings] = useState(false);

  // One-time passkey invite link state
  const [newInviteName, setNewInviteName] = useState('');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [generatedInvite, setGeneratedInvite] = useState<{ label: string; url: string } | null>(
    null
  );
  const [copiedInviteUrl, setCopiedInviteUrl] = useState(false);

  const [confirmResetBoard, setConfirmResetBoard] = useState(false);
  const [resettingBoard, setResettingBoard] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setErrorBanner(null);
    window.setTimeout(() => {
      setToast((current) => (current === msg ? null : current));
    }, 5000);
  }, []);

  const syncDraftsFromOverview = useCallback((data: AdminOverviewResponse) => {
    const nextScores = {
      Q1: { teamAScore: '', teamBScore: '', isFinalized: false },
      Q2: { teamAScore: '', teamBScore: '', isFinalized: false },
      Q3: { teamAScore: '', teamBScore: '', isFinalized: false },
      Q4: { teamAScore: '', teamBScore: '', isFinalized: false },
    };
    for (const q of data.quarters) {
      nextScores[q.quarter] = {
        teamAScore: q.teamAScore !== null ? String(q.teamAScore) : '',
        teamBScore: q.teamBScore !== null ? String(q.teamBScore) : '',
        isFinalized: q.isFinalized,
      };
    }
    setScoreDraft(nextScores);

    setSettingsDraft({
      teamAName: data.config.teamAName,
      teamBName: data.config.teamBName,
      squarePriceDollars: String(data.config.squarePriceCents / 100),
      americaModePriceDollars: String(data.config.americaModePriceCents / 100),
      potSplitPercent: String(data.config.potSplitPercent),
      venmoHandle: data.config.venmoHandle,
      venmoUrl: data.config.venmoUrl,
      contactPrimary: data.config.contactPrimary,
      contactSecondary: data.config.contactSecondary,
      q1Pct: String(data.config.q1Pct),
      q2Pct: String(data.config.q2Pct),
      q3Pct: String(data.config.q3Pct),
      q4Pct: String(data.config.q4Pct),
    });
  }, []);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/admin/overview', {
        credentials: 'include',
      });
      if (res.status === 401) {
        setSessionNotice(
          'Your passkey verified, but your browser did not retain the session cookie. Ensure cookies are enabled (or open /admin in a direct browser tab) and sign in again.'
        );
        setAuthenticated(false);
        setOverview(null);
        return;
      }
      if (!res.ok) {
        throw new Error('Could not load organizer dashboard.');
      }
      const data = (await res.json()) as AdminOverviewResponse;
      setOverview(data);
      syncDraftsFromOverview(data);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, [syncDraftsFromOverview]);

  useEffect(() => {
    if (authenticated) {
      void fetchOverview();
    }
  }, [authenticated, fetchOverview]);

  const handleAuthenticated = useCallback((label: string) => {
    setSessionNotice(null);
    setPasskeyLabel(label);
    setAuthenticated(true);
  }, []);

  async function handleLogout() {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: CSRF_HEADERS,
      });
    } catch {
      // ignore network errors on logout
    }
    setAuthenticated(false);
    setOverview(null);
    setPasskeyLabel('');
    setGeneratedInvite(null);
  }

  async function handleSaveScores(e: React.FormEvent) {
    e.preventDefault();
    setSavingScores(true);
    setErrorBanner(null);
    try {
      const quarters = (['Q1', 'Q2', 'Q3', 'Q4'] as QuarterKey[]).map((qk) => ({
        quarter: qk,
        teamAScore: scoreDraft[qk].teamAScore === '' ? null : Number(scoreDraft[qk].teamAScore),
        teamBScore: scoreDraft[qk].teamBScore === '' ? null : Number(scoreDraft[qk].teamBScore),
        isFinalized: scoreDraft[qk].isFinalized,
      }));
      const res = await fetch('/api/admin/scores', {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...CSRF_HEADERS,
        },
        body: JSON.stringify({ quarters }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update scores.');
      setOverview(data.overview as AdminOverviewResponse);
      syncDraftsFromOverview(data.overview as AdminOverviewResponse);
      showToast('Quarter scores updated and winners recalculated.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to save scores.');
    } finally {
      setSavingScores(false);
    }
  }

  async function handleRandomizeNumbers() {
    setLockingNumbers(true);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/admin/numbers/randomize', {
        method: 'POST',
        credentials: 'include',
        headers: CSRF_HEADERS,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not lock axis numbers.');
      setOverview(data.overview as AdminOverviewResponse);
      setConfirmLockNumbers(false);
      showToast('0–9 axis numbers have been cryptographically randomized and locked.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to lock numbers.');
    } finally {
      setLockingNumbers(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...CSRF_HEADERS,
        },
        body: JSON.stringify({
          teamAName: settingsDraft.teamAName,
          teamBName: settingsDraft.teamBName,
          squarePriceDollars: Number(settingsDraft.squarePriceDollars),
          americaModePriceDollars: Number(settingsDraft.americaModePriceDollars),
          potSplitPercent: Number(settingsDraft.potSplitPercent),
          venmoHandle: settingsDraft.venmoHandle,
          venmoUrl: settingsDraft.venmoUrl,
          contactPrimary: settingsDraft.contactPrimary,
          contactSecondary: settingsDraft.contactSecondary,
          q1Pct: Number(settingsDraft.q1Pct),
          q2Pct: Number(settingsDraft.q2Pct),
          q3Pct: Number(settingsDraft.q3Pct),
          q4Pct: Number(settingsDraft.q4Pct),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save settings.');
      setOverview(data.overview as AdminOverviewResponse);
      syncDraftsFromOverview(data.overview as AdminOverviewResponse);
      showToast('Fundraiser pricing, team names, and Venmo details saved.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleCreateInviteLink(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newInviteName.trim();
    if (!trimmed) {
      setErrorBanner('Enter a name for the passkey (for example, "Doug Smith").');
      return;
    }
    setCreatingInvite(true);
    setErrorBanner(null);
    setCopiedInviteUrl(false);

    try {
      const res = await fetch('/api/admin/passkeys/invites', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...CSRF_HEADERS,
        },
        body: JSON.stringify({ label: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create invite link.');

      setOverview(data.overview as AdminOverviewResponse);
      setGeneratedInvite({ label: data.label as string, url: data.inviteUrl as string });
      setNewInviteName('');
      showToast(`Created a 1-tap passkey invite link for ${data.label}.`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to create invite link.');
    } finally {
      setCreatingInvite(false);
    }
  }

  async function handleCopyInviteUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInviteUrl(true);
      window.setTimeout(() => setCopiedInviteUrl(false), 2500);
    } catch {
      // Clipboard unavailable
    }
  }

  async function handleRevokeInvite(id: string) {
    setErrorBanner(null);
    try {
      const res = await fetch(`/api/admin/passkeys/invites/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: CSRF_HEADERS,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not revoke invite link.');
      setOverview(data.overview as AdminOverviewResponse);
      showToast('Passkey invite link revoked.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not revoke invite link.');
    }
  }

  async function handleDeletePasskey(id: string) {
    setErrorBanner(null);
    try {
      const res = await fetch(`/api/admin/passkeys/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: CSRF_HEADERS,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not remove passkey.');
      setOverview(data.overview as AdminOverviewResponse);
      showToast('Passkey removed.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not remove passkey.');
    }
  }

  async function handleResetBoard() {
    setResettingBoard(true);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/admin/board/reset', {
        method: 'POST',
        credentials: 'include',
        headers: CSRF_HEADERS,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not reset board.');
      setOverview(data.overview as AdminOverviewResponse);
      syncDraftsFromOverview(data.overview as AdminOverviewResponse);
      setConfirmResetBoard(false);
      showToast('Board cleared to 0/100 open squares and numbers unlocked.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to reset board.');
    } finally {
      setResettingBoard(false);
    }
  }

  const filteredTransactions = useMemo(() => {
    if (!overview) return [];
    const q = txSearch.trim().toLowerCase();
    return overview.transactions.filter((tx) => {
      if (txModeFilter !== 'all' && tx.purchaseMode !== txModeFilter) return false;
      if (!q) return true;
      return (
        tx.supporterName.toLowerCase().includes(q) ||
        tx.supporterContact.toLowerCase().includes(q) ||
        tx.notes.toLowerCase().includes(q) ||
        tx.paymentMethod.toLowerCase().includes(q)
      );
    });
  }, [overview, txSearch, txModeFilter]);

  const pctTotal =
    (Number(settingsDraft.q1Pct) || 0) +
    (Number(settingsDraft.q2Pct) || 0) +
    (Number(settingsDraft.q3Pct) || 0) +
    (Number(settingsDraft.q4Pct) || 0);

  if (inviteToken || !authenticated) {
    return (
      <AdminPasskeyGate
        initialInviteToken={inviteToken}
        sessionNotice={sessionNotice}
        onClearInviteToken={() => setInviteToken(null)}
        onAuthenticated={handleAuthenticated}
        onNavigateHome={onNavigateHome}
      />
    );
  }

  return (
    <div className="min-h-screen bg-chalk text-ink flex flex-col">
      {/* Admin Top Bar */}
      <header className="sticky top-0 z-30 bg-field-900 dark:bg-field-950 text-white border-b border-field-950 dark:border-hairline">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4 sm:gap-6">
          <div className="font-display text-xl sm:text-2xl font-bold tracking-tight whitespace-nowrap shrink-0">
            Bobcats Admin
          </div>

          <div className="flex items-center gap-2.5 sm:gap-4 shrink-0">
            <button
              type="button"
              onClick={onNavigateHome}
              className="text-xs sm:text-sm font-medium text-white/80 hover:text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer min-h-[40px]"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span className="hidden xs:inline sm:inline">Public Board</span>
            </button>

            <ThemeToggle variant="headerDark" />

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs sm:text-sm font-semibold text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Status Toast & Errors */}
        {toast && (
          <div
            role="status"
            className="rounded-xl bg-field-50 dark:bg-field-900/45 border border-field-800/25 dark:border-field-600/45 px-4 py-3 text-sm text-field-900 dark:text-field-300 flex items-center gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 text-field-800 dark:text-field-300 shrink-0" aria-hidden="true" />
            <span>{toast}</span>
          </div>
        )}
        {errorBanner && (
          <div
            role="alert"
            className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/60 px-4 py-3 text-sm text-red-900 dark:text-red-200"
          >
            {errorBanner}
          </div>
        )}

        {loading && !overview ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5" aria-busy="true">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-28 rounded-xl bg-surface border border-hairline animate-pulse" />
            ))}
          </div>
        ) : overview ? (
          <>
            {/* Context Line */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
              <span>
                Signed in as <strong className="text-ink">{passkeyLabel}</strong> (stays logged in for 30 days) ·{' '}
                {overview.config.teamAName} vs. {overview.config.teamBName}
              </span>
              <span className="font-mono tabular-nums">
                {overview.config.numbersLocked
                  ? 'Axis numbers locked'
                  : countRevealedAxisNumbers(overview.config.colNumbers) > 0 ||
                      countRevealedAxisNumbers(overview.config.rowNumbers) > 0
                    ? `${countRevealedAxisNumbers(overview.config.colNumbers)}/10 cols · ${countRevealedAxisNumbers(overview.config.rowNumbers)}/10 rows revealed`
                    : 'Axis numbers unlocked'}
              </span>
            </div>

            {/* Financial Summary Strip (Pot + Organizer Net) */}
            <section aria-label="Fundraiser Financials" className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="rounded-xl bg-surface border border-hairline p-4">
                <div className="text-xs text-ink-muted">Total Collected</div>
                <div className="font-mono text-2xl sm:text-3xl font-bold text-ink tabular-nums mt-1">
                  {formatExactDollars(overview.stats.totalCollectedCents)}
                </div>
                <div className="text-xs text-ink-muted mt-1">
                  {overview.transactions.length} recorded transaction{overview.transactions.length === 1 ? '' : 's'}
                </div>
              </div>

              <div className="rounded-xl bg-surface border border-hairline p-4">
                <div className="text-xs text-ink-muted">Current Prize Pot</div>
                <div className="font-mono text-2xl sm:text-3xl font-bold text-field-800 dark:text-field-300 tabular-nums mt-1">
                  {formatExactDollars(overview.stats.prizePotCents)}
                </div>
                <div className="text-xs text-ink-muted mt-1">
                  {overview.config.potSplitPercent}% of regular squares
                </div>
              </div>

              <div className="rounded-xl bg-surface border border-hairline p-4">
                <div className="text-xs text-ink-muted">Bobcats Organizer Profit</div>
                <div className="font-mono text-2xl sm:text-3xl font-bold text-gold-600 dark:text-gold-400 tabular-nums mt-1">
                  {formatExactDollars(overview.stats.organizerNetCents)}
                </div>
                <div className="text-xs text-ink-muted mt-1">
                  Regular split + 100% America Mode
                </div>
              </div>

              <div className="rounded-xl bg-surface border border-hairline p-4">
                <div className="text-xs text-ink-muted">Squares Sold</div>
                <div className="font-mono text-2xl sm:text-3xl font-bold text-ink tabular-nums mt-1">
                  {overview.stats.squaresSold}
                  <span className="text-base font-normal text-ink-muted">/100</span>
                </div>
                <div className="text-xs text-ink-muted mt-1">
                  {overview.stats.standardSquaresSold} random · {overview.stats.americaModeSquaresSold} America Mode
                </div>
              </div>
            </section>

            {/* Admin Workspace Tabs */}
            <div
              role="tablist"
              aria-label="Organizer control sections"
              className="flex items-center gap-1 p-1 rounded-xl bg-surface border border-hairline overflow-x-auto"
            >
              {(
                [
                  { id: 'purchase', label: 'Record Purchase' },
                  { id: 'scores', label: 'Scores & Numbers' },
                  { id: 'transactions', label: `Transactions (${overview.transactions.length})` },
                  { id: 'settings', label: 'Pricing & Passkeys' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[42px] px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeTab === tab.id
                      ? 'bg-field-800 dark:bg-field-700 text-white'
                      : 'text-ink-muted hover:text-ink hover:bg-chalk'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* TAB 1: Record Purchase */}
            {activeTab === 'purchase' && (
              <AdminPurchaseForm
                overview={overview}
                onSuccess={(updated, message) => {
                  setOverview(updated);
                  syncDraftsFromOverview(updated);
                  showToast(message);
                }}
              />
            )}

            {/* TAB 2: Quarter Scores & 0-9 Axis Numbers */}
            {activeTab === 'scores' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleSaveScores}
                  className="lg:col-span-7 rounded-xl bg-surface border border-hairline p-5 sm:p-6 space-y-5"
                >
                  <div className="pb-4 border-b border-hairline">
                    <h2 className="font-display text-2xl font-bold text-ink">
                      Update Quarter Scores
                    </h2>
                    <p className="text-xs sm:text-sm text-ink-muted mt-0.5">
                      Enter cumulative scores as each quarter finishes. Winners and prize amounts recalculate automatically.
                    </p>
                  </div>

                  <div className="space-y-3">
                    {overview.quarters.map((q) => {
                      const draft = scoreDraft[q.quarter];
                      return (
                        <div
                          key={q.quarter}
                          className="rounded-lg border border-hairline bg-chalk/40 p-4 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center"
                        >
                          <div className="sm:col-span-4">
                            <div className="text-sm font-semibold text-ink">{q.label}</div>
                            <div className="text-xs text-ink-muted font-mono tabular-nums mt-0.5">
                              {q.payoutPercent}% · {formatDollars(q.prizeCents)} prize
                            </div>
                            {q.winningSquare?.supporterName && (
                              <div className="text-xs text-field-800 dark:text-field-300 font-semibold mt-1">
                                Current Winner: {q.winningSquare.supporterName}
                              </div>
                            )}
                          </div>

                          <div className="sm:col-span-3">
                            <label className="block text-[11px] font-medium text-ink-muted mb-1 truncate">
                              {overview.config.teamAName}
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={999}
                              value={draft.teamAScore}
                              onChange={(e) =>
                                setScoreDraft((prev) => ({
                                  ...prev,
                                  [q.quarter]: { ...prev[q.quarter], teamAScore: e.target.value },
                                }))
                              }
                              placeholder="—"
                              className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface font-mono text-sm text-ink tabular-nums focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <label className="block text-[11px] font-medium text-ink-muted mb-1 truncate">
                              {overview.config.teamBName}
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={999}
                              value={draft.teamBScore}
                              onChange={(e) =>
                                setScoreDraft((prev) => ({
                                  ...prev,
                                  [q.quarter]: { ...prev[q.quarter], teamBScore: e.target.value },
                                }))
                              }
                              placeholder="—"
                              className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface font-mono text-sm text-ink tabular-nums focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                            />
                          </div>

                          <div className="sm:col-span-2 flex sm:justify-end">
                            <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer min-h-[40px]">
                              <input
                                type="checkbox"
                                checked={draft.isFinalized}
                                onChange={(e) =>
                                  setScoreDraft((prev) => ({
                                    ...prev,
                                    [q.quarter]: {
                                      ...prev[q.quarter],
                                      isFinalized: e.target.checked,
                                    },
                                  }))
                                }
                                className="w-4 h-4 accent-field-800 dark:accent-gold-400"
                              />
                              <span>Final</span>
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="submit"
                      disabled={savingScores}
                      className="min-h-[46px] px-6 py-2.5 rounded-lg bg-field-800 dark:bg-field-700 text-white text-sm font-semibold hover:bg-field-700 dark:hover:bg-field-600 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {savingScores ? 'Saving Scores…' : 'Save Quarter Scores'}
                    </button>
                  </div>
                </form>

                {/* Randomize & Lock 0–9 Numbers Card */}
                {(() => {
                  const pinnedCols = countRevealedAxisNumbers(overview.config.colNumbers);
                  const pinnedRows = countRevealedAxisNumbers(overview.config.rowNumbers);
                  const hasPinned = !overview.config.numbersLocked && (pinnedCols > 0 || pinnedRows > 0);
                  return (
                    <div className="lg:col-span-5 rounded-xl bg-surface border border-hairline p-5 sm:p-6 flex flex-col justify-between space-y-5">
                      <div>
                        <div className="flex items-center justify-between gap-2 pb-4 border-b border-hairline">
                          <h2 className="font-display text-2xl font-bold text-ink">
                            0–9 Axis Numbers
                          </h2>
                          <span className="font-mono text-xs font-semibold text-field-800 dark:text-field-300 inline-flex items-center gap-1">
                            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{overview.config.numbersLocked ? 'Locked' : 'Unlocked'}</span>
                          </span>
                        </div>

                        <p className="text-xs sm:text-sm text-ink-muted mt-4 leading-relaxed">
                          {hasPinned
                            ? `${pinnedCols} ${overview.config.teamAName} and ${pinnedRows} ${overview.config.teamBName} digit(s) already revealed by America Mode will stay pinned in place. Locking cryptographically shuffles the remaining unused 0–9 digits into the ? slots.`
                            : 'Once squares are filled (or right before kickoff), draw and permanently lock random 0–9 digits for both teams. Any America Mode digits revealed beforehand stay pinned in place.'}
                        </p>

                        <div className="mt-5 space-y-4">
                          <div>
                            <div className="text-xs font-semibold text-ink mb-1.5">
                              {overview.config.teamAName} (Columns)
                            </div>
                            <div className="grid grid-cols-10 gap-1">
                              {Array.from({ length: 10 }, (_, idx) => {
                                const digit = overview.config.colNumbers?.[idx] ?? null;
                                const isPreLockPinned = !overview.config.numbersLocked && digit !== null;
                                return (
                                  <div
                                    key={`a-num-${idx}`}
                                    className={`h-9 rounded-md border flex items-center justify-center font-mono text-sm font-bold tabular-nums ${
                                      isPreLockPinned
                                        ? 'border-gold-500/60 bg-gold-100 dark:bg-[#342a10] text-gold-600 dark:text-gold-300'
                                        : 'border-hairline bg-chalk text-field-900 dark:text-field-300'
                                    }`}
                                  >
                                    {digit !== null ? digit : '?'}
                                  </div>
                                );
                              })}
                            </div>
                          </div>

                          <div>
                            <div className="text-xs font-semibold text-ink mb-1.5">
                              {overview.config.teamBName} (Rows)
                            </div>
                            <div className="grid grid-cols-10 gap-1">
                              {Array.from({ length: 10 }, (_, idx) => {
                                const digit = overview.config.rowNumbers?.[idx] ?? null;
                                const isPreLockPinned = !overview.config.numbersLocked && digit !== null;
                                return (
                                  <div
                                    key={`b-num-${idx}`}
                                    className={`h-9 rounded-md border flex items-center justify-center font-mono text-sm font-bold tabular-nums ${
                                      isPreLockPinned
                                        ? 'border-gold-500/60 bg-gold-100 dark:bg-[#342a10] text-gold-600 dark:text-gold-300'
                                        : 'border-hairline bg-chalk text-field-900 dark:text-field-300'
                                    }`}
                                  >
                                    {digit !== null ? digit : '?'}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="pt-4 border-t border-hairline">
                        {overview.config.numbersLocked ? (
                          <p className="text-xs text-field-800 dark:text-field-300 font-medium">
                            Axis numbers are permanently locked for this game. Quarter winners now highlight automatically on the public grid.
                          </p>
                        ) : !confirmLockNumbers ? (
                          <button
                            type="button"
                            onClick={() => setConfirmLockNumbers(true)}
                            className="w-full min-h-[46px] px-4 py-2.5 rounded-lg bg-gold-500 text-field-950 text-sm font-bold hover:bg-gold-400 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <Shuffle className="w-4 h-4" aria-hidden="true" />
                            <span>
                              {hasPinned
                                ? 'Randomize & Lock Remaining Numbers'
                                : 'Randomize & Lock 0–9 Numbers'}
                            </span>
                          </button>
                        ) : (
                          <div className="rounded-lg bg-gold-50 dark:bg-[#2a2310] border border-gold-500 p-4 space-y-3">
                            <p className="text-xs text-ink font-medium">
                              Confirm lock? {hasPinned ? 'Revealed America Mode digits stay fixed and all remaining ? slots will be filled permanently.' : 'Once drawn, all 0–9 numbers are visible to everyone and cannot be reshuffled unless you reset the board.'}
                            </p>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleRandomizeNumbers()}
                                disabled={lockingNumbers}
                                className="flex-1 min-h-[42px] px-3 py-2 rounded-lg bg-field-800 dark:bg-field-700 text-white text-xs font-semibold hover:bg-field-700 dark:hover:bg-field-600 cursor-pointer"
                              >
                                {lockingNumbers ? 'Drawing…' : 'Confirm Draw & Lock'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmLockNumbers(false)}
                                className="min-h-[42px] px-3 py-2 rounded-lg bg-surface border border-hairline text-xs font-semibold text-ink hover:bg-chalk cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* TAB 3: Past Transactions Ledger */}
            {activeTab === 'transactions' && (
              <div className="rounded-xl bg-surface border border-hairline overflow-hidden">
                <div className="p-5 sm:p-6 border-b border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl font-bold text-ink">
                      Past Transactions
                    </h2>
                    <p className="text-xs text-ink-muted mt-0.5">
                      Complete audit trail of recorded donations, assigned squares, and fundraiser splits.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 sm:w-52">
                      <Search
                        className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        value={txSearch}
                        onChange={(e) => setTxSearch(e.target.value)}
                        placeholder="Search supporter or note…"
                        className="w-full h-10 pl-9 pr-3 rounded-lg border border-hairline bg-surface text-xs sm:text-sm text-ink placeholder:text-ink-muted/65 focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                      />
                    </div>

                    <select
                      value={txModeFilter}
                      onChange={(e) =>
                        setTxModeFilter(e.target.value as 'all' | 'standard' | 'america_mode')
                      }
                      aria-label="Filter transactions by mode"
                      className="h-10 px-3 rounded-lg border border-hairline bg-surface text-xs sm:text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                    >
                      <option value="all">All Modes</option>
                      <option value="standard">Standard Random</option>
                      <option value="america_mode">America Mode</option>
                    </select>
                  </div>
                </div>

                {filteredTransactions.length === 0 ? (
                  <div className="p-8 text-center text-sm text-ink-muted">
                    No matching transactions recorded yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="border-b border-hairline bg-chalk/60 text-xs font-semibold text-ink-muted">
                          <th className="py-3 pl-5 pr-3">Date</th>
                          <th className="py-3 px-3">Supporter</th>
                          <th className="py-3 px-3">Mode &amp; Squares</th>
                          <th className="py-3 px-3">Method</th>
                          <th className="py-3 px-3 text-right">Paid</th>
                          <th className="py-3 px-3 text-right">Pot</th>
                          <th className="py-3 pl-3 pr-5 text-right">Bobcats</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline">
                        {filteredTransactions.map((tx) => (
                          <tr key={tx.id} className="hover:bg-chalk/50">
                            <td className="py-3.5 pl-5 pr-3 font-mono text-xs text-ink-muted whitespace-nowrap tabular-nums">
                              {formatTimestamp(tx.createdAt)}
                            </td>
                            <td className="py-3.5 px-3">
                              <div className="font-semibold text-ink">{tx.supporterName}</div>
                              {tx.supporterContact && (
                                <div className="text-xs text-ink-muted">{tx.supporterContact}</div>
                              )}
                              {tx.notes && (
                                <div className="text-xs text-ink-muted/85 mt-0.5 italic">{tx.notes}</div>
                              )}
                            </td>
                            <td className="py-3.5 px-3">
                              <div
                                className={`text-xs font-semibold ${
                                  tx.purchaseMode === 'america_mode'
                                    ? 'text-gold-600 dark:text-gold-400'
                                    : 'text-field-800 dark:text-field-300'
                                }`}
                              >
                                {tx.purchaseMode === 'america_mode'
                                  ? 'America Mode'
                                  : `Standard (${tx.squareCount} sq)`}
                              </div>
                              <div className="font-mono text-[11px] text-ink-muted mt-0.5 tabular-nums">
                                {tx.assignedSquares
                                  .map((sq) =>
                                    formatSquareCoord(
                                      sq.rowIndex,
                                      sq.colIndex,
                                      overview.config.rowNumbers,
                                      overview.config.colNumbers
                                    )
                                  )
                                  .join(', ')}
                              </div>
                            </td>
                            <td className="py-3.5 px-3 text-xs text-ink-muted whitespace-nowrap">
                              {tx.paymentMethod}
                            </td>
                            <td className="py-3.5 px-3 text-right font-mono font-semibold text-ink tabular-nums whitespace-nowrap">
                              {formatExactDollars(tx.amountPaidCents)}
                            </td>
                            <td className="py-3.5 px-3 text-right font-mono text-field-800 dark:text-field-300 tabular-nums whitespace-nowrap">
                              {formatExactDollars(tx.potCents)}
                            </td>
                            <td className="py-3.5 pl-3 pr-5 text-right font-mono font-semibold text-gold-600 dark:text-gold-400 tabular-nums whitespace-nowrap">
                              {formatExactDollars(tx.organizerCents)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: Variable Pricing, Venmo, Passkey Invite Links & Board Reset */}
            {activeTab === 'settings' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleSaveSettings}
                  className="lg:col-span-7 rounded-xl bg-surface border border-hairline p-5 sm:p-6 space-y-5"
                >
                  <div className="pb-4 border-b border-hairline">
                    <h2 className="font-display text-2xl font-bold text-ink">
                      Variable Pricing &amp; Board Settings
                    </h2>
                    <p className="text-xs sm:text-sm text-ink-muted mt-0.5">
                      Adjust square prices, America Mode pricing, teams, quarter payout split, and Venmo QR details anytime.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-medium text-ink-muted mb-1">
                        Team A (Top Columns)
                      </label>
                      <input
                        type="text"
                        value={settingsDraft.teamAName}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({ ...s, teamAName: e.target.value }))
                        }
                        className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ink-muted mb-1">
                        Team B (Left Rows)
                      </label>
                      <input
                        type="text"
                        value={settingsDraft.teamBName}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({ ...s, teamBName: e.target.value }))
                        }
                        className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-ink-muted mb-1">
                        Regular Square Price ($)
                      </label>
                      <input
                        type="number"
                        min={1}
                        step="0.01"
                        value={settingsDraft.squarePriceDollars}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({ ...s, squarePriceDollars: e.target.value }))
                        }
                        className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface font-mono text-sm text-ink tabular-nums focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-ink-muted mb-1">
                        America Mode Price ($)
                      </label>
                      <input
                        type="number"
                        min={1}
                        step="0.01"
                        value={settingsDraft.americaModePriceDollars}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({
                            ...s,
                            americaModePriceDollars: e.target.value,
                          }))
                        }
                        className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface font-mono text-sm text-ink tabular-nums focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-ink-muted mb-1">
                        Prize Pot Split on Regular Squares (%)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={settingsDraft.potSplitPercent}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({ ...s, potSplitPercent: e.target.value }))
                        }
                        className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface font-mono text-sm text-ink tabular-nums focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-ink-muted mb-1">
                        Venmo Handle
                      </label>
                      <input
                        type="text"
                        value={settingsDraft.venmoHandle}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({ ...s, venmoHandle: e.target.value }))
                        }
                        className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface font-mono text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-ink-muted mb-1">
                        Venmo URL (Generates Live Public QR Code)
                      </label>
                      <input
                        type="url"
                        value={settingsDraft.venmoUrl}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({ ...s, venmoUrl: e.target.value }))
                        }
                        placeholder="https://venmo.com/u/YourHandle"
                        className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-ink-muted mb-1">
                        Primary Contact Name
                      </label>
                      <input
                        type="text"
                        value={settingsDraft.contactPrimary}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({ ...s, contactPrimary: e.target.value }))
                        }
                        className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-ink-muted mb-1">
                        Secondary Contact Name
                      </label>
                      <input
                        type="text"
                        value={settingsDraft.contactSecondary}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({ ...s, contactSecondary: e.target.value }))
                        }
                        className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-medium text-ink-muted">
                        Quarter Pot Payout Split (%)
                      </span>
                      <span
                        className={`font-mono text-xs font-semibold tabular-nums ${
                          pctTotal === 100
                            ? 'text-field-800 dark:text-field-300'
                            : 'text-red-700 dark:text-red-300'
                        }`}
                      >
                        Total: {pctTotal}% {pctTotal !== 100 ? '(must equal 100%)' : ''}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      {(
                        [
                          ['q1Pct', 'Q1 %'],
                          ['q2Pct', 'Half %'],
                          ['q3Pct', 'Q3 %'],
                          ['q4Pct', 'Final %'],
                        ] as const
                      ).map(([field, label]) => (
                        <div key={field}>
                          <label className="block text-[11px] text-ink-muted mb-1">{label}</label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={settingsDraft[field]}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, [field]: e.target.value }))
                            }
                            className="w-full h-10 px-2.5 rounded-lg border border-hairline bg-surface font-mono text-sm text-ink tabular-nums focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="submit"
                      disabled={savingSettings || pctTotal !== 100}
                      className="min-h-[46px] px-6 py-2.5 rounded-lg bg-field-800 dark:bg-field-700 text-white text-sm font-semibold hover:bg-field-700 dark:hover:bg-field-600 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {savingSettings ? 'Saving…' : 'Save Settings'}
                    </button>
                  </div>
                </form>

                {/* Right Column: Organizer Passkeys + 1-Tap Invite Link Generator & Board Reset */}
                <div className="lg:col-span-5 space-y-6">
                  <div className="rounded-xl bg-surface border border-hairline p-5 sm:p-6 space-y-5">
                    <div className="pb-3 border-b border-hairline">
                      <h2 className="font-display text-2xl font-bold text-ink">
                        Organizer Passkeys
                      </h2>
                      <p className="text-xs text-ink-muted mt-0.5">
                        Create a one-tap invite link so Doug (or another organizer) can add their passkey with a single tap.
                      </p>
                    </div>

                    {/* Registered Passkeys */}
                    <div className="divide-y divide-hairline">
                      {overview.passkeys.map((pk) => (
                        <div
                          key={pk.id}
                          className="py-3 flex items-center justify-between gap-3 text-sm"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-ink truncate">{pk.label}</div>
                            <div className="text-xs text-ink-muted font-mono tabular-nums">
                              Added {formatTimestamp(pk.createdAt)}
                            </div>
                          </div>
                          {overview.passkeys.length > 1 && (
                            <button
                              type="button"
                              onClick={() => void handleDeletePasskey(pk.id)}
                              aria-label={`Remove passkey ${pk.label}`}
                              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-ink-muted hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Invite Link Generator Form */}
                    <form onSubmit={handleCreateInviteLink} className="pt-3 border-t border-hairline space-y-2.5">
                      <label
                        htmlFor="invite-passkey-name"
                        className="block text-xs font-semibold text-ink"
                      >
                        Passkey Name for Invite Link
                      </label>
                      <input
                        id="invite-passkey-name"
                        type="text"
                        value={newInviteName}
                        onChange={(e) => setNewInviteName(e.target.value)}
                        placeholder="e.g. Doug Smith"
                        maxLength={60}
                        className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface text-sm text-ink placeholder:text-ink-muted/65 focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={creatingInvite}
                        className="w-full min-h-[44px] px-4 py-2 rounded-lg bg-field-800 dark:bg-field-700 text-white text-sm font-semibold hover:bg-field-700 dark:hover:bg-field-600 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Link2 className="w-4 h-4" aria-hidden="true" />
                        <span>{creatingInvite ? 'Creating Invite Link…' : 'Create Passkey Invite Link'}</span>
                      </button>
                    </form>

                    {/* Newly Created Invite Link Box */}
                    {generatedInvite && (
                      <div className="rounded-xl bg-field-50 dark:bg-field-900/40 border border-field-800/25 dark:border-field-600/45 p-4 space-y-2.5">
                        <div className="text-xs font-semibold text-field-900 dark:text-field-300">
                          One-time invite link for {generatedInvite.label}
                        </div>
                        <p className="text-xs text-field-900/80 dark:text-ink-muted leading-relaxed">
                          Text or email this link to {generatedInvite.label}. He just taps it and clicks &ldquo;Create My Passkey.&rdquo; Works once and expires in 7 days.
                        </p>
                        <input
                          type="text"
                          readOnly
                          value={generatedInvite.url}
                          onFocus={(e) => e.currentTarget.select()}
                          aria-label="Generated passkey invite URL"
                          className="w-full h-10 px-3 rounded-lg border border-hairline bg-surface font-mono text-xs text-ink"
                        />
                        <button
                          type="button"
                          onClick={() => void handleCopyInviteUrl(generatedInvite.url)}
                          className="w-full min-h-[42px] px-4 py-2 rounded-lg bg-gold-500 text-field-950 text-xs font-bold hover:bg-gold-400 transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          {copiedInviteUrl ? (
                            <>
                              <Check className="w-4 h-4" aria-hidden="true" />
                              <span>Copied Invite Link</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-4 h-4" aria-hidden="true" />
                              <span>Copy Invite Link</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    {/* Active Pending Invites */}
                    {overview.invites.length > 0 && (
                      <div className="pt-3 border-t border-hairline space-y-2">
                        <div className="text-xs font-semibold text-ink-muted">
                          Pending Unused Invites ({overview.invites.length})
                        </div>
                        <div className="divide-y divide-hairline">
                          {overview.invites.map((inv) => (
                            <div
                              key={inv.id}
                              className="py-2.5 flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-ink truncate">{inv.label}</div>
                                <div className="text-ink-muted font-mono tabular-nums">
                                  Expires {formatTimestamp(inv.expiresAt)}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleRevokeInvite(inv.id)}
                                aria-label={`Revoke invite for ${inv.label}`}
                                className="min-h-[36px] px-2.5 rounded-lg text-ink-muted hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50 font-semibold transition-colors cursor-pointer"
                              >
                                Revoke
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Start Fresh / Reset Board */}
                  <div className="rounded-xl bg-surface border border-hairline p-5 sm:p-6 space-y-3">
                    <h3 className="font-display text-xl font-bold text-ink">
                      Start Fresh Board
                    </h3>
                    <p className="text-xs text-ink-muted leading-relaxed">
                      Clear all current squares, supporters, transactions, and quarter scores to start a brand-new 0/100 fundraiser board (your pricing and passkeys stay intact).
                    </p>
                    {!confirmResetBoard ? (
                      <button
                        type="button"
                        onClick={() => setConfirmResetBoard(true)}
                        className="min-h-[42px] px-4 py-2 rounded-lg border border-red-200 dark:border-red-800/60 text-red-800 dark:text-red-300 text-xs font-semibold hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors inline-flex items-center gap-2 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Clear Board Data</span>
                      </button>
                    ) : (
                      <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/60 p-3.5 space-y-2.5">
                        <p className="text-xs font-medium text-red-900 dark:text-red-200">
                          Permanently wipe all squares, scores, and transactions?
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleResetBoard()}
                            disabled={resettingBoard}
                            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800 cursor-pointer"
                          >
                            {resettingBoard ? 'Clearing…' : 'Yes, Reset Board'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmResetBoard(false)}
                            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-surface border border-hairline text-xs font-semibold text-ink cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </>
        ) : null}
      </main>
    </div>
  );
}
