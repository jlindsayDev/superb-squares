import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AdminOverviewResponse, QuarterKey } from '../shared/types.ts';
import { DEFAULT_CUSTOM_PICK_LABEL } from '../shared/orgs.ts';
import { apiUrl, buildClientPath, getBoardHeaders } from '../lib/boardClient.ts';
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
  boardSlug: string | null;
  onSelectPreviewBoard: (slug: string) => void;
  onNavigateHome: () => void;
}

function readAndStripInviteParam(boardSlug: string | null): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const invite = params.get('invite');
  if (invite) {
    // Strip the single-use invite token from the address bar immediately while preserving ?board=
    window.history.replaceState({}, '', buildClientPath('/admin', boardSlug));
    return invite.trim();
  }
  return null;
}

export function AdminDashboardPage({
  boardSlug,
  onSelectPreviewBoard,
  onNavigateHome,
}: AdminDashboardPageProps) {
  const [inviteToken, setInviteToken] = useState<string | null>(() =>
    readAndStripInviteParam(boardSlug)
  );
  const [authenticated, setAuthenticated] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [passkeyLabel, setPasskeyLabel] = useState<string>('');
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTab>('purchase');
  const [toast, setToast] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Reset admin session state when switching preview boards so the new board's cookie is checked
  useEffect(() => {
    setAuthenticated(false);
    setOverview(null);
    setSessionNotice(null);
    setPasskeyLabel('');
    setGeneratedInvite(null);
    setErrorBanner(null);
    setToast(null);
    setConfirmLockNumbers(false);
    setConfirmResetBoard(false);
  }, [boardSlug]);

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
    orgName: '',
    orgSubtitle: '',
    orgShortMark: '',
    fundraiserNote: '',
    customPickEnabled: false,
    customPickLabel: DEFAULT_CUSTOM_PICK_LABEL,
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
      orgName: data.config.orgName,
      orgSubtitle: data.config.orgSubtitle,
      orgShortMark: data.config.orgShortMark,
      fundraiserNote: data.config.fundraiserNote,
      customPickEnabled: data.config.customPickEnabled,
      customPickLabel: data.config.customPickLabel,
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
      const res = await fetch(apiUrl('/api/admin/overview', boardSlug), {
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
  }, [boardSlug, syncDraftsFromOverview]);

  useEffect(() => {
    if (authenticated) {
      void fetchOverview();
    }
  }, [authenticated, fetchOverview]);

  useEffect(() => {
    if (overview?.config.orgName) {
      document.title = `${overview.config.orgName} Admin · Super Bowl Squares`;
    }
  }, [overview?.config.orgName]);

  const handleAuthenticated = useCallback((label: string) => {
    setSessionNotice(null);
    setPasskeyLabel(label);
    setAuthenticated(true);
  }, []);

  async function handleLogout() {
    try {
      await fetch(apiUrl('/api/auth/logout', boardSlug), {
        method: 'POST',
        credentials: 'include',
        headers: getBoardHeaders(boardSlug),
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
      const res = await fetch(apiUrl('/api/admin/scores', boardSlug), {
        method: 'PUT',
        credentials: 'include',
        headers: getBoardHeaders(boardSlug, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ quarters }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update scores.');
      setOverview(data.overview as AdminOverviewResponse);
      syncDraftsFromOverview(data.overview as AdminOverviewResponse);
      showToast('Shared quarter scores updated and winners recalculated across all boards.');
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
      const res = await fetch(apiUrl('/api/admin/numbers/randomize', boardSlug), {
        method: 'POST',
        credentials: 'include',
        headers: getBoardHeaders(boardSlug),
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
      const res = await fetch(apiUrl('/api/admin/settings', boardSlug), {
        method: 'PUT',
        credentials: 'include',
        headers: getBoardHeaders(boardSlug, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          orgName: settingsDraft.orgName,
          orgSubtitle: settingsDraft.orgSubtitle,
          orgShortMark: settingsDraft.orgShortMark,
          fundraiserNote: settingsDraft.fundraiserNote,
          customPickEnabled: settingsDraft.customPickEnabled,
          customPickLabel: settingsDraft.customPickLabel,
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
      showToast('Board branding, pricing, pick mode, and Venmo details saved.');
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
      setErrorBanner('Enter a name for the co-organizer passkey.');
      return;
    }
    setCreatingInvite(true);
    setErrorBanner(null);
    setCopiedInviteUrl(false);

    try {
      const res = await fetch(apiUrl('/api/admin/passkeys/invites', boardSlug), {
        method: 'POST',
        credentials: 'include',
        headers: getBoardHeaders(boardSlug, { 'Content-Type': 'application/json' }),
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
      const res = await fetch(
        apiUrl(`/api/admin/passkeys/invites/${encodeURIComponent(id)}`, boardSlug),
        {
          method: 'DELETE',
          credentials: 'include',
          headers: getBoardHeaders(boardSlug),
        }
      );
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
      const res = await fetch(apiUrl(`/api/admin/passkeys/${encodeURIComponent(id)}`, boardSlug), {
        method: 'DELETE',
        credentials: 'include',
        headers: getBoardHeaders(boardSlug),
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
      const res = await fetch(apiUrl('/api/admin/board/reset', boardSlug), {
        method: 'POST',
        credentials: 'include',
        headers: getBoardHeaders(boardSlug),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not reset board.');
      setOverview(data.overview as AdminOverviewResponse);
      syncDraftsFromOverview(data.overview as AdminOverviewResponse);
      setConfirmResetBoard(false);
      showToast(
        `${data.overview.config.orgName} board cleared to 0/100 open squares and axis numbers unlocked.`
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to reset board.');
    } finally {
      setResettingBoard(false);
    }
  }

  const showCustomPickFilter = Boolean(
    overview && (overview.config.customPickEnabled || overview.stats.americaModeSquaresSold > 0)
  );
  const effectiveTxModeFilter =
    txModeFilter === 'america_mode' && !showCustomPickFilter ? 'all' : txModeFilter;

  const filteredTransactions = useMemo(() => {
    if (!overview) return [];
    const q = txSearch.trim().toLowerCase();
    return overview.transactions.filter((tx) => {
      if (effectiveTxModeFilter !== 'all' && tx.purchaseMode !== effectiveTxModeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        tx.supporterName.toLowerCase().includes(q) ||
        tx.supporterContact.toLowerCase().includes(q) ||
        tx.notes.toLowerCase().includes(q) ||
        tx.paymentMethod.toLowerCase().includes(q)
      );
    });
  }, [overview, txSearch, effectiveTxModeFilter]);

  const pctTotal =
    (Number(settingsDraft.q1Pct) || 0) +
    (Number(settingsDraft.q2Pct) || 0) +
    (Number(settingsDraft.q3Pct) || 0) +
    (Number(settingsDraft.q4Pct) || 0);

  if (inviteToken || !authenticated) {
    return (
      <AdminPasskeyGate
        boardSlug={boardSlug}
        onSelectPreviewBoard={onSelectPreviewBoard}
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
            {overview?.config.orgName ? `${overview.config.orgName} Admin` : 'Organizer Admin'}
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
            {/* Context Line (+ Preview-Only Subdomain Switcher) */}
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted">
              <span>
                Signed in as <strong className="text-ink">{passkeyLabel}</strong> (stays logged in for 30 days) ·{' '}
                {overview.config.teamAName} vs. {overview.config.teamBName}
              </span>

              <div className="flex flex-wrap items-center gap-3">
                {overview.previewBoards && overview.previewBoards.length > 1 && (
                  <div
                    role="group"
                    aria-label="Switch team admin preview"
                    className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-surface border border-hairline"
                  >
                    {overview.previewBoards.map((org) => {
                      const isActive = org.id === overview.config.orgId;
                      return (
                        <button
                          key={org.id}
                          type="button"
                          onClick={() => onSelectPreviewBoard(org.subdomain)}
                          aria-pressed={isActive}
                          className={`min-h-[30px] px-2.5 py-0.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            isActive
                              ? 'bg-field-800 dark:bg-field-700 text-white'
                              : 'text-ink-muted hover:text-ink'
                          }`}
                        >
                          {org.name}
                        </button>
                      );
                    })}
                  </div>
                )}

                <span className="font-mono tabular-nums">
                  {overview.config.numbersLocked
                    ? 'Axis numbers locked'
                    : countRevealedAxisNumbers(overview.config.colNumbers) > 0 ||
                        countRevealedAxisNumbers(overview.config.rowNumbers) > 0
                      ? `${countRevealedAxisNumbers(overview.config.colNumbers)}/10 cols · ${countRevealedAxisNumbers(overview.config.rowNumbers)}/10 rows revealed`
                      : 'Axis numbers unlocked'}
                </span>
              </div>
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
                <div className="text-xs text-ink-muted">{overview.config.orgName} Organizer Profit</div>
                <div className="font-mono text-2xl sm:text-3xl font-bold text-gold-600 dark:text-gold-400 tabular-nums mt-1">
                  {formatExactDollars(overview.stats.organizerNetCents)}
                </div>
                <div className="text-xs text-ink-muted mt-1">
                  {overview.config.customPickEnabled || overview.stats.americaModeSquaresSold > 0
                    ? `Regular split + 100% ${overview.config.customPickLabel}`
                    : `${100 - overview.config.potSplitPercent}% of squares + extra donations`}
                </div>
              </div>

              <div className="rounded-xl bg-surface border border-hairline p-4">
                <div className="text-xs text-ink-muted">Squares Sold</div>
                <div className="font-mono text-2xl sm:text-3xl font-bold text-ink tabular-nums mt-1">
                  {overview.stats.squaresSold}
                  <span className="text-base font-normal text-ink-muted">/100</span>
                </div>
                <div className="text-xs text-ink-muted mt-1">
                  {overview.config.customPickEnabled || overview.stats.americaModeSquaresSold > 0
                    ? `${overview.stats.standardSquaresSold} random · ${overview.stats.americaModeSquaresSold} ${overview.config.customPickLabel}`
                    : `${overview.stats.squaresRemaining} open remaining`}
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
                  { id: 'settings', label: 'Settings & Passkeys' },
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
                boardSlug={boardSlug}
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
                      Update Shared Quarter Scores
                    </h2>
                    <p className="text-xs sm:text-sm text-ink-muted mt-0.5">
                      Scores sync across all team boards sharing this database. Enter cumulative scores as each quarter finishes—winners recalculate automatically.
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
                            {overview.config.orgName} 0–9 Numbers
                          </h2>
                          <span className="font-mono text-xs font-semibold text-field-800 dark:text-field-300 inline-flex items-center gap-1">
                            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{overview.config.numbersLocked ? 'Locked' : 'Unlocked'}</span>
                          </span>
                        </div>

                        <p className="text-xs sm:text-sm text-ink-muted mt-4 leading-relaxed">
                          {hasPinned
                            ? `${pinnedCols} ${overview.config.teamAName} and ${pinnedRows} ${overview.config.teamBName} digit(s) already revealed by ${overview.config.customPickLabel} will stay pinned in place. Locking cryptographically shuffles the remaining unused 0–9 digits into the ? slots for ${overview.config.orgName}.`
                            : overview.config.customPickEnabled
                              ? `Once squares are filled (or right before kickoff), draw and permanently lock random 0–9 digits for ${overview.config.orgName}. Any ${overview.config.customPickLabel} digits revealed beforehand stay pinned in place.`
                              : `Once squares are filled (or right before kickoff), draw and permanently lock random 0–9 digits for ${overview.config.orgName}. These axis numbers are independent of any other team board.`}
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
                            Axis numbers are permanently locked for {overview.config.orgName}. Quarter winners now highlight automatically on the public grid.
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
                              Confirm lock?{' '}
                              {hasPinned
                                ? `Revealed ${overview.config.customPickLabel} digits stay fixed and all remaining ? slots will be filled permanently.`
                                : 'Once drawn, all 0–9 numbers are visible to everyone and cannot be reshuffled unless you reset this board.'}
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
                      Complete audit trail of recorded donations, assigned squares, and fundraiser splits for {overview.config.orgName}.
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

                    {showCustomPickFilter && (
                      <select
                        value={effectiveTxModeFilter}
                        onChange={(e) =>
                          setTxModeFilter(e.target.value as 'all' | 'standard' | 'america_mode')
                        }
                        aria-label="Filter transactions by mode"
                        className="h-10 px-3 rounded-lg border border-hairline bg-surface text-xs sm:text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                      >
                        <option value="all">All Modes</option>
                        <option value="standard">Standard Random</option>
                        <option value="america_mode">{overview.config.customPickLabel}</option>
                      </select>
                    )}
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
                          <th className="py-3 pl-3 pr-5 text-right">{overview.config.orgName}</th>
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
                                  ? overview.config.customPickLabel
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

            {/* TAB 4: Branding, Custom Pick Mode, Pricing, Venmo, Passkey Invites & Board Reset */}
            {activeTab === 'settings' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleSaveSettings}
                  className="lg:col-span-7 rounded-xl bg-surface border border-hairline p-5 sm:p-6 space-y-6"
                >
                  <div className="pb-4 border-b border-hairline">
                    <h2 className="font-display text-2xl font-bold text-ink">
                      Board Settings &amp; Pricing
                    </h2>
                    <p className="text-xs sm:text-sm text-ink-muted mt-0.5">
                      Customize branding, pricing, score-digit pick mode, contacts, and Venmo details for{' '}
                      <strong className="text-ink">{overview.config.orgName}</strong> (subdomain{' '}
                      <span className="font-mono text-ink">{overview.config.orgSubdomain}</span>).
                    </p>
                  </div>

                  {/* Organization Branding */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-semibold text-ink-muted uppercase tracking-wider">
                      Team Branding (This Board Only)
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-6 gap-3.5">
                      <div className="sm:col-span-4">
                        <label className="block text-xs font-medium text-ink-muted mb-1">
                          Team / Organization Name
                        </label>
                        <input
                          type="text"
                          value={settingsDraft.orgName}
                          maxLength={50}
                          onChange={(e) =>
                            setSettingsDraft((s) => ({ ...s, orgName: e.target.value }))
                          }
                          className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-ink-muted mb-1">
                          Crest Letters (1–3)
                        </label>
                        <input
                          type="text"
                          value={settingsDraft.orgShortMark}
                          maxLength={3}
                          onChange={(e) =>
                            setSettingsDraft((s) => ({
                              ...s,
                              orgShortMark: e.target.value.toUpperCase(),
                            }))
                          }
                          placeholder="HS"
                          className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface font-mono text-sm uppercase text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-xs font-medium text-ink-muted mb-1">
                          Fundraiser Subtitle
                        </label>
                        <input
                          type="text"
                          value={settingsDraft.orgSubtitle}
                          maxLength={90}
                          onChange={(e) =>
                            setSettingsDraft((s) => ({ ...s, orgSubtitle: e.target.value }))
                          }
                          className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-xs font-medium text-ink-muted mb-1">
                          Fundraiser Cause Note
                        </label>
                        <input
                          type="text"
                          value={settingsDraft.fundraiserNote}
                          maxLength={90}
                          onChange={(e) =>
                            setSettingsDraft((s) => ({ ...s, fundraiserNote: e.target.value }))
                          }
                          placeholder="Gear, travel & tournament fees"
                          className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Custom Score-Digit Pick Mode Toggle */}
                  <div className="rounded-xl border border-hairline bg-chalk/60 p-4 space-y-4">
                    <label className="flex items-start gap-3 cursor-pointer min-h-[44px]">
                      <input
                        type="checkbox"
                        checked={settingsDraft.customPickEnabled}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({
                            ...s,
                            customPickEnabled: e.target.checked,
                          }))
                        }
                        className="mt-1 w-5 h-5 accent-field-800 dark:accent-gold-400 shrink-0 cursor-pointer"
                      />
                      <div>
                        <div className="text-sm font-semibold text-ink">
                          Enable Custom Score-Digit Picks
                        </div>
                        <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                          Allow supporters to pay a higher price to pick their exact last-digit score pairing (e.g. _4 / _7) and reveal those digits early on the grid. 100% of those proceeds support {settingsDraft.orgName || overview.config.orgName}.
                        </p>
                      </div>
                    </label>

                    {settingsDraft.customPickEnabled && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-3 border-t border-hairline">
                        <div>
                          <label className="block text-xs font-medium text-ink-muted mb-1">
                            Feature Display Name
                          </label>
                          <input
                            type="text"
                            value={settingsDraft.customPickLabel}
                            maxLength={40}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({
                                ...s,
                                customPickLabel: e.target.value,
                              }))
                            }
                            placeholder={DEFAULT_CUSTOM_PICK_LABEL}
                            className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-ink-muted mb-1">
                            {settingsDraft.customPickLabel.trim() || DEFAULT_CUSTOM_PICK_LABEL} Price ($)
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
                      </div>
                    )}
                  </div>

                  {/* Shared Game Matchup */}
                  <div className="space-y-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-xs font-semibold text-ink-muted uppercase tracking-wider">
                        Shared Game Matchup
                      </h3>
                      <span className="text-[11px] text-ink-muted">
                        Applies to all team boards
                      </span>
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
                    </div>
                  </div>

                  {/* Pricing, Venmo & Contacts */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-semibold text-ink-muted uppercase tracking-wider">
                      Pricing, Venmo &amp; Contacts
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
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

                      <div>
                        <label className="block text-xs font-medium text-ink-muted mb-1">
                          Venmo URL (Generates Live QR Code)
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
                        {overview.config.orgName} Passkeys
                      </h2>
                      <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                        Passkeys here only unlock the <strong className="text-ink">{overview.config.orgName}</strong> admin console. Create a one-tap invite link for each co-organizer.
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
                        Co-Organizer Name for Invite Link
                      </label>
                      <input
                        id="invite-passkey-name"
                        type="text"
                        value={newInviteName}
                        onChange={(e) => setNewInviteName(e.target.value)}
                        placeholder="e.g. Co-Organizer Name"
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
                          Text or email this link to {generatedInvite.label}. They just tap it and click &ldquo;Create My Passkey.&rdquo; Works once and expires in 7 days.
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
                      Reset {overview.config.orgName} Board
                    </h3>
                    <p className="text-xs text-ink-muted leading-relaxed">
                      Clear all squares, supporters, transactions, and 0–9 axis numbers for <strong className="text-ink">{overview.config.orgName}</strong> to start fresh at 0/100. Shared quarter scores, your pricing, passkeys, and other team boards stay untouched.
                    </p>
                    {!confirmResetBoard ? (
                      <button
                        type="button"
                        onClick={() => setConfirmResetBoard(true)}
                        className="min-h-[42px] px-4 py-2 rounded-lg border border-red-200 dark:border-red-800/60 text-red-800 dark:text-red-300 text-xs font-semibold hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors inline-flex items-center gap-2 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Clear {overview.config.orgName} Data</span>
                      </button>
                    ) : (
                      <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/60 p-3.5 space-y-2.5">
                        <p className="text-xs font-medium text-red-900 dark:text-red-200">
                          Permanently wipe all squares and transactions for {overview.config.orgName}?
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
