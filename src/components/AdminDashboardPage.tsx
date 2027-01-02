import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AdminOverviewResponse, PayoutMode, QuarterKey } from '../shared/types.ts';
import {
  DEFAULT_CUSTOM_PICK_LABEL,
  DEFAULT_EVENT_DATE,
  DEFAULT_EVENT_NAME,
} from '../shared/orgs.ts';
import { getAdminHeaders } from '../lib/boardClient.ts';
import {
  formatDollars,
  formatExactDollars,
  formatSquareCoord,
  formatTimestamp,
} from '../lib/format.ts';
import { countRevealedAxisNumbers } from '../shared/americaMode.ts';
import { HOTSHOTS_BRAND_ASSETS } from '../lib/orgTheme.ts';
import { AdminPasskeyGate } from './AdminPasskeyGate.tsx';
import { AdminPurchaseForm } from './AdminPurchaseForm.tsx';
import { BoardShareModal } from './BoardShareModal.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ImageDown,
  Link2,
  Lock,
  LogOut,
  Plus,
  RotateCcw,
  Search,
  Shuffle,
  Trash2,
  X,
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
    window.history.replaceState({}, '', '/admin');
    return invite.trim();
  }
  return null;
}

function sanitizeIntegerInput(raw: string, maxLen = 3): string {
  return raw.replace(/[^0-9]/g, '').slice(0, maxLen);
}

function sanitizeDecimalInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const dotIdx = cleaned.indexOf('.');
  if (dotIdx === -1) return cleaned;
  return `${cleaned.slice(0, dotIdx + 1)}${cleaned.slice(dotIdx + 1).replace(/\./g, '').slice(0, 2)}`;
}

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
  const [shareModalOpen, setShareModalOpen] = useState(false);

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

  // Settings form state
  const [settingsDraft, setSettingsDraft] = useState({
    orgName: '',
    orgSubtitle: '',
    orgShortMark: '',
    fundraiserNote: '',
    eventName: DEFAULT_EVENT_NAME,
    eventDate: DEFAULT_EVENT_DATE,
    payoutMode: 'fixed' as PayoutMode,
    fixedQ1Dollars: '150',
    fixedQ2Dollars: '150',
    fixedQ3Dollars: '150',
    fixedQ4Dollars: '300',
    customPickEnabled: false,
    customPickLabel: DEFAULT_CUSTOM_PICK_LABEL,
    teamAName: '',
    teamBName: '',
    squarePriceDollars: '20',
    americaModePriceDollars: '100',
    potSplitPercent: '10',
    venmoHandle: '',
    venmoUrl: '',
    organizers: ['Mikey', 'Ivory', 'Josh'] as string[],
    q1Pct: '20',
    q2Pct: '20',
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
      eventName: data.config.eventName,
      eventDate: data.config.eventDate,
      payoutMode: data.config.payoutMode,
      fixedQ1Dollars: String(data.config.fixedQ1Cents / 100),
      fixedQ2Dollars: String(data.config.fixedQ2Cents / 100),
      fixedQ3Dollars: String(data.config.fixedQ3Cents / 100),
      fixedQ4Dollars: String(data.config.fixedQ4Cents / 100),
      customPickEnabled: data.config.customPickEnabled,
      customPickLabel: data.config.customPickLabel,
      teamAName: data.config.teamAName,
      teamBName: data.config.teamBName,
      squarePriceDollars: String(data.config.squarePriceCents / 100),
      americaModePriceDollars: String(data.config.americaModePriceCents / 100),
      potSplitPercent: String(data.config.potSplitPercent),
      venmoHandle: data.config.venmoHandle,
      venmoUrl: data.config.venmoUrl,
      organizers: data.config.organizers.length > 0 ? [...data.config.organizers] : [''],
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
          'Your session expired or cookies were not retained. Please sign in with your passkey again.'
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
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: getAdminHeaders(),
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
        headers: getAdminHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ quarters }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update scores.');
      setOverview(data.overview as AdminOverviewResponse);
      syncDraftsFromOverview(data.overview as AdminOverviewResponse);
      showToast('Quarter scores updated.');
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
        headers: getAdminHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not lock axis numbers.');
      setOverview(data.overview as AdminOverviewResponse);
      setConfirmLockNumbers(false);
      showToast('0–9 axis numbers drawn and locked.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to lock numbers.');
    } finally {
      setLockingNumbers(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    const cleanedOrganizers = settingsDraft.organizers.map((o) => o.trim()).filter(Boolean);
    if (cleanedOrganizers.length === 0) {
      setErrorBanner('Add at least one organizer name.');
      return;
    }
    setSavingSettings(true);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        credentials: 'include',
        headers: getAdminHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          orgName: settingsDraft.orgName,
          orgSubtitle: settingsDraft.orgSubtitle,
          orgShortMark: settingsDraft.orgShortMark,
          fundraiserNote: settingsDraft.fundraiserNote,
          eventName: settingsDraft.eventName,
          eventDate: settingsDraft.eventDate,
          payoutMode: settingsDraft.payoutMode,
          fixedQ1Dollars: Number(settingsDraft.fixedQ1Dollars),
          fixedQ2Dollars: Number(settingsDraft.fixedQ2Dollars),
          fixedQ3Dollars: Number(settingsDraft.fixedQ3Dollars),
          fixedQ4Dollars: Number(settingsDraft.fixedQ4Dollars),
          customPickEnabled: settingsDraft.customPickEnabled,
          customPickLabel: settingsDraft.customPickLabel,
          teamAName: settingsDraft.teamAName,
          teamBName: settingsDraft.teamBName,
          squarePriceDollars: Number(settingsDraft.squarePriceDollars),
          americaModePriceDollars: Number(settingsDraft.americaModePriceDollars),
          potSplitPercent: Number(settingsDraft.potSplitPercent),
          venmoHandle: settingsDraft.venmoHandle,
          venmoUrl: settingsDraft.venmoUrl,
          organizers: cleanedOrganizers,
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
      showToast('Board settings saved.');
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
      const res = await fetch('/api/admin/passkeys/invites', {
        method: 'POST',
        credentials: 'include',
        headers: getAdminHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ label: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create invite link.');

      setOverview(data.overview as AdminOverviewResponse);
      setGeneratedInvite({ label: data.label as string, url: data.inviteUrl as string });
      setNewInviteName('');
      showToast(`Created passkey invite link for ${data.label}.`);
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
        headers: getAdminHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not revoke invite link.');
      setOverview(data.overview as AdminOverviewResponse);
      showToast('Invite link revoked.');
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
        headers: getAdminHeaders(),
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
        headers: getAdminHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not reset board.');
      setOverview(data.overview as AdminOverviewResponse);
      syncDraftsFromOverview(data.overview as AdminOverviewResponse);
      setConfirmResetBoard(false);
      showToast(`${data.overview.config.orgName} board reset to 0/100 open squares.`);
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
      if (!q) return true;
      return (
        tx.supporterName.toLowerCase().includes(q) ||
        tx.supporterContact.toLowerCase().includes(q) ||
        tx.notes.toLowerCase().includes(q) ||
        tx.paymentMethod.toLowerCase().includes(q)
      );
    });
  }, [overview, txSearch]);

  const pctTotal =
    (Number(settingsDraft.q1Pct) || 0) +
    (Number(settingsDraft.q2Pct) || 0) +
    (Number(settingsDraft.q3Pct) || 0) +
    (Number(settingsDraft.q4Pct) || 0);

  const fixedPayoutTotalCents =
    Math.round((Number(settingsDraft.fixedQ1Dollars) || 0) * 100) +
    Math.round((Number(settingsDraft.fixedQ2Dollars) || 0) * 100) +
    Math.round((Number(settingsDraft.fixedQ3Dollars) || 0) * 100) +
    Math.round((Number(settingsDraft.fixedQ4Dollars) || 0) * 100);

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
      {/* Compact Admin Top Bar */}
      <header className="sticky top-0 z-30 bg-field-900 dark:bg-field-950 text-white border-b border-field-950 dark:border-hairline">
        <div className="h-[3px] w-full hotshots-sunset-rule" aria-hidden="true" />
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-12 sm:h-14 flex items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 font-display text-lg sm:text-2xl font-bold tracking-tight whitespace-nowrap shrink-0">
            <img
              src={HOTSHOTS_BRAND_ASSETS.orbitSunsetCream}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="w-7 h-7 object-contain shrink-0"
            />
            <span>{overview?.config.orgName ? `${overview.config.orgName} Admin` : 'Admin'}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onNavigateHome}
              className="text-xs sm:text-sm font-medium text-white/85 hover:text-white transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer min-h-[38px] px-1.5"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Board</span>
            </button>

            <ThemeToggle variant="headerDark" />

            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label="Sign Out"
              className="min-h-[38px] px-2.5 sm:px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-3 sm:py-6 space-y-4">
        {toast && (
          <div
            role="status"
            className="rounded-xl bg-field-50 dark:bg-field-900/45 border border-field-800/25 dark:border-field-600/45 px-3.5 py-2.5 text-xs sm:text-sm text-field-900 dark:text-field-300 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-field-800 dark:text-field-300 shrink-0" aria-hidden="true" />
            <span>{toast}</span>
          </div>
        )}
        {errorBanner && (
          <div
            role="alert"
            className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/60 px-3.5 py-2.5 text-xs sm:text-sm text-red-900 dark:text-red-200"
          >
            {errorBanner}
          </div>
        )}

        {loading && !overview ? (
          <div className="space-y-3" aria-busy="true">
            <div className="h-14 rounded-xl bg-surface border border-hairline animate-pulse" />
            <div className="h-64 rounded-xl bg-surface border border-hairline animate-pulse" />
          </div>
        ) : overview ? (
          <>
            {/* Compact Context Line + Share Board Image Action */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted px-0.5">
              <span>
                <strong className="text-ink">{passkeyLabel}</strong> · {overview.config.teamAName} vs.{' '}
                {overview.config.teamBName}
              </span>
              <button
                type="button"
                onClick={() => setShareModalOpen(true)}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-field-800 hover:bg-field-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors shadow-xs"
              >
                <ImageDown className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Share Board Image</span>
              </button>
            </div>

            {/* Compact Single-Row 4-Metric Financial Strip */}
            <section
              aria-label="Fundraiser Financials"
              className="grid grid-cols-4 gap-px bg-hairline rounded-xl overflow-hidden border border-hairline"
            >
              <div className="bg-surface px-2.5 py-2 sm:px-4 sm:py-2.5">
                <div className="text-[11px] text-ink-muted truncate">Raised</div>
                <div className="font-mono text-sm sm:text-xl font-bold text-ink tabular-nums mt-0.5">
                  {formatDollars(overview.stats.totalCollectedCents)}
                </div>
              </div>

              <div className="bg-surface px-2.5 py-2 sm:px-4 sm:py-2.5">
                <div className="text-[11px] text-ink-muted truncate">
                  {overview.config.payoutMode === 'fixed'
                    ? 'Payouts'
                    : `Prize Pool (${overview.config.potSplitPercent}%)`}
                </div>
                <div className="font-mono text-sm sm:text-xl font-bold text-field-800 dark:text-field-300 tabular-nums mt-0.5">
                  {formatDollars(overview.stats.prizePotCents)}
                </div>
              </div>

              <div className="bg-surface px-2.5 py-2 sm:px-4 sm:py-2.5">
                <div className="text-[11px] text-ink-muted truncate">
                  {overview.config.payoutMode === 'fixed'
                    ? `${overview.config.orgName} Net`
                    : `${overview.config.orgName} (${100 - overview.config.potSplitPercent}%)`}
                </div>
                <div className="font-mono text-sm sm:text-xl font-bold text-gold-600 dark:text-gold-400 tabular-nums mt-0.5">
                  {formatDollars(overview.stats.organizerNetCents)}
                </div>
              </div>

              <div className="bg-surface px-2.5 py-2 sm:px-4 sm:py-2.5">
                <div className="text-[11px] text-ink-muted truncate">Claimed</div>
                <div className="font-mono text-sm sm:text-xl font-bold text-ink tabular-nums mt-0.5">
                  {overview.stats.squaresSold}
                  <span className="text-xs font-normal text-ink-muted">/100</span>
                </div>
              </div>
            </section>

            {/* 4-Column Fit-On-Screen Mobile Tabs */}
            <div
              role="tablist"
              aria-label="Organizer sections"
              className="grid grid-cols-4 sm:inline-flex gap-1 p-1 rounded-xl bg-surface border border-hairline"
            >
              {(
                [
                  { id: 'purchase', label: 'Record' },
                  { id: 'scores', label: 'Scores' },
                  { id: 'transactions', label: 'History' },
                  { id: 'settings', label: 'Setup' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[40px] px-2 sm:px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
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
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <form
                  onSubmit={handleSaveScores}
                  className="lg:col-span-7 rounded-xl bg-surface border border-hairline p-4 sm:p-5 space-y-4"
                >
                  <div className="pb-3 border-b border-hairline">
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-ink">
                      Quarter Scores
                    </h2>
                    <p className="text-xs text-ink-muted mt-0.5">
                      Quarter winners recalculate automatically when scores are saved.
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    {overview.quarters.map((q) => {
                      const draft = scoreDraft[q.quarter];
                      return (
                        <div
                          key={q.quarter}
                          className="rounded-lg border border-hairline bg-chalk/40 p-3 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-ink">
                              {q.label}{' '}
                              <span className="font-mono text-ink-muted font-normal tabular-nums">
                                ({formatDollars(q.prizeCents)})
                              </span>
                            </span>
                            <label className="inline-flex items-center gap-1.5 font-medium text-ink cursor-pointer">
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

                          <div className="grid grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-[11px] text-ink-muted mb-1 truncate">
                                {overview.config.teamAName}
                              </label>
                              <input
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                value={draft.teamAScore}
                                onChange={(e) =>
                                  setScoreDraft((prev) => ({
                                    ...prev,
                                    [q.quarter]: {
                                      ...prev[q.quarter],
                                      teamAScore: sanitizeIntegerInput(e.target.value, 3),
                                    },
                                  }))
                                }
                                placeholder="—"
                                className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface font-mono text-base sm:text-sm text-ink tabular-nums focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-ink-muted mb-1 truncate">
                                {overview.config.teamBName}
                              </label>
                              <input
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                value={draft.teamBScore}
                                onChange={(e) =>
                                  setScoreDraft((prev) => ({
                                    ...prev,
                                    [q.quarter]: {
                                      ...prev[q.quarter],
                                      teamBScore: sanitizeIntegerInput(e.target.value, 3),
                                    },
                                  }))
                                }
                                placeholder="—"
                                className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface font-mono text-base sm:text-sm text-ink tabular-nums focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                              />
                            </div>
                          </div>

                          {q.winningSquare?.supporterName && (
                            <div className="text-xs text-field-800 dark:text-field-300 font-semibold">
                              Winner: {q.winningSquare.supporterName}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="submit"
                    disabled={savingScores}
                    className="w-full sm:w-auto min-h-[46px] px-5 py-2.5 rounded-lg bg-field-800 dark:bg-field-700 text-white text-sm font-semibold hover:bg-field-700 dark:hover:bg-field-600 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {savingScores ? 'Saving…' : 'Save Scores'}
                  </button>
                </form>

                {/* Randomize & Lock 0–9 Numbers Card */}
                {(() => {
                  const pinnedCols = countRevealedAxisNumbers(overview.config.colNumbers);
                  const pinnedRows = countRevealedAxisNumbers(overview.config.rowNumbers);
                  const hasPinned = !overview.config.numbersLocked && (pinnedCols > 0 || pinnedRows > 0);
                  return (
                    <div className="lg:col-span-5 rounded-xl bg-surface border border-hairline p-4 sm:p-5 flex flex-col justify-between space-y-4">
                      <div>
                        <div className="flex items-center justify-between gap-2 pb-3 border-b border-hairline">
                          <h2 className="font-display text-xl sm:text-2xl font-bold text-ink">
                            {overview.config.orgName} 0–9 Numbers
                          </h2>
                          <span className="font-mono text-xs font-semibold text-field-800 dark:text-field-300 inline-flex items-center gap-1">
                            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{overview.config.numbersLocked ? 'Locked' : 'Unlocked'}</span>
                          </span>
                        </div>

                        <div className="mt-3.5 space-y-3">
                          <div>
                            <div className="text-xs font-semibold text-ink mb-1">
                              {overview.config.teamAName} (Columns)
                            </div>
                            <div className="grid grid-cols-10 gap-1">
                              {Array.from({ length: 10 }, (_, idx) => {
                                const digit = overview.config.colNumbers?.[idx] ?? null;
                                const isPreLockPinned = !overview.config.numbersLocked && digit !== null;
                                return (
                                  <div
                                    key={`a-num-${idx}`}
                                    className={`h-8 rounded-md border flex items-center justify-center font-mono text-xs font-bold tabular-nums ${
                                      isPreLockPinned
                                        ? 'border-gold-500/60 bg-gold-100 dark:bg-pick-surface-strong text-gold-600 dark:text-gold-300'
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
                            <div className="text-xs font-semibold text-ink mb-1">
                              {overview.config.teamBName} (Rows)
                            </div>
                            <div className="grid grid-cols-10 gap-1">
                              {Array.from({ length: 10 }, (_, idx) => {
                                const digit = overview.config.rowNumbers?.[idx] ?? null;
                                const isPreLockPinned = !overview.config.numbersLocked && digit !== null;
                                return (
                                  <div
                                    key={`b-num-${idx}`}
                                    className={`h-8 rounded-md border flex items-center justify-center font-mono text-xs font-bold tabular-nums ${
                                      isPreLockPinned
                                        ? 'border-gold-500/60 bg-gold-100 dark:bg-pick-surface-strong text-gold-600 dark:text-gold-300'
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

                      <div className="pt-3 border-t border-hairline">
                        {overview.config.numbersLocked ? (
                          <p className="text-xs text-field-800 dark:text-field-300 font-medium">
                            Numbers are locked for this game.
                          </p>
                        ) : !confirmLockNumbers ? (
                          <button
                            type="button"
                            onClick={() => setConfirmLockNumbers(true)}
                            className="w-full min-h-[46px] px-4 py-2 rounded-lg bg-gold-500 text-field-950 text-sm font-bold hover:bg-gold-400 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <Shuffle className="w-4 h-4" aria-hidden="true" />
                            <span>{hasPinned ? 'Draw & Lock Remaining' : 'Draw & Lock 0–9 Numbers'}</span>
                          </button>
                        ) : (
                          <div className="rounded-lg bg-gold-50 dark:bg-pick-surface border border-gold-500 p-3 space-y-2.5">
                            <p className="text-xs text-ink font-medium">
                              Permanently draw and lock 0–9 digits for {overview.config.orgName}?
                            </p>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleRandomizeNumbers()}
                                disabled={lockingNumbers}
                                className="flex-1 min-h-[42px] px-3 py-1.5 rounded-lg bg-field-800 dark:bg-field-700 text-white text-xs font-semibold hover:bg-field-700 dark:hover:bg-field-600 cursor-pointer"
                              >
                                {lockingNumbers ? 'Drawing…' : 'Confirm Lock'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmLockNumbers(false)}
                                className="min-h-[42px] px-3 py-1.5 rounded-lg bg-surface border border-hairline text-xs font-semibold text-ink cursor-pointer"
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
                <div className="p-4 border-b border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-ink">
                    Entries &amp; Donations ({overview.transactions.length})
                  </h2>

                  <div className="relative sm:w-60">
                    <Search
                      className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={txSearch}
                      onChange={(e) => setTxSearch(e.target.value)}
                      placeholder="Search supporter…"
                      className="w-full h-10 pl-9 pr-3 rounded-lg border border-hairline bg-surface text-base sm:text-sm text-ink placeholder:text-ink-muted/65 focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                    />
                  </div>
                </div>

                {filteredTransactions.length === 0 ? (
                  <div className="p-6 text-center text-xs sm:text-sm text-ink-muted">
                    No transactions recorded yet.
                  </div>
                ) : (
                  <div className="divide-y divide-hairline">
                    {filteredTransactions.map((tx) => (
                      <div
                        key={tx.id}
                        className="px-4 py-3 flex items-start justify-between gap-3 text-xs sm:text-sm hover:bg-chalk/40"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-ink truncate">
                            {tx.supporterName}
                          </div>
                          <div className="text-[11px] text-ink-muted mt-0.5">
                            <span
                              className={
                                tx.purchaseMode === 'america_mode'
                                  ? 'text-gold-600 dark:text-gold-400 font-semibold'
                                  : 'text-field-800 dark:text-field-300 font-semibold'
                              }
                            >
                              {tx.purchaseMode === 'america_mode'
                                ? overview.config.customPickLabel
                                : `${tx.squareCount} sq`}
                            </span>
                            {' · '}
                            {tx.paymentMethod}
                            {' · '}
                            <span className="font-mono tabular-nums">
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
                            </span>
                          </div>
                          {tx.notes && (
                            <div className="text-[11px] text-ink-muted/80 italic mt-0.5">
                              {tx.notes}
                            </div>
                          )}
                        </div>

                        <div className="text-right shrink-0">
                          <div
                            className={`font-mono font-bold tabular-nums ${
                              tx.amountPaidCents === 0
                                ? 'text-field-800 dark:text-field-300'
                                : 'text-ink'
                            }`}
                          >
                            {tx.amountPaidCents === 0 ? 'Free' : formatExactDollars(tx.amountPaidCents)}
                          </div>
                          <div className="font-mono text-[10px] text-ink-muted tabular-nums">
                            {formatTimestamp(tx.createdAt)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: Setup (Passkeys & Essentials upfront; Advanced Customization tucked cleanly) */}
            {activeTab === 'settings' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Left: Essential Pricing, Venmo, Contacts + Collapsible Advanced */}
                <form
                  onSubmit={handleSaveSettings}
                  className="lg:col-span-7 rounded-xl bg-surface border border-hairline p-4 sm:p-5 space-y-4"
                >
                  <div className="pb-3 border-b border-hairline">
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-ink">
                      Board Setup
                    </h2>
                  </div>

                  {/* Payout Structure: Fixed Dollar vs. Percentage of Pot */}
                  <div className="rounded-xl border border-hairline bg-chalk/50 p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink">Payout Structure</span>
                      <span className="font-mono text-xs font-semibold text-field-800 dark:text-field-300 tabular-nums">
                        {settingsDraft.payoutMode === 'fixed'
                          ? `Total: ${formatDollars(fixedPayoutTotalCents)}`
                          : `${Math.max(0, Math.min(100, Number(settingsDraft.potSplitPercent) || 0))}% of pot`}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-surface border border-hairline">
                      {(
                        [
                          ['fixed', 'Fixed Dollars'],
                          ['percentage', 'Percentage'],
                        ] as const
                      ).map(([mode, label]) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setSettingsDraft((s) => ({ ...s, payoutMode: mode }))}
                          aria-pressed={settingsDraft.payoutMode === mode}
                          className={`min-h-[38px] px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                            settingsDraft.payoutMode === mode
                              ? 'bg-field-800 dark:bg-field-700 text-white'
                              : 'text-ink-muted hover:text-ink'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {settingsDraft.payoutMode === 'fixed' ? (
                      <div className="grid grid-cols-4 gap-2">
                        {(
                          [
                            ['fixedQ1Dollars', 'Q1 ($)'],
                            ['fixedQ2Dollars', 'Half ($)'],
                            ['fixedQ3Dollars', 'Q3 ($)'],
                            ['fixedQ4Dollars', 'Final ($)'],
                          ] as const
                        ).map(([field, label]) => (
                          <div key={field}>
                            <label className="block text-[11px] text-ink-muted mb-1">
                              {label}
                            </label>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={settingsDraft[field]}
                              onChange={(e) =>
                                setSettingsDraft((s) => ({
                                  ...s,
                                  [field]: sanitizeDecimalInput(e.target.value),
                                }))
                              }
                              className="w-full h-10 px-2 rounded-lg border border-hairline bg-surface font-mono text-base sm:text-sm text-ink tabular-nums focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                            />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div>
                          <label className="block text-xs font-medium text-ink-muted mb-1">
                            Prize Pool (% of total raised)
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            value={settingsDraft.potSplitPercent}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({
                                ...s,
                                potSplitPercent: sanitizeIntegerInput(e.target.value, 3),
                              }))
                            }
                            className="w-full h-10 px-3 rounded-lg border border-hairline bg-surface font-mono text-base sm:text-sm text-ink tabular-nums focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                          />
                          <p className="text-[11px] text-ink-muted mt-1">
                            {(() => {
                              const pct = Math.max(0, Math.min(100, Number(settingsDraft.potSplitPercent) || 0));
                              return `Prizes: ${pct}% · ${overview.config.orgName}: ${100 - pct}%`;
                            })()}
                          </p>
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-xs font-medium text-ink-muted">
                              Quarter Split (%)
                            </span>
                            <span
                              className={`font-mono text-xs font-semibold tabular-nums ${
                                pctTotal === 100
                                  ? 'text-field-800 dark:text-field-300'
                                  : 'text-red-700 dark:text-red-300'
                              }`}
                            >
                              {pctTotal}% {pctTotal !== 100 ? '(must be 100%)' : ''}
                            </span>
                          </div>
                          <div className="grid grid-cols-4 gap-2">
                            {(
                              [
                                ['q1Pct', 'Q1'],
                                ['q2Pct', 'Half'],
                                ['q3Pct', 'Q3'],
                                ['q4Pct', 'Final'],
                              ] as const
                            ).map(([field, label]) => (
                              <div key={field}>
                                <label className="block text-[11px] text-ink-muted mb-1">
                                  {label}
                                </label>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  pattern="[0-9]*"
                                  value={settingsDraft[field]}
                                  onChange={(e) =>
                                    setSettingsDraft((s) => ({
                                      ...s,
                                      [field]: sanitizeIntegerInput(e.target.value, 3),
                                    }))
                                  }
                                  className="w-full h-10 px-2 rounded-lg border border-hairline bg-surface font-mono text-base sm:text-sm text-ink tabular-nums focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Essentials */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-ink-muted mb-1">
                        Price Per Square ($)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={settingsDraft.squarePriceDollars}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({
                            ...s,
                            squarePriceDollars: sanitizeDecimalInput(e.target.value),
                          }))
                        }
                        className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface font-mono text-base sm:text-sm text-ink tabular-nums focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-ink-muted mb-1">
                        Venmo Handle
                      </label>
                      <input
                        type="text"
                        value={settingsDraft.venmoHandle}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({ ...s, venmoHandle: e.target.value }))
                        }
                        className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface font-mono text-base sm:text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-ink-muted mb-1">
                        Venmo Link (QR Code)
                      </label>
                      <input
                        type="url"
                        value={settingsDraft.venmoUrl}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({ ...s, venmoUrl: e.target.value }))
                        }
                        placeholder="https://venmo.com/u/YourHandle"
                        className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface text-base sm:text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-2 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-medium text-ink-muted">
                          Organizers ({settingsDraft.organizers.length})
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setSettingsDraft((s) => ({
                              ...s,
                              organizers: [...s.organizers, ''],
                            }))
                          }
                          disabled={settingsDraft.organizers.length >= 20}
                          className="min-h-[32px] px-2.5 py-1 rounded-lg border border-hairline bg-chalk hover:bg-field-50 dark:hover:bg-field-900/40 text-xs font-semibold text-field-800 dark:text-field-300 disabled:opacity-50 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Add Organizer</span>
                        </button>
                      </div>

                      <div className="space-y-2">
                        {settingsDraft.organizers.map((organizerName, idx) => (
                          <div key={`organizer-${idx}`} className="flex items-center gap-2">
                            <input
                              type="text"
                              value={organizerName}
                              maxLength={60}
                              placeholder={`Organizer ${idx + 1} name`}
                              aria-label={`Organizer ${idx + 1} name`}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSettingsDraft((s) => ({
                                  ...s,
                                  organizers: s.organizers.map((item, i) =>
                                    i === idx ? val : item
                                  ),
                                }));
                              }}
                              className="flex-1 min-w-0 h-11 px-3 rounded-lg border border-hairline bg-surface text-base sm:text-sm text-ink placeholder:text-ink-muted/65 focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                            />
                            {settingsDraft.organizers.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setSettingsDraft((s) => ({
                                    ...s,
                                    organizers: s.organizers.filter((_, i) => i !== idx),
                                  }))
                                }
                                aria-label={`Remove organizer ${organizerName || idx + 1}`}
                                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg border border-hairline bg-surface text-ink-muted hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors shrink-0 cursor-pointer"
                              >
                                <X className="w-4 h-4" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Custom Score-Digit Pick Toggle */}
                  <div className="rounded-xl border border-hairline bg-chalk/60 p-3.5 space-y-3">
                    <label className="flex items-center gap-3 cursor-pointer min-h-[40px]">
                      <input
                        type="checkbox"
                        checked={settingsDraft.customPickEnabled}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({
                            ...s,
                            customPickEnabled: e.target.checked,
                          }))
                        }
                        className="w-5 h-5 accent-field-800 dark:accent-gold-400 shrink-0 cursor-pointer"
                      />
                      <span className="text-sm font-semibold text-ink">
                        Allow custom score-digit picks
                      </span>
                    </label>

                    {settingsDraft.customPickEnabled && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-hairline">
                        <div>
                          <label className="block text-xs font-medium text-ink-muted mb-1">
                            Feature Name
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
                            className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface text-base sm:text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-ink-muted mb-1">
                            Pick Price ($)
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={settingsDraft.americaModePriceDollars}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({
                                ...s,
                                americaModePriceDollars: sanitizeDecimalInput(e.target.value),
                              }))
                            }
                            className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface font-mono text-base sm:text-sm text-ink tabular-nums focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Collapsible Advanced Customization (Hidden by default to reduce clutter) */}
                  <details className="group rounded-xl border border-hairline bg-chalk/40">
                    <summary className="list-none px-3.5 py-3 min-h-[44px] flex items-center justify-between gap-2 text-xs font-semibold text-ink cursor-pointer select-none">
                      <span>More Options (Event, Teams &amp; Branding)</span>
                      <ChevronDown className="w-4 h-4 text-ink-muted transition-transform group-open:rotate-180" aria-hidden="true" />
                    </summary>

                    <div className="px-3.5 pb-4 pt-2 border-t border-hairline space-y-4">
                      {/* Event Name & Date */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-xs font-medium text-ink-muted mb-1">
                            Event Name
                          </label>
                          <input
                            type="text"
                            value={settingsDraft.eventName}
                            maxLength={60}
                            placeholder={DEFAULT_EVENT_NAME}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, eventName: e.target.value }))
                            }
                            className="w-full h-10 px-3 rounded-lg border border-hairline bg-surface text-base sm:text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-ink-muted mb-1">
                            Event Date
                          </label>
                          <input
                            type="text"
                            value={settingsDraft.eventDate}
                            maxLength={60}
                            placeholder={DEFAULT_EVENT_DATE}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, eventDate: e.target.value }))
                            }
                            className="w-full h-10 px-3 rounded-lg border border-hairline bg-surface text-base sm:text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                          />
                        </div>
                      </div>

                      {/* Matchup */}
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-xs font-medium text-ink-muted mb-1">
                            Team A (Columns)
                          </label>
                          <input
                            type="text"
                            value={settingsDraft.teamAName}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, teamAName: e.target.value }))
                            }
                            className="w-full h-10 px-3 rounded-lg border border-hairline bg-surface text-base sm:text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-ink-muted mb-1">
                            Team B (Rows)
                          </label>
                          <input
                            type="text"
                            value={settingsDraft.teamBName}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, teamBName: e.target.value }))
                            }
                            className="w-full h-10 px-3 rounded-lg border border-hairline bg-surface text-base sm:text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                          />
                        </div>
                      </div>

                      {/* Team Branding */}
                      <div className="grid grid-cols-6 gap-2.5">
                        <div className="col-span-4">
                          <label className="block text-xs font-medium text-ink-muted mb-1">
                            Organization Name
                          </label>
                          <input
                            type="text"
                            value={settingsDraft.orgName}
                            maxLength={50}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, orgName: e.target.value }))
                            }
                            className="w-full h-10 px-3 rounded-lg border border-hairline bg-surface text-base sm:text-sm text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                          />
                        </div>
                        <div className="col-span-2">
                          <label className="block text-xs font-medium text-ink-muted mb-1">
                            Crest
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
                            className="w-full h-10 px-3 rounded-lg border border-hairline bg-surface font-mono text-base sm:text-sm uppercase text-ink focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  </details>

                  <button
                    type="submit"
                    disabled={
                      savingSettings ||
                      (settingsDraft.payoutMode === 'percentage' && pctTotal !== 100)
                    }
                    className="w-full sm:w-auto min-h-[46px] px-5 py-2.5 rounded-lg bg-field-800 dark:bg-field-700 text-white text-sm font-semibold hover:bg-field-700 dark:hover:bg-field-600 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {savingSettings ? 'Saving…' : 'Save Settings'}
                  </button>
                </form>

                {/* Right: Organizer Passkeys + Collapsible Board Reset */}
                <div className="lg:col-span-5 space-y-4">
                  <div className="rounded-xl bg-surface border border-hairline p-4 sm:p-5 space-y-4">
                    <div className="pb-2.5 border-b border-hairline">
                      <h2 className="font-display text-xl sm:text-2xl font-bold text-ink">
                        {overview.config.orgName} Admins
                      </h2>
                    </div>

                    <div className="divide-y divide-hairline">
                      {overview.passkeys.map((pk) => (
                        <div
                          key={pk.id}
                          className="py-2.5 flex items-center justify-between gap-2 text-sm"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-ink truncate">{pk.label}</div>
                            <div className="text-[11px] text-ink-muted font-mono tabular-nums">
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

                    <form onSubmit={handleCreateInviteLink} className="pt-2.5 border-t border-hairline space-y-2">
                      <label
                        htmlFor="invite-passkey-name"
                        className="block text-xs font-semibold text-ink"
                      >
                        Invite Co-Organizer
                      </label>
                      <input
                        id="invite-passkey-name"
                        type="text"
                        value={newInviteName}
                        onChange={(e) => setNewInviteName(e.target.value)}
                        placeholder="Co-organizer name"
                        maxLength={60}
                        className="w-full h-11 px-3 rounded-lg border border-hairline bg-surface text-base sm:text-sm text-ink placeholder:text-ink-muted/65 focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={creatingInvite}
                        className="w-full min-h-[44px] px-4 py-2 rounded-lg bg-field-800 dark:bg-field-700 text-white text-sm font-semibold hover:bg-field-700 dark:hover:bg-field-600 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Link2 className="w-4 h-4" aria-hidden="true" />
                        <span>{creatingInvite ? 'Creating…' : 'Create 1-Tap Invite Link'}</span>
                      </button>
                    </form>

                    {generatedInvite && (
                      <div className="rounded-xl bg-field-50 dark:bg-field-900/40 border border-field-800/25 dark:border-field-600/45 p-3 space-y-2">
                        <div className="text-xs font-semibold text-field-900 dark:text-field-300">
                          Invite link for {generatedInvite.label}
                        </div>
                        <input
                          type="text"
                          readOnly
                          value={generatedInvite.url}
                          onFocus={(e) => e.currentTarget.select()}
                          aria-label="Generated passkey invite URL"
                          className="w-full h-10 px-2.5 rounded-lg border border-hairline bg-surface font-mono text-xs text-ink"
                        />
                        <button
                          type="button"
                          onClick={() => void handleCopyInviteUrl(generatedInvite.url)}
                          className="w-full min-h-[42px] px-4 py-1.5 rounded-lg bg-gold-500 text-field-950 text-xs font-bold hover:bg-gold-400 transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          {copiedInviteUrl ? (
                            <>
                              <Check className="w-4 h-4" aria-hidden="true" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-4 h-4" aria-hidden="true" />
                              <span>Copy Link</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    {overview.invites.length > 0 && (
                      <div className="pt-2.5 border-t border-hairline space-y-1.5">
                        <div className="text-xs font-semibold text-ink-muted">
                          Pending Invites ({overview.invites.length})
                        </div>
                        <div className="divide-y divide-hairline">
                          {overview.invites.map((inv) => (
                            <div
                              key={inv.id}
                              className="py-2 flex items-center justify-between gap-2 text-xs"
                            >
                              <span className="font-semibold text-ink truncate">{inv.label}</span>
                              <button
                                type="button"
                                onClick={() => void handleRevokeInvite(inv.id)}
                                className="min-h-[36px] px-2 rounded-lg text-ink-muted hover:text-red-700 dark:hover:text-red-300 font-semibold cursor-pointer"
                              >
                                Revoke
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Collapsible Board Reset */}
                  <details className="group rounded-xl bg-surface border border-hairline">
                    <summary className="list-none px-4 py-3 min-h-[44px] flex items-center justify-between gap-2 text-xs font-semibold text-ink-muted cursor-pointer select-none">
                      <span>Reset {overview.config.orgName} Board</span>
                      <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" aria-hidden="true" />
                    </summary>

                    <div className="px-4 pb-4 pt-2 border-t border-hairline space-y-3">
                      <p className="text-xs text-ink-muted leading-relaxed">
                        Clears all squares, supporters, transactions, and axis numbers for {overview.config.orgName}. Quarter scores remain untouched.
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
                        <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/60 p-3 space-y-2">
                          <p className="text-xs font-medium text-red-900 dark:text-red-200">
                            Wipe all squares and transactions for {overview.config.orgName}?
                          </p>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleResetBoard()}
                              disabled={resettingBoard}
                              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800 cursor-pointer"
                            >
                              {resettingBoard ? 'Clearing…' : 'Yes, Reset'}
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
                  </details>
                </div>
              </div>
            )}
            <BoardShareModal
              board={overview}
              open={shareModalOpen}
              onClose={() => setShareModalOpen(false)}
            />
          </>
        ) : null}
      </main>
    </div>
  );
}
