import { useCallback, useEffect, useState } from 'react';
import type { PublicBoardResponse, QuarterResult } from '../shared/types.ts';
import { formatContactList } from '../shared/orgs.ts';
import { apiUrl } from '../lib/boardClient.ts';
import { formatDollars, getSafeExternalHref } from '../lib/format.ts';
import { TeamCrest } from './TeamCrest.tsx';
import { PublicScoreboard } from './PublicScoreboard.tsx';
import { SquaresGrid } from './SquaresGrid.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';
import { VenmoQrCode } from './VenmoQrCode.tsx';
import { Check, Copy, ExternalLink, Lock } from 'lucide-react';

interface PublicBoardPageProps {
  boardSlug: string | null;
  onSelectPreviewBoard: (slug: string) => void;
  onNavigateAdmin: () => void;
}

export function PublicBoardPage({
  boardSlug,
  onSelectPreviewBoard,
  onNavigateAdmin,
}: PublicBoardPageProps) {
  const [board, setBoard] = useState<PublicBoardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedSupporterId, setHighlightedSupporterId] = useState<number | null>(null);
  const [highlightedSquareCoord, setHighlightedSquareCoord] = useState<{
    rowIndex: number;
    colIndex: number;
  } | null>(null);
  const [activeQuarter, setActiveQuarter] = useState<string | null>(null);
  const [copiedHandle, setCopiedHandle] = useState(false);

  const fetchBoard = useCallback(
    async (isRefresh = false) => {
      try {
        if (isRefresh) setRefreshing(true);
        else setLoading(true);
        setError(null);

        const res = await fetch(apiUrl('/api/board', boardSlug));
        if (!res.ok) {
          const payload = await res.json().catch(() => ({}));
          throw new Error(
            (payload as { error?: string }).error || 'Could not load the Super Bowl Squares board.'
          );
        }
        const data = (await res.json()) as PublicBoardResponse;
        setBoard(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to connect to the server.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [boardSlug]
  );

  useEffect(() => {
    setSearchQuery('');
    setHighlightedSupporterId(null);
    setHighlightedSquareCoord(null);
    setActiveQuarter(null);
    void fetchBoard(false);
  }, [fetchBoard]);

  useEffect(() => {
    if (board?.config.orgName) {
      document.title = `${board.config.orgName} Super Bowl Squares`;
    }
  }, [board?.config.orgName]);

  function handleSelectQuarter(q: QuarterResult) {
    if (!q.winningSquare) return;
    setHighlightedSupporterId(null);
    setSearchQuery('');
    if (activeQuarter === q.quarter) {
      setActiveQuarter(null);
      setHighlightedSquareCoord(null);
    } else {
      setActiveQuarter(q.quarter);
      setHighlightedSquareCoord({
        rowIndex: q.winningSquare.rowIndex,
        colIndex: q.winningSquare.colIndex,
      });
      document.getElementById('grid')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function handleHighlightSupporter(supporterId: number) {
    setActiveQuarter(null);
    setHighlightedSquareCoord(null);
    setSearchQuery('');
    setHighlightedSupporterId((prev) => (prev === supporterId ? null : supporterId));
    document.getElementById('grid')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function handleCopyVenmo(handle: string) {
    try {
      await navigator.clipboard.writeText(handle);
      setCopiedHandle(true);
      window.setTimeout(() => setCopiedHandle(false), 2000);
    } catch {
      // Clipboard API unavailable in restricted context
    }
  }

  const contactsDisplay = board
    ? formatContactList(board.config.contactPrimary, board.config.contactSecondary)
    : 'the organizers';
  const contactsAmpersand = board
    ? [board.config.contactPrimary.trim(), board.config.contactSecondary.trim()]
        .filter(Boolean)
        .join(' & ') || 'Organizers'
    : 'Organizers';

  return (
    <div className="min-h-screen flex flex-col bg-chalk text-ink">
      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-surface/95 backdrop-blur-sm border-b border-hairline">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-6 sm:gap-8">
          <a
            href="#top"
            className="font-display text-xl sm:text-2xl font-bold tracking-tight text-field-900 dark:text-field-300 whitespace-nowrap shrink-0"
          >
            {board?.config.orgName ? `${board.config.orgName} Squares` : 'Super Bowl Squares'}
          </a>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-ink-muted"
          >
            <a
              href="#scoreboard"
              className="hover:text-field-800 dark:hover:text-field-300 transition-colors whitespace-nowrap shrink-0"
            >
              Scoreboard
            </a>
            <a
              href="#grid"
              className="hover:text-field-800 dark:hover:text-field-300 transition-colors whitespace-nowrap shrink-0"
            >
              The Grid
            </a>
            <a
              href="#pricing"
              className="hover:text-field-800 dark:hover:text-field-300 transition-colors whitespace-nowrap shrink-0"
            >
              Pricing
            </a>
            <a
              href="#supporters"
              className="hover:text-field-800 dark:hover:text-field-300 transition-colors whitespace-nowrap shrink-0"
            >
              Supporters
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeToggle />
            <a
              href="#claim-squares"
              className="inline-flex items-center justify-center min-h-[40px] px-4 py-2 rounded-lg bg-field-800 dark:bg-field-700 text-white text-xs sm:text-sm font-semibold hover:bg-field-700 dark:hover:bg-field-600 transition-colors whitespace-nowrap shrink-0"
            >
              Claim a Square
            </a>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-10 sm:space-y-14">
        {loading && !board ? (
          <div className="space-y-6" aria-busy="true">
            <div className="h-32 rounded-xl bg-surface border border-hairline animate-pulse" />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-36 rounded-xl bg-surface border border-hairline animate-pulse" />
              ))}
            </div>
            <div className="h-[460px] rounded-xl bg-surface border border-hairline animate-pulse" />
          </div>
        ) : error && !board ? (
          <div className="rounded-xl bg-surface border border-hairline p-8 text-center max-w-lg mx-auto">
            <h1 className="font-display text-2xl font-bold text-ink">Unable to load board</h1>
            <p className="text-sm text-ink-muted mt-2">{error}</p>
            <button
              type="button"
              onClick={() => void fetchBoard(false)}
              className="mt-5 min-h-[44px] px-5 py-2.5 rounded-lg bg-field-800 dark:bg-field-700 text-white text-sm font-semibold hover:bg-field-700 dark:hover:bg-field-600 cursor-pointer"
            >
              Try Again
            </button>
          </div>
        ) : board ? (
          <>
            {/* Preview-Only Subdomain Switcher (hidden on real team subdomains) */}
            {board.previewBoards && board.previewBoards.length > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface border border-hairline px-4 py-2.5">
                <div className="text-xs text-ink-muted">
                  <span className="font-semibold text-ink">Team Subdomain Preview:</span>{' '}
                  Each team gets its own isolated board on its subdomain while sharing live game scores.
                </div>
                <div
                  role="group"
                  aria-label="Switch team board preview"
                  className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-chalk border border-hairline"
                >
                  {board.previewBoards.map((org) => {
                    const isActive = org.id === board.config.orgId;
                    return (
                      <button
                        key={org.id}
                        type="button"
                        onClick={() => onSelectPreviewBoard(org.subdomain)}
                        aria-pressed={isActive}
                        className={`min-h-[34px] px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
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
              </div>
            )}

            {/* Hero Intro + Full-Width 4-Column Fundraiser Strip */}
            <section className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center gap-5">
                <TeamCrest
                  orgId={board.config.orgId}
                  orgName={board.config.orgName}
                  shortMark={board.config.orgShortMark}
                  className="w-16 h-16 sm:w-20 sm:h-20 border border-hairline p-1"
                />
                <div className="max-w-3xl">
                  <p className="text-xs sm:text-sm font-medium text-field-800 dark:text-field-300">
                    {board.config.orgSubtitle} · {board.config.teamAName} vs. {board.config.teamBName}
                  </p>
                  <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-ink mt-1">
                    Super Bowl Squares Board
                  </h1>
                  <p className="text-sm sm:text-base text-ink-muted mt-2 leading-relaxed">
                    {board.config.customPickEnabled ? (
                      <>
                        Support {board.config.orgName} this season and win cash every quarter. Regular squares split{' '}
                        {board.config.potSplitPercent}/{100 - board.config.potSplitPercent} between the prize pot and the team—or jump into{' '}
                        {board.config.customPickLabel} to lock in your exact last-digit score pairing with 100% supporting{' '}
                        {board.config.orgName}.
                      </>
                    ) : (
                      <>
                        Support {board.config.orgName} this season and win cash every quarter. Every square splits{' '}
                        {board.config.potSplitPercent}/{100 - board.config.potSplitPercent} between the prize pot and the team, with 0–9 numbers randomly drawn and locked before kickoff.
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="rounded-xl bg-surface border border-hairline p-4">
                  <div className="text-xs text-ink-muted">Squares Claimed</div>
                  <div className="font-mono text-2xl sm:text-3xl font-bold text-ink tabular-nums mt-1">
                    {board.stats.squaresSold}
                    <span className="text-base font-normal text-ink-muted">/100</span>
                  </div>
                  <div className="text-xs text-ink-muted mt-1">
                    {board.stats.squaresRemaining} open remaining
                  </div>
                </div>

                <div className="rounded-xl bg-surface border border-hairline p-4">
                  <div className="text-xs text-ink-muted">Current Prize Pot</div>
                  <div className="font-mono text-2xl sm:text-3xl font-bold text-field-800 dark:text-field-300 tabular-nums mt-1">
                    {formatDollars(board.stats.prizePotCents)}
                  </div>
                  <div className="text-xs text-ink-muted mt-1">
                    Paid out across Q1–Final
                  </div>
                </div>

                <div className="rounded-xl bg-surface border border-hairline p-4">
                  <div className="text-xs text-ink-muted">Raised for {board.config.orgName}</div>
                  <div className="font-mono text-2xl sm:text-3xl font-bold text-gold-600 dark:text-gold-400 tabular-nums mt-1">
                    {formatDollars(board.stats.organizerNetCents)}
                  </div>
                  <div className="text-xs text-ink-muted mt-1">
                    {board.config.fundraiserNote}
                  </div>
                </div>

                <div className="rounded-xl bg-surface border border-hairline p-4">
                  <div className="text-xs text-ink-muted">Square Pricing</div>
                  <div className="font-mono text-2xl sm:text-3xl font-bold text-ink tabular-nums mt-1">
                    {formatDollars(board.config.squarePriceCents)}
                  </div>
                  <div className="text-xs text-ink-muted mt-1">
                    {board.config.customPickEnabled
                      ? `${board.config.customPickLabel}: ${formatDollars(board.config.americaModePriceCents)}`
                      : `${board.config.potSplitPercent}/${100 - board.config.potSplitPercent} prize / team split`}
                  </div>
                </div>
              </div>
            </section>

            {/* Quarterly Scoreboard & Winners */}
            <PublicScoreboard
              config={board.config}
              quarters={board.quarters}
              activeQuarter={activeQuarter}
              onSelectQuarter={handleSelectQuarter}
            />

            {/* Full 10x10 Super Bowl Squares Grid */}
            <SquaresGrid
              config={board.config}
              squares={board.squares}
              quarters={board.quarters}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              highlightedSupporterId={highlightedSupporterId}
              highlightedSquareCoord={highlightedSquareCoord}
              onClearExternalHighlight={() => {
                setHighlightedSupporterId(null);
                setHighlightedSquareCoord(null);
                setActiveQuarter(null);
              }}
              onRefresh={() => void fetchBoard(true)}
              refreshing={refreshing}
            />

            {/* Pricing / Custom Pick Explainer + Contact & Venmo QR */}
            <section
              id="pricing"
              aria-labelledby="pricing-heading"
              className="scroll-mt-20 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
            >
              {/* Left: Pricing & Rules */}
              <div className="lg:col-span-7 rounded-xl bg-surface border border-hairline p-6 sm:p-7 flex flex-col justify-between">
                <div>
                  <h2
                    id="pricing-heading"
                    className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink"
                  >
                    {board.config.customPickEnabled
                      ? `Square Pricing & ${board.config.customPickLabel}`
                      : 'Square Pricing & Rules'}
                  </h2>
                  <p className="text-sm text-ink-muted mt-1.5">
                    Every square stays live for all four quarters once the 0–9 numbers are drawn and locked before kickoff.
                  </p>

                  <div className="mt-6 divide-y divide-hairline">
                    <div className="pb-5 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                      <div>
                        <h3 className="text-base font-semibold text-ink">
                          Standard Random Square
                        </h3>
                        <p className="text-sm text-ink-muted mt-1 leading-relaxed max-w-xl">
                          Claim one or more squares and our system randomly assigns your spots on the board.{' '}
                          <strong className="text-ink font-semibold">
                            {board.config.potSplitPercent}% goes straight into the prize pot
                          </strong>{' '}
                          and {100 - board.config.potSplitPercent}% supports {board.config.orgName}.
                        </p>
                      </div>
                      <div className="font-mono text-2xl font-bold text-field-800 dark:text-field-300 tabular-nums shrink-0">
                        {formatDollars(board.config.squarePriceCents)}
                        <span className="text-xs font-sans font-normal text-ink-muted"> / sq</span>
                      </div>
                    </div>

                    {board.config.customPickEnabled && (
                      <div className="pt-5 pb-5 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                        <div>
                          <h3 className="text-base font-semibold text-ink">
                            {board.config.customPickLabel} — Pick Your Exact Score Digits
                          </h3>
                          <p className="text-sm text-ink-muted mt-1 leading-relaxed max-w-xl">
                            Want {board.config.teamAName} ending in <span className="font-mono text-ink">_4</span> and{' '}
                            {board.config.teamBName} ending in <span className="font-mono text-ink">_7</span>? Pay the{' '}
                            {board.config.customPickLabel} price to claim any open last-digit score combination—your numbers immediately lock and reveal on the live board.{' '}
                            <strong className="text-ink font-semibold">
                              100% of {board.config.customPickLabel} proceeds go directly to {board.config.orgName}
                            </strong>{' '}
                            while your square competes for every quarter payout.
                          </p>
                        </div>
                        <div className="font-mono text-2xl font-bold text-gold-600 dark:text-gold-400 tabular-nums shrink-0">
                          {formatDollars(board.config.americaModePriceCents)}
                          <span className="text-xs font-sans font-normal text-ink-muted"> / sq</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-4 border-t border-hairline flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                  <span>Quarter prize split of pot:</span>
                  <span className="font-mono text-ink tabular-nums">
                    Q1 {board.config.q1Pct}% · Halftime {board.config.q2Pct}% · Q3 {board.config.q3Pct}% · Final {board.config.q4Pct}%
                  </span>
                </div>
              </div>

              {/* Right: Contact Organizers + Venmo QR Code */}
              <div
                id="claim-squares"
                className="lg:col-span-5 scroll-mt-20 rounded-xl bg-field-800 dark:bg-field-900 text-white border border-field-700/30 p-6 sm:p-7 flex flex-col justify-between"
              >
                <div>
                  <p className="text-xs font-medium text-gold-400">
                    Cash or Venmo · Logged Live by Organizers
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white mt-1">
                    Buy Squares Today
                  </h2>
                  <p className="text-sm text-white/85 mt-2 leading-relaxed">
                    Reach out to <strong className="text-white">{contactsDisplay}</strong> to claim squares in person with cash, or scan the Venmo code below and include your name
                    {board.config.customPickEnabled
                      ? ` (and desired score digits for ${board.config.customPickLabel})`
                      : ''}{' '}
                    in the payment note.
                  </p>

                  <div className="mt-5 flex flex-col sm:flex-row items-center gap-5 bg-field-900/70 dark:bg-field-950/75 rounded-xl p-4 border border-white/10">
                    <div className="shrink-0 p-1 rounded-xl bg-white">
                      <VenmoQrCode
                        url={board.config.venmoUrl}
                        handle={board.config.venmoHandle}
                        size={140}
                      />
                    </div>
                    <div className="text-center sm:text-left min-w-0 flex-1 space-y-2.5">
                      <div>
                        <div className="text-xs text-white/70">Venmo Account</div>
                        <div className="font-mono text-lg font-bold text-gold-400 truncate">
                          {board.config.venmoHandle}
                        </div>
                      </div>

                      <div className="flex flex-col gap-2">
                        <a
                          href={getSafeExternalHref(board.config.venmoUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[44px] px-4 py-2 rounded-lg bg-gold-500 text-field-950 text-sm font-bold hover:bg-gold-400 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                        >
                          <span>Open Venmo Link</span>
                          <ExternalLink className="w-4 h-4" aria-hidden="true" />
                        </a>

                        <button
                          type="button"
                          onClick={() => void handleCopyVenmo(board.config.venmoHandle)}
                          className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white/10 text-white text-xs font-semibold hover:bg-white/20 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          {copiedHandle ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-gold-400" aria-hidden="true" />
                              <span>Copied Handle</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Copy {board.config.venmoHandle}</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <p className="mt-4 text-xs text-white/70">
                  Contacts: {contactsAmpersand} · No online checkout fees.
                </p>
              </div>
            </section>

            {/* Top Supporters Leaderboard */}
            <section id="supporters" aria-labelledby="supporters-heading" className="scroll-mt-20">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
                <h2
                  id="supporters-heading"
                  className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink"
                >
                  Top {board.config.orgName} Supporters
                </h2>
                <p className="text-xs sm:text-sm text-ink-muted">
                  Click any supporter to highlight their squares on the board
                </p>
              </div>

              {board.topSupporters.length === 0 ? (
                <div className="rounded-xl bg-surface border border-hairline p-8 text-center">
                  <p className="text-sm text-ink-muted">
                    No squares have been claimed yet. Contact {contactsDisplay} to claim the first square!
                  </p>
                </div>
              ) : (
                <div className="rounded-xl bg-surface border border-hairline overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-hairline bg-chalk/60 text-xs font-semibold text-ink-muted">
                          <th className="py-3 pl-4 pr-2 w-12">#</th>
                          <th className="py-3 px-3">Supporter</th>
                          <th className="py-3 px-3 text-right">Squares</th>
                          <th className="py-3 px-3 text-right">Contributed</th>
                          <th className="py-3 pl-3 pr-4 text-right w-28">Board</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline text-sm">
                        {board.topSupporters.map((sup, index) => {
                          const isHighlighted = highlightedSupporterId === sup.supporterId;
                          return (
                            <tr
                              key={sup.supporterId}
                              className={`transition-colors ${
                                isHighlighted
                                  ? 'bg-field-50 dark:bg-field-900/40'
                                  : 'hover:bg-chalk/60'
                              }`}
                            >
                              <td className="py-3.5 pl-4 pr-2 font-mono text-xs text-ink-muted tabular-nums">
                                {String(index + 1).padStart(2, '0')}
                              </td>
                              <td className="py-3.5 px-3">
                                <div className="font-semibold text-ink">{sup.name}</div>
                                {sup.americaModeSquares > 0 && (
                                  <div className="text-xs text-gold-600 dark:text-gold-400 mt-0.5">
                                    Includes {sup.americaModeSquares} {board.config.customPickLabel}{' '}
                                    {sup.americaModeSquares === 1 ? 'pick' : 'picks'}
                                  </div>
                                )}
                              </td>
                              <td className="py-3.5 px-3 text-right font-mono tabular-nums text-ink">
                                {sup.totalSquares}
                              </td>
                              <td className="py-3.5 px-3 text-right font-mono font-semibold tabular-nums text-field-800 dark:text-field-300">
                                {formatDollars(sup.totalDonatedCents)}
                              </td>
                              <td className="py-3.5 pl-3 pr-4 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleHighlightSupporter(sup.supporterId)}
                                  className="min-h-[36px] px-3 py-1 rounded-md text-xs font-semibold text-field-800 dark:text-field-300 hover:bg-field-100 dark:hover:bg-field-900/50 transition-colors whitespace-nowrap cursor-pointer"
                                >
                                  {isHighlighted ? 'Highlighted' : 'Locate'}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          </>
        ) : null}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-hairline bg-surface mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-ink-muted">
          <div>
            {board?.config.orgSubtitle ?? 'Super Bowl Squares Fundraiser'} · Questions? Ask {contactsDisplay}.
          </div>
          <button
            type="button"
            onClick={onNavigateAdmin}
            className="inline-flex items-center gap-1.5 font-medium text-ink-muted hover:text-field-800 dark:hover:text-field-300 transition-colors min-h-[40px] px-2 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Organizer Admin</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
