import { useEffect, useState } from 'react';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import type { AuthStatusResponse, InviteStatusResponse } from '../shared/types.ts';
import { apiUrl, getBoardHeaders } from '../lib/boardClient.ts';
import { applyOrgTheme, isHotshotsOrg } from '../lib/orgTheme.ts';
import { TeamCrest } from './TeamCrest.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Fingerprint,
  KeyRound,
  ShieldAlert,
} from 'lucide-react';

interface AdminPasskeyGateProps {
  boardSlug: string | null;
  onSelectPreviewBoard: (slug: string) => void;
  initialInviteToken: string | null;
  sessionNotice?: string | null;
  onClearInviteToken: () => void;
  onAuthenticated: (passkeyLabel: string) => void;
  onNavigateHome: () => void;
}

export function AdminPasskeyGate({
  boardSlug,
  onSelectPreviewBoard,
  initialInviteToken,
  sessionNotice,
  onClearInviteToken,
  onAuthenticated,
  onNavigateHome,
}: AdminPasskeyGateProps) {
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [inviteInfo, setInviteInfo] = useState<InviteStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [deviceLabel, setDeviceLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [showSessionNotice, setShowSessionNotice] = useState<boolean>(Boolean(sessionNotice));
  const [iframeBlocked, setIframeBlocked] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
  const adminUrl = typeof window !== 'undefined' ? window.location.href : '/admin';
  const displayedError = error || (showSessionNotice ? sessionNotice ?? null : null);

  useEffect(() => {
    setShowSessionNotice(Boolean(sessionNotice));
  }, [sessionNotice]);

  useEffect(() => {
    let active = true;

    async function loadGateState() {
      setLoading(true);
      setError(null);
      try {
        if (initialInviteToken) {
          const invRes = await fetch(apiUrl('/api/auth/passkey/invite-status', boardSlug), {
            method: 'POST',
            credentials: 'include',
            headers: getBoardHeaders(boardSlug, { 'Content-Type': 'application/json' }),
            body: JSON.stringify({ inviteToken: initialInviteToken }),
          });
          const invData = (await invRes.json()) as InviteStatusResponse;
          if (!active) return;
          setInviteInfo(invData);
          if (!invData.valid) {
            setError(invData.error || 'This passkey invite link is no longer valid.');
          }
          setLoading(false);
          return;
        }

        const res = await fetch(apiUrl('/api/auth/status', boardSlug), { credentials: 'include' });
        const data = (await res.json()) as AuthStatusResponse;
        if (!active) return;
        if (data.authenticated) {
          onAuthenticated(data.passkeyLabel || 'Organizer');
          return;
        }
        setStatus(data);
      } catch {
        if (active) {
          setError('Could not check passkey authentication status.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadGateState();
    return () => {
      active = false;
    };
  }, [boardSlug, initialInviteToken, onAuthenticated]);

  const activeOrgId = inviteInfo?.orgId ?? status?.orgId ?? boardSlug ?? 'bobcats';
  const activeOrgName = inviteInfo?.orgName ?? status?.orgName ?? 'Organizer';
  const activeOrgSubtitle =
    inviteInfo?.orgSubtitle ?? status?.orgSubtitle ?? 'Super Bowl Squares Fundraiser';
  const activeOrgShortMark = inviteInfo?.orgShortMark ?? status?.orgShortMark ?? 'SB';
  const isHotshots = isHotshotsOrg(activeOrgId);

  useEffect(() => {
    applyOrgTheme(activeOrgId);
  }, [activeOrgId]);

  useEffect(() => {
    if (activeOrgName) {
      document.title = `${activeOrgName} Admin · Super Bowl Squares`;
    }
  }, [activeOrgName]);

  function describeWebAuthnError(err: unknown): string {
    if (err instanceof Error) {
      const msg = err.message || '';
      if (
        err.name === 'SecurityError' ||
        err.name === 'NotAllowedError' ||
        msg.toLowerCase().includes('publickey-credentials') ||
        msg.toLowerCase().includes('not enabled in this document') ||
        msg.toLowerCase().includes('iframe')
      ) {
        if (isInIframe) {
          setIframeBlocked(true);
          return 'Your browser blocked passkeys inside this embedded preview frame. Open /admin directly in a full browser tab to use Face ID, Touch ID, or your device passkey.';
        }
        return 'Passkey prompt was canceled or timed out. Tap the button again to retry.';
      }
      return msg;
    }
    return 'Passkey authentication failed.';
  }

  async function handleAcceptInvite() {
    if (!initialInviteToken) return;
    setBusy(true);
    setError(null);
    setShowSessionNotice(false);
    setIframeBlocked(false);

    try {
      const optRes = await fetch(apiUrl('/api/auth/passkey/register-options', boardSlug), {
        method: 'POST',
        credentials: 'include',
        headers: getBoardHeaders(boardSlug, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ inviteToken: initialInviteToken }),
      });
      const optData = await optRes.json();
      if (!optRes.ok) {
        throw new Error(optData.error || 'Could not start passkey setup.');
      }

      const attestation = await startRegistration({ optionsJSON: optData.options });

      const verifyRes = await fetch(apiUrl('/api/auth/passkey/register-verify', boardSlug), {
        method: 'POST',
        credentials: 'include',
        headers: getBoardHeaders(boardSlug, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          challengeId: optData.challengeId,
          response: attestation,
        }),
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok || !verifyData.verified) {
        throw new Error(verifyData.error || 'Passkey setup failed.');
      }

      onClearInviteToken();
      onAuthenticated(verifyData.label || inviteInfo?.label || 'Organizer');
    } catch (err) {
      setError(describeWebAuthnError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleRegisterFirstPasskey(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setShowSessionNotice(false);
    setIframeBlocked(false);

    try {
      const optRes = await fetch(apiUrl('/api/auth/passkey/register-options', boardSlug), {
        method: 'POST',
        credentials: 'include',
        headers: getBoardHeaders(boardSlug, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ label: deviceLabel.trim() || 'Organizer Device' }),
      });
      const optData = await optRes.json();
      if (!optRes.ok) {
        throw new Error(optData.error || 'Could not start passkey registration.');
      }

      const attestation = await startRegistration({ optionsJSON: optData.options });

      const verifyRes = await fetch(apiUrl('/api/auth/passkey/register-verify', boardSlug), {
        method: 'POST',
        credentials: 'include',
        headers: getBoardHeaders(boardSlug, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          challengeId: optData.challengeId,
          response: attestation,
        }),
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok || !verifyData.verified) {
        throw new Error(verifyData.error || 'Passkey verification failed.');
      }

      onAuthenticated(verifyData.label || 'Organizer Device');
    } catch (err) {
      setError(describeWebAuthnError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handlePasskeyLogin() {
    setBusy(true);
    setError(null);
    setShowSessionNotice(false);
    setIframeBlocked(false);

    try {
      const optRes = await fetch(apiUrl('/api/auth/passkey/login-options', boardSlug), {
        method: 'POST',
        credentials: 'include',
        headers: getBoardHeaders(boardSlug, { 'Content-Type': 'application/json' }),
      });
      const optData = await optRes.json();
      if (!optRes.ok) {
        throw new Error(optData.error || 'Could not start passkey sign-in.');
      }

      const assertion = await startAuthentication({ optionsJSON: optData.options });

      const verifyRes = await fetch(apiUrl('/api/auth/passkey/login-verify', boardSlug), {
        method: 'POST',
        credentials: 'include',
        headers: getBoardHeaders(boardSlug, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          challengeId: optData.challengeId,
          response: assertion,
        }),
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok || !verifyData.verified) {
        throw new Error(verifyData.error || 'Passkey sign-in failed.');
      }

      onAuthenticated(verifyData.passkeyLabel || 'Organizer');
    } catch (err) {
      setError(describeWebAuthnError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyAdminUrl() {
    try {
      await navigator.clipboard.writeText(adminUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // ignore clipboard unavailability
    }
  }

  const isInviteFlow = Boolean(initialInviteToken);

  return (
    <div className="min-h-screen bg-chalk text-ink flex flex-col justify-between px-4 py-8">
      <div className="max-w-md w-full mx-auto">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-2 text-sm font-medium text-ink-muted hover:text-field-800 dark:hover:text-field-300 transition-colors min-h-[44px] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to Public Board</span>
          </button>
          <ThemeToggle />
        </div>

        {/* Preview-Only Board Switcher */}
        {!isInviteFlow && status?.previewBoards && status.previewBoards.length > 1 && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-surface border border-hairline px-3.5 py-2">
            <span className="text-xs font-medium text-ink-muted">Team Admin:</span>
            <div
              role="group"
              aria-label="Switch team admin preview"
              className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-chalk border border-hairline"
            >
              {status.previewBoards.map((org) => {
                const isActive = org.id === status.orgId;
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

        <div className="mt-4 rounded-2xl overflow-hidden bg-surface border border-hairline">
          {isHotshots && <div className="h-[3px] w-full hotshots-sunset-rule" aria-hidden="true" />}
          <div className="p-6 sm:p-8">
          <div className="flex items-center gap-4">
            <TeamCrest
              orgId={activeOrgId}
              orgName={activeOrgName}
              shortMark={activeOrgShortMark}
              className="w-14 h-14 border border-hairline p-1"
            />
            <div>
              <p className="text-xs font-medium text-field-800 dark:text-field-300">
                {activeOrgName} Organizer Console
              </p>
              <h1 className="font-display text-3xl font-bold text-ink tracking-tight">
                {isInviteFlow && inviteInfo?.valid && inviteInfo.label
                  ? `Welcome, ${inviteInfo.label}`
                  : 'Admin Passkey Login'}
              </h1>
            </div>
          </div>

          {loading ? (
            <div className="mt-6 space-y-3" aria-busy="true">
              <div className="h-4 bg-chalk rounded w-3/4 animate-pulse" />
              <div className="h-12 bg-chalk rounded-lg animate-pulse" />
            </div>
          ) : isInviteFlow ? (
            inviteInfo?.valid ? (
              <div className="mt-6 space-y-5">
                <p className="text-sm text-ink-muted leading-relaxed">
                  You&apos;ve been invited to help manage the <strong className="text-ink">{activeOrgName}</strong> Super Bowl Squares board. Tap the button below once to save your passkey on this device and go straight to the admin panel.
                </p>

                <button
                  type="button"
                  onClick={() => void handleAcceptInvite()}
                  disabled={busy}
                  className="w-full min-h-[52px] px-4 py-3 rounded-lg bg-field-800 dark:bg-field-700 text-white text-base font-semibold hover:bg-field-700 dark:hover:bg-field-600 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2.5 cursor-pointer"
                >
                  <Fingerprint className="w-5 h-5" aria-hidden="true" />
                  <span>{busy ? 'Follow Your Device Prompt…' : 'Create My Passkey'}</span>
                </button>

                <p className="text-xs text-ink-muted text-center">
                  Uses your phone or computer&apos;s built-in Face ID, Touch ID, or screen lock—no password to remember.
                </p>
              </div>
            ) : (
              <div className="mt-6 space-y-4">
                <button
                  type="button"
                  onClick={onClearInviteToken}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-lg bg-field-800 dark:bg-field-700 text-white text-sm font-semibold hover:bg-field-700 dark:hover:bg-field-600 transition-colors cursor-pointer"
                >
                  Go to Passkey Sign-In
                </button>
              </div>
            )
          ) : status && !status.hasPasskeys ? (
            <form onSubmit={handleRegisterFirstPasskey} className="mt-6 space-y-5">
              <div className="rounded-xl bg-field-50 dark:bg-field-900/40 border border-field-800/15 dark:border-field-600/40 p-4 text-xs sm:text-sm text-field-900 dark:text-field-300 leading-relaxed">
                <strong>First-Time Organizer Setup ({activeOrgName}):</strong> No passkeys are registered for this team yet. Register your device passkey to claim admin access. Afterward, you can generate 1-tap invite links inside the panel for your co-organizers.
              </div>

              <div>
                <label
                  htmlFor="device-label"
                  className="block text-sm font-semibold text-ink mb-1.5"
                >
                  Your Passkey Name
                </label>
                <input
                  id="device-label"
                  type="text"
                  value={deviceLabel}
                  onChange={(e) => setDeviceLabel(e.target.value)}
                  placeholder="e.g. Josh Lindsay"
                  maxLength={60}
                  className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-surface text-base sm:text-sm text-ink placeholder:text-ink-muted/65 focus:border-field-800 dark:focus:border-gold-400 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[48px] px-4 py-3 rounded-lg bg-field-800 dark:bg-field-700 text-white text-sm font-semibold hover:bg-field-700 dark:hover:bg-field-600 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-4 h-4" aria-hidden="true" />
                <span>{busy ? 'Waiting for Device Biometrics…' : 'Register First Organizer Passkey'}</span>
              </button>
            </form>
          ) : (
            <div className="mt-6 space-y-5">
              <p className="text-sm text-ink-muted leading-relaxed">
                Sign in once with your <strong className="text-ink">{activeOrgName}</strong> organizer passkey—your browser will stay logged in for 30 days.
              </p>

              <button
                type="button"
                onClick={() => void handlePasskeyLogin()}
                disabled={busy}
                className="w-full min-h-[48px] px-4 py-3 rounded-lg bg-field-800 dark:bg-field-700 text-white text-sm font-semibold hover:bg-field-700 dark:hover:bg-field-600 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Fingerprint className="w-5 h-5" aria-hidden="true" />
                <span>{busy ? 'Verifying Passkey…' : 'Sign In with Passkey'}</span>
              </button>
            </div>
          )}

          {displayedError && (
            <div
              role="alert"
              className="mt-5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/60 p-4 text-xs sm:text-sm text-red-900 dark:text-red-200 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 text-red-700 dark:text-red-300 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{displayedError}</span>
              </div>

              {iframeBlocked && (
                <div className="pt-2 border-t border-red-200 dark:border-red-800/60 flex flex-wrap items-center gap-2">
                  <a
                    href={adminUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-field-800 dark:bg-field-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-field-700 dark:hover:bg-field-600"
                  >
                    <span>Open /admin in New Tab</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopyAdminUrl()}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-surface border border-red-200 dark:border-red-800/60 text-xs font-semibold text-red-900 dark:text-red-200 inline-flex items-center gap-1.5 hover:bg-red-100 dark:hover:bg-red-900/40 cursor-pointer"
                  >
                    {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedUrl ? 'Copied Link' : 'Copy Admin URL'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {isInIframe && !iframeBlocked && (
            <p className="mt-5 text-xs text-ink-muted leading-relaxed">
              Note: If your browser blocks biometrics inside an embedded preview frame,{' '}
              <a
                href={adminUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-field-800 dark:text-field-300 font-semibold underline underline-offset-2"
              >
                open /admin in its own tab
              </a>{' '}
              to use Face ID, Touch ID, or a hardware passkey.
            </p>
          )}
          </div>
        </div>
      </div>

      <p className="text-center text-xs text-ink-muted mt-8">
        {activeOrgSubtitle} · WebAuthn FIDO2 Passkey Protected
      </p>
    </div>
  );
}
