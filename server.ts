import express from 'express';
import http from 'http';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
  type AuthenticationResponseJSON,
} from '@simplewebauthn/server';
import {
  cryptoShuffle,
  db,
  getAdminOverview,
  getBoardConfig,
  getPublicBoard,
  hashToken,
  resetBoardData,
} from './server/db.ts';
import type { PurchaseMode, QuarterKey } from './src/shared/types.ts';
import {
  fillRemainingAxisNumbers,
  isValidDigit,
  planAmericaModeAssignment,
  type GridCellSnapshot,
} from './src/shared/americaMode.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolvePort(): number {
  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg === '--port' || arg === '-p') {
      const cliPort = Number(process.argv[i + 1]);
      if (Number.isInteger(cliPort) && cliPort > 0) return cliPort;
    } else if (arg.startsWith('--port=')) {
      const cliPort = Number(arg.slice('--port='.length));
      if (Number.isInteger(cliPort) && cliPort > 0) return cliPort;
    }
  }
  if (process.env.NODE_ENV === 'production') {
    const envPort = Number(process.env.PORT);
    if (Number.isInteger(envPort) && envPort > 0) return envPort;
  }
  return 3000;
}

function resolveHost(): string {
  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg === '--host' && process.argv[i + 1]) {
      return process.argv[i + 1];
    }
    if (arg.startsWith('--host=')) {
      const val = arg.slice('--host='.length).trim();
      if (val) return val;
    }
  }
  return '0.0.0.0';
}

const PORT = resolvePort();
const HOST = resolveHost();

interface PendingChallenge {
  challenge: string;
  label?: string;
  inviteTokenHash?: string;
  expiresAt: number;
}

const pendingChallenges = new Map<string, PendingChallenge>();
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const SESSION_COOKIE_NAME = 'bobcats_admin_session';
const SESSION_TTL_DAYS = 30;
const SESSION_MAX_AGE_SECONDS = SESSION_TTL_DAYS * 24 * 60 * 60;
const INVITE_TTL_DAYS = 7;

function cleanupExpiredChallenges(): void {
  const now = Date.now();
  for (const [id, entry] of pendingChallenges.entries()) {
    if (entry.expiresAt <= now) {
      pendingChallenges.delete(id);
    }
  }
}

function getExpectedHost(req: express.Request): string {
  const forwardedHost = req.headers['x-forwarded-host'];
  const rawHost = Array.isArray(forwardedHost)
    ? forwardedHost[0]
    : forwardedHost || req.headers.host || 'localhost:3000';
  return rawHost.split(',')[0].trim();
}

function getWebAuthnOriginAndRpId(req: express.Request): { rpID: string; expectedOrigin: string } {
  const rawHost = getExpectedHost(req);
  const hostNoPort = rawHost.split(':')[0].trim().toLowerCase();

  const forwardedProto = req.headers['x-forwarded-proto'];
  const proto = Array.isArray(forwardedProto)
    ? forwardedProto[0].split(',')[0].trim()
    : (forwardedProto || req.protocol || 'http').split(',')[0].trim();

  const reqOrigin = req.headers.origin;
  if (typeof reqOrigin === 'string') {
    try {
      const parsed = new URL(reqOrigin);
      if (parsed.hostname.toLowerCase() === hostNoPort) {
        return {
          rpID: parsed.hostname,
          expectedOrigin: parsed.origin,
        };
      }
    } catch {
      // Fall back to derived origin below
    }
  }

  return {
    rpID: hostNoPort,
    expectedOrigin: `${proto}://${rawHost}`,
  };
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function setAdminSessionCookie(res: express.Response, rawToken: string): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${SESSION_MAX_AGE_SECONDS}`
  );
}

function clearAdminSessionCookie(res: express.Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
  );
}

function passesCsrfCheck(req: express.Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  if (req.headers['x-requested-with']) {
    return true;
  }
  const origin = req.headers.origin;
  if (typeof origin === 'string') {
    try {
      const parsedOrigin = new URL(origin);
      const expectedHost = getExpectedHost(req).toLowerCase();
      if (
        parsedOrigin.host.toLowerCase() === expectedHost ||
        parsedOrigin.hostname.toLowerCase() === expectedHost.split(':')[0]
      ) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

interface AuthenticatedSession {
  passkeyId: string;
  passkeyLabel: string;
  tokenHash: string;
  viaCookie: boolean;
}

function getSessionFromRequest(req: express.Request): AuthenticatedSession | null {
  const cookies = parseCookies(req.headers.cookie);
  let rawToken = cookies[SESSION_COOKIE_NAME] || '';
  let viaCookie = rawToken.length >= 32;

  if (!viaCookie) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      rawToken = authHeader.slice('Bearer '.length).trim();
      viaCookie = false;
    }
  }

  if (!rawToken || rawToken.length < 32) {
    return null;
  }

  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(`
      SELECT token_hash, passkey_id, passkey_label
      FROM admin_sessions
      WHERE token_hash = ? AND expires_at > datetime('now')
    `)
    .get(tokenHash) as { token_hash: string; passkey_id: string; passkey_label: string } | undefined;

  if (!row) return null;
  return {
    tokenHash: row.token_hash,
    passkeyId: row.passkey_id,
    passkeyLabel: row.passkey_label,
    viaCookie,
  };
}

function requireAdmin(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const session = getSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: 'Organizer passkey authentication required.' });
    return;
  }
  if (session.viaCookie && !passesCsrfCheck(req)) {
    res.status(403).json({ error: 'Cross-site request blocked.' });
    return;
  }
  res.locals.adminSession = session;
  next();
}

function issueAdminSession(passkeyId: string, passkeyLabel: string): string {
  db.prepare("DELETE FROM admin_sessions WHERE expires_at <= datetime('now')").run();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  db.prepare(`
    INSERT INTO admin_sessions (token_hash, passkey_id, passkey_label, expires_at)
    VALUES (?, ?, ?, datetime('now', ?))
  `).run(tokenHash, passkeyId, passkeyLabel, `+${SESSION_TTL_DAYS} days`);
  return rawToken;
}

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '1mb' }));

  // =========================================================================
  // PUBLIC REST API
  // =========================================================================

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/board', (_req, res) => {
    try {
      res.json(getPublicBoard());
    } catch (err) {
      console.error('GET /api/board error:', err);
      res.status(500).json({ error: 'Failed to load board data.' });
    }
  });

  // =========================================================================
  // WEBAUTHN PASSKEY AUTHENTICATION REST API
  // =========================================================================

  app.get('/api/auth/status', (req, res) => {
    const passkeyCount = (db.prepare('SELECT COUNT(*) as cnt FROM admin_passkeys').get() as { cnt: number }).cnt;
    const session = getSessionFromRequest(req);
    res.json({
      hasPasskeys: passkeyCount > 0,
      authenticated: session !== null,
      passkeyLabel: session?.passkeyLabel ?? null,
    });
  });

  app.post('/api/auth/passkey/invite-status', (req, res) => {
    const inviteToken = typeof req.body?.inviteToken === 'string' ? req.body.inviteToken.trim() : '';
    if (!inviteToken || inviteToken.length < 32) {
      res.status(400).json({ valid: false, label: null, error: 'Invalid passkey invite link.' });
      return;
    }

    const tokenHash = hashToken(inviteToken);
    const invite = db
      .prepare(`
        SELECT label, used_at, expires_at
        FROM passkey_invites
        WHERE token_hash = ?
      `)
      .get(tokenHash) as { label: string; used_at: string | null; expires_at: string } | undefined;

    if (!invite) {
      res.status(404).json({
        valid: false,
        label: null,
        error: 'This invite link was not found or has been revoked.',
      });
      return;
    }
    if (invite.used_at) {
      res.status(410).json({
        valid: false,
        label: null,
        error: 'This invite link has already been used. Sign in with your passkey instead.',
      });
      return;
    }

    const activeInvite = db
      .prepare(`
        SELECT label
        FROM passkey_invites
        WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')
      `)
      .get(tokenHash) as { label: string } | undefined;

    if (!activeInvite) {
      res.status(410).json({
        valid: false,
        label: null,
        error: 'This invite link has expired. Ask an organizer for a fresh link.',
      });
      return;
    }

    res.json({ valid: true, label: activeInvite.label });
  });

  app.post('/api/auth/passkey/register-options', async (req, res) => {
    try {
      cleanupExpiredChallenges();
      const existingPasskeys = db
        .prepare('SELECT id, transports_json FROM admin_passkeys')
        .all() as Array<{ id: string; transports_json: string }>;

      const inviteToken =
        typeof req.body?.inviteToken === 'string' ? req.body.inviteToken.trim() : '';
      let label: string;
      let inviteTokenHash: string | undefined;

      if (inviteToken) {
        const candidateHash = hashToken(inviteToken);
        const invite = db
          .prepare(`
            SELECT label
            FROM passkey_invites
            WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')
          `)
          .get(candidateHash) as { label: string } | undefined;

        if (!invite) {
          res.status(403).json({
            error: 'This passkey invite link is invalid, already used, or expired.',
          });
          return;
        }
        label = invite.label;
        inviteTokenHash = candidateHash;
      } else {
        // Without a valid invite link, only first-run bootstrap or an authenticated admin may register.
        if (existingPasskeys.length > 0) {
          const session = getSessionFromRequest(req);
          if (!session) {
            res.status(403).json({
              error:
                'Admin passkey already configured. Use an organizer invite link or sign in first.',
            });
            return;
          }
          if (session.viaCookie && !passesCsrfCheck(req)) {
            res.status(403).json({ error: 'Cross-site request blocked.' });
            return;
          }
        }
        const rawLabel = typeof req.body?.label === 'string' ? req.body.label.trim() : '';
        label = rawLabel.slice(0, 60) || `Organizer Passkey #${existingPasskeys.length + 1}`;
      }

      const { rpID } = getWebAuthnOriginAndRpId(req);

      const options = await generateRegistrationOptions({
        rpName: 'Bobcats Super Bowl Squares',
        rpID,
        userName: `bobcats-admin-${existingPasskeys.length + 1}`,
        userDisplayName: label,
        attestationType: 'none',
        excludeCredentials: existingPasskeys.map((pk) => ({
          id: pk.id,
          transports: JSON.parse(pk.transports_json) as AuthenticatorTransport[],
        })),
        authenticatorSelection: {
          residentKey: 'preferred',
          userVerification: 'preferred',
        },
      });

      const challengeId = crypto.randomBytes(24).toString('hex');
      pendingChallenges.set(challengeId, {
        challenge: options.challenge,
        label,
        inviteTokenHash,
        expiresAt: Date.now() + CHALLENGE_TTL_MS,
      });

      res.json({ challengeId, options });
    } catch (err) {
      console.error('register-options error:', err);
      res.status(500).json({ error: 'Unable to initialize passkey registration.' });
    }
  });

  app.post('/api/auth/passkey/register-verify', async (req, res) => {
    try {
      cleanupExpiredChallenges();
      const challengeId = typeof req.body?.challengeId === 'string' ? req.body.challengeId : '';
      const response = req.body?.response as RegistrationResponseJSON | undefined;

      if (!challengeId || !response) {
        res.status(400).json({ error: 'Missing passkey registration payload.' });
        return;
      }

      const pending = pendingChallenges.get(challengeId);
      pendingChallenges.delete(challengeId);
      if (!pending || pending.expiresAt <= Date.now()) {
        res.status(400).json({ error: 'Registration challenge expired. Please try again.' });
        return;
      }

      const existingCount = (db.prepare('SELECT COUNT(*) as cnt FROM admin_passkeys').get() as { cnt: number }).cnt;
      const session = getSessionFromRequest(req);
      const usingInvite = Boolean(pending.inviteTokenHash);

      if (!usingInvite && existingCount > 0) {
        if (!session) {
          res.status(403).json({
            error: 'Use an organizer invite link or sign in with an existing passkey.',
          });
          return;
        }
        if (session.viaCookie && !passesCsrfCheck(req)) {
          res.status(403).json({ error: 'Cross-site request blocked.' });
          return;
        }
      }

      const { rpID, expectedOrigin } = getWebAuthnOriginAndRpId(req);
      const verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: pending.challenge,
        expectedOrigin,
        expectedRPID: rpID,
        requireUserVerification: false,
      });

      if (!verification.verified || !verification.registrationInfo) {
        res.status(400).json({ error: 'Passkey verification failed.' });
        return;
      }

      const { credential } = verification.registrationInfo;
      const publicKeyBase64 = Buffer.from(credential.publicKey).toString('base64');
      const transportsJson = JSON.stringify(credential.transports ?? []);
      const label = pending.label || 'Organizer Passkey';

      // Atomic check + invite consumption + insert
      const savePasskey = db.transaction(() => {
        if (pending.inviteTokenHash) {
          const consumed = db
            .prepare(`
              UPDATE passkey_invites
              SET used_at = datetime('now')
              WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')
            `)
            .run(pending.inviteTokenHash);
          if (consumed.changes !== 1) {
            throw new Error('INVITE_CONSUMED');
          }
        } else {
          const countNow = (db.prepare('SELECT COUNT(*) as cnt FROM admin_passkeys').get() as { cnt: number }).cnt;
          if (countNow > 0 && !session) {
            throw new Error('ALREADY_CLAIMED');
          }
        }
        db.prepare(`
          INSERT INTO admin_passkeys (id, label, public_key, counter, transports_json, last_used_at)
          VALUES (?, ?, ?, ?, ?, datetime('now'))
        `).run(credential.id, label, publicKeyBase64, credential.counter, transportsJson);
      });

      try {
        savePasskey();
      } catch (txErr) {
        if (txErr instanceof Error && txErr.message === 'ALREADY_CLAIMED') {
          res.status(403).json({ error: 'An admin passkey was already registered.' });
          return;
        }
        if (txErr instanceof Error && txErr.message === 'INVITE_CONSUMED') {
          res.status(410).json({ error: 'This invite link has already been used or expired.' });
          return;
        }
        throw txErr;
      }

      if (!session || usingInvite) {
        const rawToken = issueAdminSession(credential.id, label);
        setAdminSessionCookie(res, rawToken);
      }

      res.status(201).json({
        verified: true,
        label,
      });
    } catch (err) {
      console.error('register-verify error:', err);
      res.status(400).json({ error: 'Could not verify passkey registration.' });
    }
  });

  app.post('/api/auth/passkey/login-options', async (req, res) => {
    try {
      cleanupExpiredChallenges();
      const passkeys = db
        .prepare('SELECT id, transports_json FROM admin_passkeys')
        .all() as Array<{ id: string; transports_json: string }>;

      if (passkeys.length === 0) {
        res.status(404).json({ error: 'No organizer passkeys are registered yet.' });
        return;
      }

      const { rpID } = getWebAuthnOriginAndRpId(req);
      const options = await generateAuthenticationOptions({
        rpID,
        allowCredentials: passkeys.map((pk) => ({
          id: pk.id,
          transports: JSON.parse(pk.transports_json) as AuthenticatorTransport[],
        })),
        userVerification: 'preferred',
      });

      const challengeId = crypto.randomBytes(24).toString('hex');
      pendingChallenges.set(challengeId, {
        challenge: options.challenge,
        expiresAt: Date.now() + CHALLENGE_TTL_MS,
      });

      res.json({ challengeId, options });
    } catch (err) {
      console.error('login-options error:', err);
      res.status(500).json({ error: 'Unable to start passkey sign-in.' });
    }
  });

  app.post('/api/auth/passkey/login-verify', async (req, res) => {
    try {
      cleanupExpiredChallenges();
      const challengeId = typeof req.body?.challengeId === 'string' ? req.body.challengeId : '';
      const response = req.body?.response as AuthenticationResponseJSON | undefined;

      if (!challengeId || !response || typeof response.id !== 'string') {
        res.status(400).json({ error: 'Missing passkey login payload.' });
        return;
      }

      const pending = pendingChallenges.get(challengeId);
      pendingChallenges.delete(challengeId);
      if (!pending || pending.expiresAt <= Date.now()) {
        res.status(400).json({ error: 'Sign-in challenge expired. Please try again.' });
        return;
      }

      const stored = db
        .prepare('SELECT id, label, public_key, counter, transports_json FROM admin_passkeys WHERE id = ?')
        .get(response.id) as
        | { id: string; label: string; public_key: string; counter: number; transports_json: string }
        | undefined;

      if (!stored) {
        res.status(401).json({ error: 'Unrecognized passkey.' });
        return;
      }

      const { rpID, expectedOrigin } = getWebAuthnOriginAndRpId(req);
      const verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: pending.challenge,
        expectedOrigin,
        expectedRPID: rpID,
        credential: {
          id: stored.id,
          publicKey: new Uint8Array(Buffer.from(stored.public_key, 'base64')),
          counter: stored.counter,
          transports: JSON.parse(stored.transports_json) as AuthenticatorTransport[],
        },
        requireUserVerification: false,
      });

      if (!verification.verified) {
        res.status(401).json({ error: 'Passkey verification failed.' });
        return;
      }

      db.prepare(`
        UPDATE admin_passkeys
        SET counter = ?, last_used_at = datetime('now')
        WHERE id = ?
      `).run(verification.authenticationInfo.newCounter, stored.id);

      const rawToken = issueAdminSession(stored.id, stored.label);
      setAdminSessionCookie(res, rawToken);

      res.json({
        verified: true,
        passkeyLabel: stored.label,
      });
    } catch (err) {
      console.error('login-verify error:', err);
      res.status(401).json({ error: 'Passkey sign-in failed.' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    const session = getSessionFromRequest(req);
    if (session?.viaCookie && !passesCsrfCheck(req)) {
      res.status(403).json({ error: 'Cross-site request blocked.' });
      return;
    }
    if (session) {
      db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(session.tokenHash);
    }
    clearAdminSessionCookie(res);
    res.json({ ok: true });
  });

  // =========================================================================
  // PROTECTED ORGANIZER ADMIN REST API
  // =========================================================================

  app.get('/api/admin/overview', requireAdmin, (_req, res) => {
    try {
      res.json(getAdminOverview());
    } catch (err) {
      console.error('GET /api/admin/overview error:', err);
      res.status(500).json({ error: 'Failed to load admin dashboard.' });
    }
  });

  app.post('/api/admin/purchases', requireAdmin, (req, res) => {
    try {
      const body = req.body ?? {};
      const purchaseMode: PurchaseMode =
        body.purchaseMode === 'america_mode' ? 'america_mode' : 'standard';

      const supporterIdInput =
        typeof body.supporterId === 'number' && Number.isInteger(body.supporterId)
          ? body.supporterId
          : null;
      const supporterName = typeof body.supporterName === 'string' ? body.supporterName.trim() : '';
      const supporterContact = typeof body.supporterContact === 'string' ? body.supporterContact.trim() : '';
      const paymentMethod =
        typeof body.paymentMethod === 'string' && ['Venmo', 'Cash', 'Other'].includes(body.paymentMethod)
          ? body.paymentMethod
          : 'Venmo';
      const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 240) : '';

      if (!supporterIdInput && !supporterName) {
        res.status(400).json({ error: 'Provide a supporter name or select a returning supporter.' });
        return;
      }

      const config = getBoardConfig();
      const amountDollars = Number(body.amountPaidDollars);
      const amountPaidCents = Math.round(amountDollars * 100);
      if (!Number.isFinite(amountPaidCents) || amountPaidCents <= 0) {
        res.status(400).json({ error: 'Donation / payment amount must be greater than $0.' });
        return;
      }

      let requestedSquareCount = Number(body.squareCount);
      if (purchaseMode === 'america_mode') {
        requestedSquareCount = 1;
      } else {
        if (!Number.isInteger(requestedSquareCount) || requestedSquareCount < 1 || requestedSquareCount > 100) {
          res.status(400).json({ error: 'Square count must be a whole number between 1 and 100.' });
          return;
        }
      }

      const teamADigitRaw = body.teamADigit !== undefined ? Number(body.teamADigit) : NaN;
      const teamBDigitRaw = body.teamBDigit !== undefined ? Number(body.teamBDigit) : NaN;
      if (purchaseMode === 'america_mode') {
        if (!isValidDigit(teamADigitRaw) || !isValidDigit(teamBDigitRaw)) {
          res.status(400).json({
            error: `Select valid last score digits (0–9) for both ${config.teamAName} and ${config.teamBName}.`,
          });
          return;
        }
      }

      const executePurchase = db.transaction(() => {
        const currentConfig = getBoardConfig();
        let resolvedSupporterId: number;
        if (supporterIdInput !== null) {
          const existingSup = db
            .prepare('SELECT id FROM supporters WHERE id = ?')
            .get(supporterIdInput) as { id: number } | undefined;
          if (!existingSup) {
            throw new Error('SUPPORTER_NOT_FOUND');
          }
          resolvedSupporterId = existingSup.id;
        } else {
          const ins = db
            .prepare('INSERT INTO supporters (name, contact) VALUES (?, ?)')
            .run(supporterName.slice(0, 80), supporterContact.slice(0, 120));
          resolvedSupporterId = Number(ins.lastInsertRowid);
        }

        let chosenSquares: Array<{ id: number; row_index: number; col_index: number }> = [];
        let revealedDigits: {
          teamADigit: number;
          teamBDigit: number;
          newlyRevealedCol: boolean;
          newlyRevealedRow: boolean;
        } | null = null;
        let relocatedStandardSquare: {
          supporterName: string | null;
          from: { rowIndex: number; colIndex: number };
          to: { rowIndex: number; colIndex: number };
        } | null = null;
        let americaPlan: ReturnType<typeof planAmericaModeAssignment> | null = null;

        if (purchaseMode === 'america_mode') {
          const allSquaresRows = db
            .prepare(`
              SELECT
                sq.id,
                sq.row_index,
                sq.col_index,
                sq.supporter_id,
                sup.name AS supporter_name,
                sq.transaction_id,
                sq.purchase_mode,
                sq.assigned_at
              FROM squares sq
              LEFT JOIN supporters sup ON sup.id = sq.supporter_id
            `)
            .all() as Array<{
              id: number;
              row_index: number;
              col_index: number;
              supporter_id: number | null;
              supporter_name: string | null;
              transaction_id: number | null;
              purchase_mode: PurchaseMode | null;
              assigned_at: string | null;
            }>;

          const snapshots: GridCellSnapshot[] = allSquaresRows.map((sq) => ({
            id: sq.id,
            rowIndex: sq.row_index,
            colIndex: sq.col_index,
            supporterId: sq.supporter_id,
            supporterName: sq.supporter_name,
            transactionId: sq.transaction_id,
            purchaseMode: sq.purchase_mode,
            assignedAt: sq.assigned_at,
          }));

          americaPlan = planAmericaModeAssignment({
            teamADigit: teamADigitRaw,
            teamBDigit: teamBDigitRaw,
            colNumbers: currentConfig.colNumbers,
            rowNumbers: currentConfig.rowNumbers,
            numbersLocked: currentConfig.numbersLocked,
            squares: snapshots,
            shuffle: cryptoShuffle,
          });

          if (!americaPlan.ok) {
            throw new Error(
              `AMERICA_CONFLICT:${americaPlan.code}:${americaPlan.ownerName ?? ''}`
            );
          }

          chosenSquares = [
            {
              id: americaPlan.plan.targetCell.id,
              row_index: americaPlan.plan.targetCell.rowIndex,
              col_index: americaPlan.plan.targetCell.colIndex,
            },
          ];
          revealedDigits = {
            teamADigit: americaPlan.plan.teamADigit,
            teamBDigit: americaPlan.plan.teamBDigit,
            newlyRevealedCol: americaPlan.plan.newlyRevealedCol,
            newlyRevealedRow: americaPlan.plan.newlyRevealedRow,
          };
        } else {
          const openSquares = db
            .prepare('SELECT id, row_index, col_index FROM squares WHERE supporter_id IS NULL')
            .all() as Array<{ id: number; row_index: number; col_index: number }>;

          if (openSquares.length < requestedSquareCount) {
            throw new Error(`INSUFFICIENT_SQUARES:${openSquares.length}`);
          }
          chosenSquares = cryptoShuffle(openSquares).slice(0, requestedSquareCount);
        }

        // Payout split rule:
        // Regular squares: potSplitPercent% (default 50%) of base square value goes to Prize Pot,
        // remaining 50% + any extra donation above base square cost goes to Bobcats.
        // America Mode: 100% goes to the Bobcats fundraiser!
        let potCents = 0;
        if (purchaseMode === 'standard') {
          const baseValueCents = chosenSquares.length * currentConfig.squarePriceCents;
          const rawPotCents = Math.round((baseValueCents * currentConfig.potSplitPercent) / 100);
          potCents = Math.min(amountPaidCents, rawPotCents);
        }
        const organizerCents = amountPaidCents - potCents;

        const txRes = db
          .prepare(`
            INSERT INTO transactions (
              supporter_id, purchase_mode, square_count, amount_paid_cents,
              pot_cents, organizer_cents, payment_method, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            resolvedSupporterId,
            purchaseMode,
            chosenSquares.length,
            amountPaidCents,
            potCents,
            organizerCents,
            paymentMethod,
            notes
          );

        const transactionId = Number(txRes.lastInsertRowid);

        if (purchaseMode === 'america_mode' && americaPlan && americaPlan.ok) {
          const { plan } = americaPlan;
          if (plan.relocation) {
            const { fromCell, toOpenCell } = plan.relocation;
            db.prepare(`
              UPDATE squares
              SET supporter_id = ?, transaction_id = ?, purchase_mode = ?, assigned_at = ?
              WHERE id = ? AND supporter_id IS NULL
            `).run(
              fromCell.supporterId,
              fromCell.transactionId ?? null,
              fromCell.purchaseMode ?? 'standard',
              fromCell.assignedAt ?? null,
              toOpenCell.id
            );
            relocatedStandardSquare = {
              supporterName: fromCell.supporterName ?? null,
              from: { rowIndex: fromCell.rowIndex, colIndex: fromCell.colIndex },
              to: { rowIndex: toOpenCell.rowIndex, colIndex: toOpenCell.colIndex },
            };
          }

          db.prepare(`
            UPDATE squares
            SET supporter_id = ?, transaction_id = ?, purchase_mode = 'america_mode', assigned_at = datetime('now')
            WHERE id = ?
          `).run(resolvedSupporterId, transactionId, plan.targetCell.id);

          if (plan.newlyRevealedCol || plan.newlyRevealedRow) {
            db.prepare(`
              UPDATE board_config
              SET col_numbers_json = ?, row_numbers_json = ?, updated_at = datetime('now')
              WHERE id = 1
            `).run(
              JSON.stringify(plan.nextColNumbers),
              JSON.stringify(plan.nextRowNumbers)
            );
          }
        } else {
          const assignStmt = db.prepare(`
            UPDATE squares
            SET supporter_id = ?, transaction_id = ?, purchase_mode = ?, assigned_at = datetime('now')
            WHERE id = ?
          `);
          for (const sq of chosenSquares) {
            assignStmt.run(resolvedSupporterId, transactionId, purchaseMode, sq.id);
          }
        }

        return {
          transactionId,
          assignedSquares: chosenSquares.map((sq) => ({
            rowIndex: sq.row_index,
            colIndex: sq.col_index,
          })),
          revealedDigits,
          relocatedStandardSquare,
        };
      });

      const result = executePurchase();
      res.status(201).json({
        ...result,
        overview: getAdminOverview(),
      });
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === 'SUPPORTER_NOT_FOUND') {
          res.status(404).json({ error: 'Selected returning supporter was not found.' });
          return;
        }
        if (err.message.startsWith('AMERICA_CONFLICT:')) {
          const [, code, ownerName] = err.message.split(':');
          if (code === 'taken_america_mode') {
            res.status(409).json({
              error: ownerName
                ? `That score ending was already claimed via America Mode by ${ownerName}.`
                : 'That score ending was already claimed via America Mode.',
            });
            return;
          }
          if (code === 'taken_locked') {
            res.status(409).json({
              error: ownerName
                ? `That score square is already owned by ${ownerName} and axis numbers are locked.`
                : 'That score square is already claimed and axis numbers are locked.',
            });
            return;
          }
          res.status(409).json({
            error: 'No open squares remain on the board for this America Mode score combination.',
          });
          return;
        }
        if (err.message.startsWith('INSUFFICIENT_SQUARES:')) {
          const rem = err.message.split(':')[1];
          res.status(409).json({ error: `Only ${rem} open square(s) remain on the grid.` });
          return;
        }
      }
      console.error('POST /api/admin/purchases error:', err);
      res.status(500).json({ error: 'Failed to record supporter purchase.' });
    }
  });

  app.put('/api/admin/scores', requireAdmin, (req, res) => {
    try {
      const scoresInput = Array.isArray(req.body?.quarters) ? req.body.quarters : null;
      if (!scoresInput) {
        res.status(400).json({ error: 'Expected quarters array in request body.' });
        return;
      }

      const validQuarters = new Set<QuarterKey>(['Q1', 'Q2', 'Q3', 'Q4']);
      const updateStmt = db.prepare(`
        UPDATE quarter_scores
        SET team_a_score = ?, team_b_score = ?, is_finalized = ?, updated_at = datetime('now')
        WHERE quarter = ?
      `);

      const saveScores = db.transaction(() => {
        for (const item of scoresInput) {
          if (!item || !validQuarters.has(item.quarter)) {
            throw new Error('INVALID_QUARTER');
          }
          const aScore =
            item.teamAScore === null || item.teamAScore === '' || item.teamAScore === undefined
              ? null
              : Number(item.teamAScore);
          const bScore =
            item.teamBScore === null || item.teamBScore === '' || item.teamBScore === undefined
              ? null
              : Number(item.teamBScore);

          if (
            (aScore !== null && (!Number.isInteger(aScore) || aScore < 0 || aScore > 999)) ||
            (bScore !== null && (!Number.isInteger(bScore) || bScore < 0 || bScore > 999))
          ) {
            throw new Error('INVALID_SCORE');
          }

          const isFinalized = item.isFinalized ? 1 : 0;
          updateStmt.run(aScore, bScore, isFinalized, item.quarter);
        }
      });

      saveScores();
      res.json({ overview: getAdminOverview() });
    } catch (err) {
      if (err instanceof Error && (err.message === 'INVALID_QUARTER' || err.message === 'INVALID_SCORE')) {
        res.status(400).json({ error: 'Scores must be valid non-negative whole numbers.' });
        return;
      }
      console.error('PUT /api/admin/scores error:', err);
      res.status(500).json({ error: 'Failed to update quarter scores.' });
    }
  });

  app.post('/api/admin/numbers/randomize', requireAdmin, (_req, res) => {
    try {
      const config = getBoardConfig();
      if (config.numbersLocked) {
        res.status(409).json({ error: 'Axis numbers are already drawn and locked for this board.' });
        return;
      }

      const colNumbers = fillRemainingAxisNumbers(config.colNumbers, cryptoShuffle);
      const rowNumbers = fillRemainingAxisNumbers(config.rowNumbers, cryptoShuffle);

      db.prepare(`
        UPDATE board_config
        SET numbers_locked = 1, col_numbers_json = ?, row_numbers_json = ?, updated_at = datetime('now')
        WHERE id = 1
      `).run(JSON.stringify(colNumbers), JSON.stringify(rowNumbers));

      res.json({ overview: getAdminOverview() });
    } catch (err) {
      console.error('POST /api/admin/numbers/randomize error:', err);
      res.status(500).json({ error: 'Failed to randomize and lock axis numbers.' });
    }
  });

  app.put('/api/admin/settings', requireAdmin, (req, res) => {
    try {
      const b = req.body ?? {};
      const teamAName = typeof b.teamAName === 'string' ? b.teamAName.trim().slice(0, 40) : '';
      const teamBName = typeof b.teamBName === 'string' ? b.teamBName.trim().slice(0, 40) : '';
      const squarePriceCents = Math.round(Number(b.squarePriceDollars) * 100);
      const americaModePriceCents = Math.round(Number(b.americaModePriceDollars) * 100);
      const potSplitPercent = Math.round(Number(b.potSplitPercent));
      const venmoHandle = typeof b.venmoHandle === 'string' ? b.venmoHandle.trim().slice(0, 50) : '';
      const venmoUrl = typeof b.venmoUrl === 'string' ? b.venmoUrl.trim().slice(0, 200) : '';
      const contactPrimary = typeof b.contactPrimary === 'string' ? b.contactPrimary.trim().slice(0, 60) : '';
      const contactSecondary = typeof b.contactSecondary === 'string' ? b.contactSecondary.trim().slice(0, 60) : '';
      const q1Pct = Math.round(Number(b.q1Pct));
      const q2Pct = Math.round(Number(b.q2Pct));
      const q3Pct = Math.round(Number(b.q3Pct));
      const q4Pct = Math.round(Number(b.q4Pct));

      if (!teamAName || !teamBName) {
        res.status(400).json({ error: 'Both team names are required.' });
        return;
      }
      if (!Number.isFinite(squarePriceCents) || squarePriceCents < 100) {
        res.status(400).json({ error: 'Square price must be at least $1.' });
        return;
      }
      if (!Number.isFinite(americaModePriceCents) || americaModePriceCents < squarePriceCents) {
        res.status(400).json({ error: 'America Mode price must be at least the regular square price.' });
        return;
      }
      if (!Number.isFinite(potSplitPercent) || potSplitPercent < 0 || potSplitPercent > 100) {
        res.status(400).json({ error: 'Prize pot split must be between 0% and 100%.' });
        return;
      }
      if (!venmoHandle || !isSafeHttpsUrl(venmoUrl)) {
        res.status(400).json({ error: 'Provide a valid Venmo handle and https:// Venmo link.' });
        return;
      }
      if (
        [q1Pct, q2Pct, q3Pct, q4Pct].some((v) => !Number.isFinite(v) || v < 0 || v > 100) ||
        q1Pct + q2Pct + q3Pct + q4Pct !== 100
      ) {
        res.status(400).json({ error: 'Quarter payout percentages must add up to exactly 100%.' });
        return;
      }

      db.prepare(`
        UPDATE board_config
        SET
          team_a_name = ?,
          team_b_name = ?,
          square_price_cents = ?,
          america_mode_price_cents = ?,
          pot_split_percent = ?,
          venmo_handle = ?,
          venmo_url = ?,
          contact_primary = ?,
          contact_secondary = ?,
          q1_pct = ?,
          q2_pct = ?,
          q3_pct = ?,
          q4_pct = ?,
          updated_at = datetime('now')
        WHERE id = 1
      `).run(
        teamAName,
        teamBName,
        squarePriceCents,
        americaModePriceCents,
        potSplitPercent,
        venmoHandle,
        venmoUrl,
        contactPrimary || 'Doug Smith',
        contactSecondary || 'Josh Lindsay',
        q1Pct,
        q2Pct,
        q3Pct,
        q4Pct
      );

      res.json({ overview: getAdminOverview() });
    } catch (err) {
      console.error('PUT /api/admin/settings error:', err);
      res.status(500).json({ error: 'Failed to save fundraiser settings.' });
    }
  });

  app.post('/api/admin/passkeys/invites', requireAdmin, (req, res) => {
    try {
      const rawLabel = typeof req.body?.label === 'string' ? req.body.label.trim() : '';
      if (!rawLabel) {
        res.status(400).json({ error: 'Enter a name for the passkey (for example, "Doug Smith").' });
        return;
      }
      const label = rawLabel.slice(0, 60);
      const inviteId = crypto.randomBytes(8).toString('hex');
      const rawInviteToken = crypto.randomBytes(24).toString('hex');
      const tokenHash = hashToken(rawInviteToken);

      db.prepare("DELETE FROM passkey_invites WHERE expires_at <= datetime('now')").run();
      db.prepare(`
        INSERT INTO passkey_invites (id, token_hash, label, expires_at)
        VALUES (?, ?, ?, datetime('now', ?))
      `).run(inviteId, tokenHash, label, `+${INVITE_TTL_DAYS} days`);

      const { expectedOrigin } = getWebAuthnOriginAndRpId(req);
      const inviteUrl = `${expectedOrigin}/admin?invite=${rawInviteToken}`;

      res.status(201).json({
        inviteId,
        label,
        inviteUrl,
        overview: getAdminOverview(),
      });
    } catch (err) {
      console.error('POST /api/admin/passkeys/invites error:', err);
      res.status(500).json({ error: 'Failed to create passkey invite link.' });
    }
  });

  app.delete('/api/admin/passkeys/invites/:id', requireAdmin, (req, res) => {
    try {
      const targetId = req.params.id;
      const result = db.prepare('DELETE FROM passkey_invites WHERE id = ?').run(targetId);
      if (result.changes === 0) {
        res.status(404).json({ error: 'Invite link not found.' });
        return;
      }
      res.json({ overview: getAdminOverview() });
    } catch (err) {
      console.error('DELETE /api/admin/passkeys/invites error:', err);
      res.status(500).json({ error: 'Failed to revoke invite link.' });
    }
  });

  app.delete('/api/admin/passkeys/:id', requireAdmin, (req, res) => {
    try {
      const targetId = req.params.id;
      const total = (db.prepare('SELECT COUNT(*) as cnt FROM admin_passkeys').get() as { cnt: number }).cnt;
      if (total <= 1) {
        res.status(400).json({ error: 'Cannot delete the last remaining organizer passkey.' });
        return;
      }
      const result = db.prepare('DELETE FROM admin_passkeys WHERE id = ?').run(targetId);
      if (result.changes === 0) {
        res.status(404).json({ error: 'Passkey not found.' });
        return;
      }
      res.json({ overview: getAdminOverview() });
    } catch (err) {
      console.error('DELETE /api/admin/passkeys error:', err);
      res.status(500).json({ error: 'Failed to remove passkey.' });
    }
  });

  app.post('/api/admin/board/reset', requireAdmin, (_req, res) => {
    try {
      resetBoardData();
      res.json({ overview: getAdminOverview() });
    } catch (err) {
      console.error('POST /api/admin/board/reset error:', err);
      res.status(500).json({ error: 'Failed to reset board data.' });
    }
  });

  // =========================================================================
  // VITE DEV MIDDLEWARE / STATIC PRODUCTION SPA SERVING
  // =========================================================================

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const viteReady = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          allowedHosts: true,
          hmr: { server: httpServer },
          watch: disableHmr ? null : undefined,
        },
        appType: 'spa',
      })
    );

    viteReady.catch((err) => {
      console.error('Fatal Vite middleware startup error:', err);
      process.exit(1);
    });

    app.use((req, res, next) => {
      viteReady
        .then((vite) => {
          vite.middlewares(req, res, next);
        })
        .catch(next);
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.on('error', (err) => {
    console.error(`HTTP server error on ${HOST}:${PORT}:`, err);
    process.exit(1);
  });

  httpServer.listen(PORT, HOST, () => {
    console.log(`Bobcats Super Bowl Squares server running on http://${HOST}:${PORT}`);
  });

  const shutdown = () => {
    httpServer.close(() => {
      try {
        db.close();
      } catch {
        // Ignore close errors during shutdown
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 1500).unref();
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
