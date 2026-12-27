import { useCallback, useEffect, useState } from 'react';
import type { PublicBoardResponse, QuarterResult } from '../shared/types.ts';
import { formatContactList } from '../shared/orgs.ts';
import { apiUrl } from '../lib/boardClient.ts';
import { formatDollars, getSafeExternalHref } from '../lib/format.ts';
import {
  applyOrgTheme,
  getOrgQrColor,
  HOTSHOTS_BRAND_ASSETS,
  isHotshotsOrg,
} from '../lib/orgTheme.ts';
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

const INITIAL_SUPPORTERS_SHOWN = 5;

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
  const [showAllSupporters, setShowAllSupporters] = useState(false);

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
    setShowAllSupporters(false);
    void fetchBoard(false);
  }, [fetchBoard]);

  useEffect(() => {
    if (board?.config.orgName) {
      document.title = `${board.config.orgName} Super Bowl Squares`;
    }
  }, [board?.config.orgName]);

  const activeOrgId = board?.config.orgId ?? boardSlug;
  const isHotshots = isHotshotsOrg(activeOrgId);

  useEffect(() => {
    applyOrgTheme(activeOrgId);
  }, [activeOrgId]);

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

  const visibleSupporters = board
    ? showAllSupporters
      ? board.topSupporters
      : board.topSupporters.slice(0, INITIAL_SUPPORTERS_SHOWN)
    : [];

  return (
    <div className="min-h-screen flex flex-col bg-chalk text-ink">
      {/* Compact 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-surface/95 backdrop-blur-sm border-b border-hairline">
        {isHotshots && <div className="h-[3px] w-full hotshots-sunset-rule" aria-hidden="true" />}
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-12 sm:h-14 flex items-center justify-between gap-4 sm:gap-8">
          <a
            href="#top"
            className="inline-flex items-center gap-2 font-display text-lg sm:text-2xl font-bold tracking-tight text-field-900 dark:text-field-300 whitespace-nowrap shrink-0"
          >
            {isHotshots && (
              <>
                <img
                  src={HOTSHOTS_BRAND_ASSETS.orbitSunsetPurple}
                  alt=""
                  aria-hidden="true"
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 sm:w-8 sm:h-8 object-contain shrink-0 dark:hidden"
                />
                <img
                  src={HOTSHOTS_BRAND_ASSETS.orbitSunsetCream}
                  alt=""
                  aria-hidden="true"
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 sm:w-8 sm:h-8 object-contain shrink-0 hidden dark:block"
                />
              </>
            )}
            <span>
              {board?.config.orgName ? `${board.config.orgName} Squares` : 'Super Bowl Squares'}
            </span>
          </a>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-ink-muted"
          >
            <a
              href="#scoreboard"
              className="hover:text-field-800 dark:hover:text-field-300 transition-colors whitespace-nowrap shrink-0"
            >
              Scores
            </a>
            <a
              href="#grid"
              className="hover:text-field-800 dark:hover:text-field-300 transition-colors whitespace-nowrap shrink-0"
            >
              The Grid
            </a>
            <a
              href="#claim-squares"
              className="hover:text-field-800 dark:hover:text-field-300 transition-colors whitespace-nowrap shrink-0"
            >
              Enter Free
            </a>
            <a
              href="#supporters"
              className="hover:text-field-800 dark:hover:text-field-300 transition-colors whitespace-nowrap shrink-0"
            >
              Supporters
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle />
            <a
              href="#claim-squares"
              className="inline-flex items-center justify-center min-h-[38px] px-3 sm:px-4 py-1.5 rounded-lg bg-field-800 dark:bg-field-700 text-white text-xs sm:text-sm font-semibold hover:bg-field-700 dark:hover:bg-field-600 transition-colors whitespace-nowrap shrink-0"
            >
              Enter / Support
            </a>
          </div>
        </div>
      </header>

      <main
        id="top"
        className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-3 sm:py-6 space-y-4 sm:space-y-6"
      >
        {loading && !board ? (
          <div className="space-y-3" aria-busy="true">
            <div className="h-16 rounded-xl bg-surface border border-hairline animate-pulse" />
            <div className="h-16 rounded-xl bg-surface border border-hairline animate-pulse" />
            <div className="h-[420px] rounded-xl bg-surface border border-hairline animate-pulse" />
          </div>
        ) : error && !board ? (
          <div className="rounded-xl bg-surface border border-hairline p-6 text-center max-w-md mx-auto">
            <h1 className="font-display text-2xl font-bold text-ink">Unable to load board</h1>
            <p className="text-sm text-ink-muted mt-1.5">{error}</p>
            <button
              type="button"
              onClick={() => void fetchBoard(false)}
              className="mt-4 min-h-[44px] px-5 py-2 rounded-lg bg-field-800 dark:bg-field-700 text-white text-sm font-semibold hover:bg-field-700 dark:hover:bg-field-600 cursor-pointer"
            >
              Try Again
            </button>
          </div>
        ) : board ? (
          <>
            {/* Preview-Only Subdomain Switcher (compact single line; hidden on real subdomains) */}
            {board.previewBoards && board.previewBoards.length > 1 && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-surface border border-hairline px-3 py-1.5">
                <span className="text-xs font-medium text-ink-muted">Board Preview</span>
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
                        className={`min-h-[32px] px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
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

            {/* Compact Hero Row + Single-Line 4-Metric Strip */}
            <section className="space-y-2.5">
              {isHotshots ? (
                <div className="relative rounded-xl overflow-hidden bg-[#352068] border border-[#352068]/25 dark:border-hairline">
                  <img
                    src={HOTSHOTS_BRAND_ASSETS.desertLandscape}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover object-right-bottom opacity-90 pointer-events-none select-none"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-r from-[#352068] via-[#352068]/90 to-[#352068]/35"
                  />
                  <div className="relative z-10 px-3.5 py-2.5 sm:px-5 sm:py-3.5 flex items-center gap-3.5 sm:gap-5">
                    <img
                      src={HOTSHOTS_BRAND_ASSETS.lockupCream}
                      alt={`${board.config.orgName} wordmark and classic sunset`}
                      referrerPolicy="no-referrer"
                      className="h-11 sm:h-14 w-auto object-contain shrink-0"
                    />
                    <div className="min-w-0">
                      <h1 className="font-display text-xl sm:text-3xl font-black tracking-tight text-[#FFF2E1] leading-none">
                        Super Bowl Squares
                      </h1>
                      <p className="text-xs text-[#FFF2E1]/90 mt-1 truncate">
                        {board.config.teamAName} vs. {board.config.teamBName} · Free entry · Fixed prizes · Optional team fundraiser
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3">
                  <TeamCrest
                    orgId={board.config.orgId}
                    orgName={board.config.orgName}
                    shortMark={board.config.orgShortMark}
                    className="w-10 h-10 sm:w-12 sm:h-12 border border-hairline p-0.5"
                  />
                  <div className="min-w-0">
                    <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink leading-none">
                      {board.config.orgName} Super Bowl Squares
                    </h1>
                    <p className="text-xs text-ink-muted mt-1 truncate">
                      {board.config.teamAName} vs. {board.config.teamBName} · Free entry · Fixed prizes · Optional team fundraiser
                    </p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-4 gap-px bg-hairline rounded-xl overflow-hidden border border-hairline">
                <div className="bg-surface px-2.5 py-2 sm:px-4 sm:py-2.5">
                  <div className="text-[11px] text-ink-muted truncate">Claimed</div>
                  <div className="font-mono text-base sm:text-xl font-bold text-ink tabular-nums leading-tight mt-0.5">
                    {board.stats.squaresSold}
                    <span className="text-xs font-normal text-ink-muted">/100</span>
                  </div>
                </div>

                <div className="bg-surface px-2.5 py-2 sm:px-4 sm:py-2.5">
                  <div className="text-[11px] text-ink-muted truncate">Fixed Prizes</div>
                  <div className="font-mono text-base sm:text-xl font-bold text-field-800 dark:text-field-300 tabular-nums leading-tight mt-0.5">
                    {formatDollars(board.stats.prizePotCents)}
                  </div>
                </div>

                <div className="bg-surface px-2.5 py-2 sm:px-4 sm:py-2.5">
                  <div className="text-[11px] text-ink-muted truncate">{board.config.orgName} Raised</div>
                  <div className="font-mono text-base sm:text-xl font-bold text-gold-600 dark:text-gold-400 tabular-nums leading-tight mt-0.5">
                    {formatDollars(board.stats.organizerNetCents)}
                  </div>
                </div>

                <div className="bg-surface px-2.5 py-2 sm:px-4 sm:py-2.5">
                  <div className="text-[11px] text-ink-muted truncate">Entry</div>
                  <div className="font-mono text-base sm:text-xl font-bold text-ink tabular-nums leading-tight mt-0.5">
                    Free
                  </div>
                </div>
              </div>
            </section>

            {/* Compact Quarterly Scoreboard Strip */}
            <PublicScoreboard
              config={board.config}
              quarters={board.quarters}
              activeQuarter={activeQuarter}
              onSelectQuarter={handleSelectQuarter}
            />

            {/* Primary Focal Point: Full 10x10 Super Bowl Squares Grid */}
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

            {/* Free Entry Rules & Separate Optional Team Donation */}
            <section
              id="claim-squares"
              aria-labelledby="enter-heading"
              className="scroll-mt-16 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch"
            >
              {/* Left: Optional Team Fundraiser (100% supports the team; completely separate from free entry) */}
              <div className="lg:col-span-5 relative rounded-xl overflow-hidden bg-field-800 dark:bg-field-900 text-white border border-field-700/30 p-4 sm:p-5 flex flex-col justify-between gap-4">
                {isHotshots && (
                  <>
                    <div
                      aria-hidden="true"
                      className="absolute top-0 inset-x-0 h-[3px] hotshots-sunset-rule"
                    />
                    <img
                      src={HOTSHOTS_BRAND_ASSETS.desertLandscape}
                      alt=""
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      className="absolute bottom-0 inset-x-0 w-full h-24 object-cover object-bottom opacity-20 pointer-events-none select-none"
                    />
                  </>
                )}
                <div className="relative z-10">
                  <h2
                    id="donate-heading"
                    className="font-display text-2xl font-bold tracking-tight text-white"
                  >
                    Support {board.config.orgName}
                  </h2>
                  <p className="text-xs sm:text-sm text-white/85 mt-1 leading-relaxed">
                    Optional team donation — <strong className="text-white">not required to enter or win</strong>. 100% goes to {board.config.orgName} ({board.config.fundraiserNote.toLowerCase()}).
                    {board.config.squarePriceCents > 0
                      ? ` Suggested: ${formatDollars(board.config.squarePriceCents)}.`
                      : ''}
                  </p>

                  <div className="mt-3.5 flex items-center gap-4 bg-field-900/75 dark:bg-field-950/80 rounded-xl p-3 border border-white/10">
                    <div className="shrink-0 p-1 rounded-lg bg-white">
                      <VenmoQrCode
                        url={board.config.venmoUrl}
                        handle={board.config.venmoHandle}
                        size={104}
                        fgColor={getOrgQrColor(board.config.orgId)}
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="font-mono text-sm sm:text-base font-bold text-gold-400 truncate">
                        {board.config.venmoHandle}
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <a
                          href={getSafeExternalHref(board.config.venmoUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[40px] px-3 py-1.5 rounded-lg bg-gold-500 text-field-950 text-xs sm:text-sm font-bold hover:bg-gold-400 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          <span>Donate via Venmo</span>
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        </a>

                        <button
                          type="button"
                          onClick={() => void handleCopyVenmo(board.config.venmoHandle)}
                          className="min-h-[36px] px-3 py-1 rounded-lg bg-white/10 text-white text-xs font-semibold hover:bg-white/20 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          {copiedHandle ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-gold-400" aria-hidden="true" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Copy Handle</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  <p className="text-[11px] text-white/75 mt-2.5 leading-relaxed">
                    Or donate cash to <strong className="text-white">{contactsDisplay}</strong>. For Venmo, label notes <strong className="text-white">&ldquo;Team Donation&rdquo;</strong> only.
                  </p>
                </div>
              </div>

              {/* Right: Free Entry Instructions, Fixed Prizes & California Official Rules */}
              <div
                id="pricing"
                className="lg:col-span-7 scroll-mt-16 rounded-xl bg-surface border border-hairline p-4 sm:p-5 flex flex-col justify-between gap-3"
              >
                <div className="space-y-3">
                  <h2
                    id="enter-heading"
                    className="font-display text-2xl font-bold tracking-tight text-ink"
                  >
                    Free Entry &amp; Official Rules
                  </h2>

                  <div className="divide-y divide-hairline">
                    <div className="pb-3 flex items-baseline justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-ink">
                          Free Random Square (No Purchase Necessary)
                        </div>
                        <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                          Ask <strong className="text-ink">{contactsDisplay}</strong> to claim a free random square on the board. Equal odds for every entrant — no payment or donation required.
                        </p>
                      </div>
                      <div className="font-mono text-lg font-bold text-field-800 dark:text-field-300 tabular-nums shrink-0">
                        $0
                      </div>
                    </div>

                    <div className="pt-3 flex items-baseline justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-ink">
                          Fixed Team &amp; Sponsor Prizes
                        </div>
                        <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                          Prizes are fixed upfront by {board.config.orgName} &amp; sponsors, independent of donations. 0–9 digits lock randomly before kickoff.
                        </p>
                      </div>
                      <div className="font-mono text-lg font-bold text-gold-600 dark:text-gold-400 tabular-nums shrink-0">
                        {formatDollars(board.stats.prizePotCents)}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-3 border-t border-hairline">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                    <span>Quarter prizes:</span>
                    <span className="font-mono text-ink tabular-nums">
                      {board.quarters
                        .map((q) => `${q.quarter === 'Q2' ? 'Half' : q.quarter === 'Q4' ? 'Final' : q.quarter} ${formatDollars(q.prizeCents)}`)
                        .join(' · ')}
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-muted leading-relaxed">
                    No purchase or donation necessary to enter or win. A donation will not increase your chances of winning. Void where prohibited.
                  </p>
                </div>
              </div>
            </section>

            {/* Compact Top Supporters Leaderboard */}
            <section id="supporters" aria-labelledby="supporters-heading" className="scroll-mt-16">
              <div className="flex items-baseline justify-between gap-2 mb-2 px-0.5">
                <h2
                  id="supporters-heading"
                  className="font-display text-xl sm:text-2xl font-bold tracking-tight text-ink"
                >
                  Top Supporters
                </h2>
                <span className="text-xs text-ink-muted">Tap a row to locate</span>
              </div>

              {board.topSupporters.length === 0 ? (
                <div className="rounded-xl bg-surface border border-hairline p-5 text-center text-xs sm:text-sm text-ink-muted">
                  No squares claimed yet. Contact {contactsDisplay} to claim the first square!
                </div>
              ) : (
                <div className="rounded-xl bg-surface border border-hairline overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-hairline bg-chalk/60 text-[11px] font-semibold text-ink-muted">
                          <th className="py-2 pl-3 pr-1.5 w-8">#</th>
                          <th className="py-2 px-2">Supporter</th>
                          <th className="py-2 px-2 text-right">Sq</th>
                          <th className="py-2 pl-2 pr-3 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline text-xs sm:text-sm">
                        {visibleSupporters.map((sup, index) => {
                          const isHighlighted = highlightedSupporterId === sup.supporterId;
                          return (
                            <tr
                              key={sup.supporterId}
                              onClick={() => handleHighlightSupporter(sup.supporterId)}
                              className={`transition-colors cursor-pointer ${
                                isHighlighted
                                  ? 'bg-field-50 dark:bg-field-900/40'
                                  : 'hover:bg-chalk/60'
                              }`}
                            >
                              <td className="py-2.5 pl-3 pr-1.5 font-mono text-xs text-ink-muted tabular-nums">
                                {index + 1}
                              </td>
                              <td className="py-2.5 px-2">
                                <div className="font-semibold text-ink">{sup.name}</div>
                                {sup.americaModeSquares > 0 && (
                                  <div className="text-[11px] text-gold-600 dark:text-gold-400">
                                    {sup.americaModeSquares} {board.config.customPickLabel}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono tabular-nums text-ink">
                                {sup.totalSquares}
                              </td>
                              <td className="py-2.5 pl-2 pr-3 text-right font-mono font-semibold tabular-nums text-field-800 dark:text-field-300">
                                {formatDollars(sup.totalDonatedCents)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {board.topSupporters.length > INITIAL_SUPPORTERS_SHOWN && (
                    <div className="border-t border-hairline bg-chalk/40 text-center">
                      <button
                        type="button"
                        onClick={() => setShowAllSupporters((prev) => !prev)}
                        className="w-full min-h-[40px] text-xs font-semibold text-field-800 dark:text-field-300 hover:bg-chalk cursor-pointer"
                      >
                        {showAllSupporters
                          ? 'Show fewer'
                          : `Show all ${board.topSupporters.length} supporters`}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          </>
        ) : null}
      </main>

      {/* Quiet Compact Footer */}
      <footer className="border-t border-hairline bg-surface mt-6">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-3.5 flex items-center justify-between gap-3 text-xs text-ink-muted">
          <span className="truncate">
            {board?.config.orgName ?? 'Super Bowl Squares'} · No purchase necessary · Ask {contactsDisplay}
          </span>
          <button
            type="button"
            onClick={onNavigateAdmin}
            className="inline-flex items-center gap-1.5 font-medium text-ink-muted hover:text-field-800 dark:hover:text-field-300 transition-colors min-h-[40px] px-2 shrink-0 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Admin</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
