import { useEffect, useState } from 'react';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import type { AuthStatusResponse } from '../shared/types.ts';
import { BobcatsCrest } from './BobcatsCrest.tsx';
import { ArrowLeft, Check, Copy, ExternalLink, Fingerprint, KeyRound, ShieldAlert } from 'lucide-react';

interface AdminPasskeyGateProps {
  onAuthenticated: (token: string, passkeyLabel: string) => void;
  onNavigateHome: () => void;
}

export function AdminPasskeyGate({ onAuthenticated, onNavigateHome }: AdminPasskeyGateProps) {
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [deviceLabel, setDeviceLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [iframeBlocked, setIframeBlocked] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
  const adminUrl = typeof window !== 'undefined' ? window.location.href : '/admin';

  useEffect(() => {
    let active = true;
    fetch('/api/auth/status')
      .then((res) => res.json() as Promise<AuthStatusResponse>)
      .then((data) => {
        if (active) {
          setStatus(data);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setError('Could not check passkey authentication status.');
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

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
        return 'Passkey prompt was canceled or timed out. Click the button again to retry.';
      }
      return msg;
    }
    return 'Passkey authentication failed.';
  }

  async function handleRegisterFirstPasskey(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setIframeBlocked(false);

    try {
      const optRes = await fetch('/api/auth/passkey/register-options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: deviceLabel.trim() || 'Organizer Device' }),
      });
      const optData = await optRes.json();
      if (!optRes.ok) {
        throw new Error(optData.error || 'Could not start passkey registration.');
      }

      const attestation = await startRegistration({ optionsJSON: optData.options });

      const verifyRes = await fetch('/api/auth/passkey/register-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: optData.challengeId,
          response: attestation,
        }),
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok || !verifyData.token) {
        throw new Error(verifyData.error || 'Passkey verification failed.');
      }

      onAuthenticated(verifyData.token, verifyData.label || 'Organizer Device');
    } catch (err) {
      setError(describeWebAuthnError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handlePasskeyLogin() {
    setBusy(true);
    setError(null);
    setIframeBlocked(false);

    try {
      const optRes = await fetch('/api/auth/passkey/login-options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const optData = await optRes.json();
      if (!optRes.ok) {
        throw new Error(optData.error || 'Could not start passkey sign-in.');
      }

      const assertion = await startAuthentication({ optionsJSON: optData.options });

      const verifyRes = await fetch('/api/auth/passkey/login-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: optData.challengeId,
          response: assertion,
        }),
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok || !verifyData.token) {
        throw new Error(verifyData.error || 'Passkey sign-in failed.');
      }

      onAuthenticated(verifyData.token, verifyData.passkeyLabel || 'Organizer');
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

  return (
    <div className="min-h-screen bg-chalk flex flex-col justify-between px-4 py-8">
      <div className="max-w-md w-full mx-auto">
        <button
          type="button"
          onClick={onNavigateHome}
          className="inline-flex items-center gap-2 text-sm font-medium text-ink-muted hover:text-field-800 transition-colors min-h-[44px] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Back to Public Board</span>
        </button>

        <div className="mt-4 rounded-2xl bg-white border border-hairline p-6 sm:p-8">
          <div className="flex items-center gap-4">
            <BobcatsCrest className="w-14 h-14 border border-hairline p-1" />
            <div>
              <p className="text-xs font-medium text-field-800">Bobcats Organizer Console</p>
              <h1 className="font-display text-3xl font-bold text-ink tracking-tight">
                Admin Passkey Login
              </h1>
            </div>
          </div>

          {loading ? (
            <div className="mt-6 space-y-3" aria-busy="true">
              <div className="h-4 bg-chalk rounded w-3/4 animate-pulse" />
              <div className="h-12 bg-chalk rounded-lg animate-pulse" />
            </div>
          ) : status && !status.hasPasskeys ? (
            <form onSubmit={handleRegisterFirstPasskey} className="mt-6 space-y-5">
              <div className="rounded-xl bg-field-50 border border-field-800/15 p-4 text-xs sm:text-sm text-field-900 leading-relaxed">
                <strong>First-Time Organizer Setup:</strong> No passkeys are registered yet. Register your device passkey (Face ID, Touch ID, Windows Hello, or hardware key) to claim admin access. Once saved, open setup locks automatically and you can add co-organizer passkeys from inside the panel.
              </div>

              <div>
                <label
                  htmlFor="device-label"
                  className="block text-sm font-semibold text-ink mb-1.5"
                >
                  Organizer / Device Label
                </label>
                <input
                  id="device-label"
                  type="text"
                  value={deviceLabel}
                  onChange={(e) => setDeviceLabel(e.target.value)}
                  placeholder="e.g. Josh's iPhone or Doug's MacBook"
                  maxLength={60}
                  className="w-full h-11 px-3.5 rounded-lg border border-hairline bg-white text-sm text-ink placeholder:text-ink-muted/65 focus:border-field-800 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[48px] px-4 py-3 rounded-lg bg-field-800 text-white text-sm font-semibold hover:bg-field-700 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-4 h-4" aria-hidden="true" />
                <span>{busy ? 'Waiting for Device Biometrics…' : 'Register First Organizer Passkey'}</span>
              </button>
            </form>
          ) : (
            <div className="mt-6 space-y-5">
              <p className="text-sm text-ink-muted leading-relaxed">
                Verify with a registered organizer passkey (Touch ID, Face ID, or security key) to record square purchases, lock board numbers, and update quarterly scores.
              </p>

              <button
                type="button"
                onClick={() => void handlePasskeyLogin()}
                disabled={busy}
                className="w-full min-h-[48px] px-4 py-3 rounded-lg bg-field-800 text-white text-sm font-semibold hover:bg-field-700 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Fingerprint className="w-5 h-5" aria-hidden="true" />
                <span>{busy ? 'Verifying Passkey…' : 'Sign In with Passkey'}</span>
              </button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-5 rounded-xl bg-red-50 border border-red-200 p-4 text-xs sm:text-sm text-red-900 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>

              {iframeBlocked && (
                <div className="pt-2 border-t border-red-200 flex flex-wrap items-center gap-2">
                  <a
                    href={adminUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-field-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-field-700"
                  >
                    <span>Open /admin in New Tab</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopyAdminUrl()}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white border border-red-200 text-xs font-semibold text-red-900 inline-flex items-center gap-1.5 hover:bg-red-100 cursor-pointer"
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
                className="text-field-800 font-semibold underline underline-offset-2"
              >
                open /admin in its own tab
              </a>{' '}
              to use Face ID, Touch ID, or a hardware passkey.
            </p>
          )}
        </div>
      </div>

      <p className="text-center text-xs text-ink-muted mt-8">
        Bobcats Softball Fundraiser · WebAuthn FIDO2 Passkey Protected
      </p>
    </div>
  );
}
