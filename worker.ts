import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import type {
  AdminOverviewResponse,
  BoardConfig,
  BoardStats,
  PasskeyRecord,
  PublicBoardResponse,
  PurchaseMode,
  QuarterKey,
  QuarterResult,
  SquareCell,
  SupporterRecord,
  TopSupporter,
  TransactionRecord,
} from './src/shared/types.ts';
import {
  fillRemainingAxisNumbers,
  isValidDigit,
  parseAxisNumbersJson,
  planAmericaModeAssignment,
  type GridCellSnapshot,
} from './src/shared/americaMode.ts';

// Minimal Cloudflare Workers D1 / Assets ambient types (avoids conflicts with @types/node)
interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: {
    changes?: number;
    last_row_id?: number;
  };
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<unknown>;
}

interface AssetsFetcher {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  ASSETS: AssetsFetcher;
  superbowl: D1Database;
}

const QUARTER_LABELS: Record<QuarterKey, string> = {
  Q1: '1st Quarter',
  Q2: 'Halftime',
  Q3: '3rd Quarter',
  Q4: 'Final Score',
};

const SESSION_COOKIE_NAME = 'bobcats_admin_session';
const SESSION_TTL_DAYS = 30;
const SESSION_MAX_AGE_SECONDS = SESSION_TTL_DAYS * 24 * 60 * 60;
const CHALLENGE_TTL_MINUTES = 5;
const INVITE_TTL_DAYS = 7;

let schemaInitialized = false;

function json(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function isHttpsRequest(request: Request): boolean {
  const forwardedProto = request.headers.get('x-forwarded-proto');
  if (forwardedProto) {
    return forwardedProto.split(',')[0].trim().toLowerCase() === 'https';
  }
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return true;
  }
}

function buildSessionCookieHeader(request: Request, rawToken: string): string {
  const secureAttr = isHttpsRequest(request) ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly${secureAttr}; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}`;
}

function buildClearSessionCookieHeader(request: Request): string {
  const secureAttr = isHttpsRequest(request) ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly${secureAttr}; SameSite=Lax; Max-Age=0`;
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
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

function passesCsrfCheck(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  if (request.headers.get('x-requested-with')) {
    return true;
  }
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      const parsedOrigin = new URL(origin);
      const reqUrl = new URL(request.url);
      if (parsedOrigin.host.toLowerCase() === reqUrl.host.toLowerCase()) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function secureRandomInt(maxExclusive: number): number {
  const maxUint32 = 0x100000000;
  const limit = maxUint32 - (maxUint32 % maxExclusive);
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) {
      return buf[0] % maxExclusive;
    }
  }
}

function cryptoShuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = secureRandomInt(i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function getWebAuthnOriginAndRpId(request: Request): { rpID: string; expectedOrigin: string } {
  const url = new URL(request.url);
  const reqOrigin = request.headers.get('origin');
  if (reqOrigin) {
    try {
      const parsed = new URL(reqOrigin);
      if (parsed.hostname.toLowerCase() === url.hostname.toLowerCase()) {
        return { rpID: parsed.hostname, expectedOrigin: parsed.origin };
      }
    } catch {
      // fall through
    }
  }
  return { rpID: url.hostname, expectedOrigin: url.origin };
}

async function ensureDatabaseReady(db: D1Database): Promise<void> {
  if (schemaInitialized) return;

  await db.batch([
    db.prepare(`
      CREATE TABLE IF NOT EXISTS board_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        team_a_name TEXT NOT NULL DEFAULT 'Kansas City',
        team_b_name TEXT NOT NULL DEFAULT 'Philadelphia',
        square_price_cents INTEGER NOT NULL DEFAULT 2000,
        america_mode_price_cents INTEGER NOT NULL DEFAULT 10000,
        pot_split_percent INTEGER NOT NULL DEFAULT 50,
        numbers_locked INTEGER NOT NULL DEFAULT 0,
        col_numbers_json TEXT,
        row_numbers_json TEXT,
        venmo_handle TEXT NOT NULL DEFAULT '@BobcatsSoftball',
        venmo_url TEXT NOT NULL DEFAULT 'https://venmo.com/u/BobcatsSoftball',
        contact_primary TEXT NOT NULL DEFAULT 'Doug Smith',
        contact_secondary TEXT NOT NULL DEFAULT 'Josh Lindsay',
        q1_pct INTEGER NOT NULL DEFAULT 15,
        q2_pct INTEGER NOT NULL DEFAULT 25,
        q3_pct INTEGER NOT NULL DEFAULT 20,
        q4_pct INTEGER NOT NULL DEFAULT 40,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS supporters (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        contact TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        supporter_id INTEGER NOT NULL,
        purchase_mode TEXT NOT NULL CHECK (purchase_mode IN ('standard', 'america_mode')),
        square_count INTEGER NOT NULL CHECK (square_count >= 1),
        amount_paid_cents INTEGER NOT NULL CHECK (amount_paid_cents >= 0),
        pot_cents INTEGER NOT NULL CHECK (pot_cents >= 0),
        organizer_cents INTEGER NOT NULL CHECK (organizer_cents >= 0),
        payment_method TEXT NOT NULL DEFAULT 'Venmo',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (supporter_id) REFERENCES supporters(id)
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS squares (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        row_index INTEGER NOT NULL CHECK (row_index >= 0 AND row_index <= 9),
        col_index INTEGER NOT NULL CHECK (col_index >= 0 AND col_index <= 9),
        supporter_id INTEGER,
        transaction_id INTEGER,
        purchase_mode TEXT CHECK (purchase_mode IN ('standard', 'america_mode')),
        effective_from_quarter INTEGER NOT NULL DEFAULT 1,
        assigned_at TEXT,
        UNIQUE(row_index, col_index),
        FOREIGN KEY (supporter_id) REFERENCES supporters(id),
        FOREIGN KEY (transaction_id) REFERENCES transactions(id)
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS quarter_scores (
        quarter TEXT PRIMARY KEY CHECK (quarter IN ('Q1', 'Q2', 'Q3', 'Q4')),
        team_a_score INTEGER,
        team_b_score INTEGER,
        is_finalized INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS admin_passkeys (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        public_key TEXT NOT NULL,
        counter INTEGER NOT NULL DEFAULT 0,
        transports_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_used_at TEXT
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS admin_sessions (
        token_hash TEXT PRIMARY KEY,
        passkey_id TEXT NOT NULL,
        passkey_label TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        expires_at TEXT NOT NULL,
        FOREIGN KEY (passkey_id) REFERENCES admin_passkeys(id) ON DELETE CASCADE
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS webauthn_challenges (
        id TEXT PRIMARY KEY,
        challenge TEXT NOT NULL,
        label TEXT NOT NULL DEFAULT '',
        expires_at TEXT NOT NULL
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS passkey_invites (
        id TEXT PRIMARY KEY,
        token_hash TEXT UNIQUE NOT NULL,
        label TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        expires_at TEXT NOT NULL,
        used_at TEXT
      )
    `),
    db.prepare('INSERT OR IGNORE INTO board_config (id) VALUES (1)'),
    db.prepare("INSERT OR IGNORE INTO quarter_scores (quarter) VALUES ('Q1'), ('Q2'), ('Q3'), ('Q4')"),
    db.prepare(`
      WITH RECURSIVE digits(n) AS (
        SELECT 0
        UNION ALL
        SELECT n + 1 FROM digits WHERE n < 9
      )
      INSERT OR IGNORE INTO squares (row_index, col_index)
      SELECT r.n, c.n FROM digits r CROSS JOIN digits c
    `),
  ]);

  schemaInitialized = true;
}

interface RawConfigRow {
  team_a_name: string;
  team_b_name: string;
  square_price_cents: number;
  america_mode_price_cents: number;
  pot_split_percent: number;
  numbers_locked: number;
  col_numbers_json: string | null;
  row_numbers_json: string | null;
  venmo_handle: string;
  venmo_url: string;
  contact_primary: string;
  contact_secondary: string;
  q1_pct: number;
  q2_pct: number;
  q3_pct: number;
  q4_pct: number;
}

async function getBoardConfig(db: D1Database): Promise<BoardConfig> {
  const row = await db.prepare('SELECT * FROM board_config WHERE id = 1').first<RawConfigRow>();
  if (!row) {
    throw new Error('Board configuration missing.');
  }
  return {
    teamAName: row.team_a_name,
    teamBName: row.team_b_name,
    squarePriceCents: row.square_price_cents,
    americaModePriceCents: row.america_mode_price_cents,
    potSplitPercent: row.pot_split_percent,
    numbersLocked: row.numbers_locked === 1,
    colNumbers: parseAxisNumbersJson(row.col_numbers_json),
    rowNumbers: parseAxisNumbersJson(row.row_numbers_json),
    venmoHandle: row.venmo_handle,
    venmoUrl: row.venmo_url,
    contactPrimary: row.contact_primary,
    contactSecondary: row.contact_secondary,
    q1Pct: row.q1_pct,
    q2Pct: row.q2_pct,
    q3Pct: row.q3_pct,
    q4Pct: row.q4_pct,
  };
}

async function getPublicBoard(db: D1Database): Promise<PublicBoardResponse> {
  const config = await getBoardConfig(db);

  const [squaresRes, totalsRow, quartersRes, topRes] = await Promise.all([
    db
      .prepare(`
        SELECT
          sq.id,
          sq.row_index,
          sq.col_index,
          sq.supporter_id,
          sup.name AS supporter_name,
          sq.purchase_mode,
          sq.assigned_at
        FROM squares sq
        LEFT JOIN supporters sup ON sup.id = sq.supporter_id
        ORDER BY sq.row_index ASC, sq.col_index ASC
      `)
      .all<{
        id: number;
        row_index: number;
        col_index: number;
        supporter_id: number | null;
        supporter_name: string | null;
        purchase_mode: PurchaseMode | null;
        assigned_at: string | null;
      }>(),
    db
      .prepare(`
        SELECT
          COALESCE(SUM(amount_paid_cents), 0) AS total_collected,
          COALESCE(SUM(pot_cents), 0) AS total_pot,
          COALESCE(SUM(organizer_cents), 0) AS total_organizer
        FROM transactions
      `)
      .first<{
        total_collected: number;
        total_pot: number;
        total_organizer: number;
      }>(),
    db
      .prepare('SELECT quarter, team_a_score, team_b_score, is_finalized FROM quarter_scores ORDER BY quarter ASC')
      .all<{
        quarter: QuarterKey;
        team_a_score: number | null;
        team_b_score: number | null;
        is_finalized: number;
      }>(),
    db
      .prepare(`
        SELECT
          s.id AS supporter_id,
          s.name,
          COALESCE((SELECT COUNT(*) FROM squares sq WHERE sq.supporter_id = s.id), 0) AS total_squares,
          COALESCE((SELECT COUNT(*) FROM squares sq WHERE sq.supporter_id = s.id AND sq.purchase_mode = 'standard'), 0) AS standard_squares,
          COALESCE((SELECT COUNT(*) FROM squares sq WHERE sq.supporter_id = s.id AND sq.purchase_mode = 'america_mode'), 0) AS america_mode_squares,
          COALESCE((SELECT SUM(t.amount_paid_cents) FROM transactions t WHERE t.supporter_id = s.id), 0) AS total_donated_cents
        FROM supporters s
        WHERE EXISTS (SELECT 1 FROM transactions t WHERE t.supporter_id = s.id)
        ORDER BY total_donated_cents DESC, total_squares DESC, s.name ASC
        LIMIT 15
      `)
      .all<{
        supporter_id: number;
        name: string;
        total_squares: number;
        standard_squares: number;
        america_mode_squares: number;
        total_donated_cents: number;
      }>(),
  ]);

  const rawSquares = squaresRes.results;
  let squaresSold = 0;
  let standardSquaresSold = 0;
  let americaModeSquaresSold = 0;
  const squareLookup = new Map<string, (typeof rawSquares)[number]>();

  for (const sq of rawSquares) {
    squareLookup.set(`${sq.row_index}-${sq.col_index}`, sq);
    if (sq.supporter_id !== null) {
      squaresSold++;
      if (sq.purchase_mode === 'america_mode') {
        americaModeSquaresSold++;
      } else {
        standardSquaresSold++;
      }
    }
  }

  const stats: BoardStats = {
    totalSquares: 100,
    squaresSold,
    squaresRemaining: 100 - squaresSold,
    standardSquaresSold,
    americaModeSquaresSold,
    totalCollectedCents: totalsRow?.total_collected ?? 0,
    prizePotCents: totalsRow?.total_pot ?? 0,
    organizerNetCents: totalsRow?.total_organizer ?? 0,
  };

  const pctByQuarter: Record<QuarterKey, number> = {
    Q1: config.q1Pct,
    Q2: config.q2Pct,
    Q3: config.q3Pct,
    Q4: config.q4Pct,
  };

  const winningMap = new Map<string, QuarterKey[]>();
  const quarters: QuarterResult[] = quartersRes.results.map((q) => {
    const payoutPercent = pctByQuarter[q.quarter];
    const prizeCents = Math.round((stats.prizePotCents * payoutPercent) / 100);
    const hasScores = q.team_a_score !== null && q.team_b_score !== null;
    const teamADigit = hasScores ? q.team_a_score! % 10 : null;
    const teamBDigit = hasScores ? q.team_b_score! % 10 : null;

    let winningSquare: QuarterResult['winningSquare'] = null;
    if (hasScores && config.numbersLocked && config.colNumbers && config.rowNumbers) {
      const colIndex = config.colNumbers.indexOf(teamADigit!);
      const rowIndex = config.rowNumbers.indexOf(teamBDigit!);
      if (rowIndex >= 0 && colIndex >= 0) {
        const key = `${rowIndex}-${colIndex}`;
        const cell = squareLookup.get(key);
        if (cell) {
          winningSquare = {
            rowIndex,
            colIndex,
            supporterId: cell.supporter_id,
            supporterName: cell.supporter_name,
            purchaseMode: cell.purchase_mode,
          };
          const existing = winningMap.get(key) ?? [];
          existing.push(q.quarter);
          winningMap.set(key, existing);
        }
      }
    }

    return {
      quarter: q.quarter,
      label: QUARTER_LABELS[q.quarter],
      payoutPercent,
      teamAScore: q.team_a_score,
      teamBScore: q.team_b_score,
      teamADigit,
      teamBDigit,
      isFinalized: q.is_finalized === 1,
      prizeCents,
      winningSquare,
    };
  });

  const squares: SquareCell[] = rawSquares.map((sq) => ({
    id: sq.id,
    rowIndex: sq.row_index,
    colIndex: sq.col_index,
    supporterId: sq.supporter_id,
    supporterName: sq.supporter_name,
    purchaseMode: sq.purchase_mode,
    assignedAt: sq.assigned_at,
    winningQuarters: winningMap.get(`${sq.row_index}-${sq.col_index}`) ?? [],
  }));

  const topSupporters: TopSupporter[] = topRes.results.map((r) => ({
    supporterId: r.supporter_id,
    name: r.name,
    totalSquares: r.total_squares,
    standardSquares: r.standard_squares,
    americaModeSquares: r.america_mode_squares,
    totalDonatedCents: r.total_donated_cents,
  }));

  return { config, stats, squares, quarters, topSupporters };
}

async function getAdminOverview(db: D1Database): Promise<AdminOverviewResponse> {
  const [board, supportersRes, transactionsRes, assignedRes, passkeysRes, invitesRes] = await Promise.all([
    getPublicBoard(db),
    db
      .prepare(`
        SELECT
          s.id,
          s.name,
          s.contact,
          s.created_at,
          COALESCE((SELECT COUNT(*) FROM squares sq WHERE sq.supporter_id = s.id), 0) AS total_squares,
          COALESCE((SELECT SUM(t.amount_paid_cents) FROM transactions t WHERE t.supporter_id = s.id), 0) AS total_donated_cents
        FROM supporters s
        ORDER BY s.name ASC
      `)
      .all<{
        id: number;
        name: string;
        contact: string;
        created_at: string;
        total_squares: number;
        total_donated_cents: number;
      }>(),
    db
      .prepare(`
        SELECT
          t.id,
          t.supporter_id,
          s.name AS supporter_name,
          s.contact AS supporter_contact,
          t.purchase_mode,
          t.square_count,
          t.amount_paid_cents,
          t.pot_cents,
          t.organizer_cents,
          t.payment_method,
          t.notes,
          t.created_at
        FROM transactions t
        JOIN supporters s ON s.id = t.supporter_id
        ORDER BY t.created_at DESC, t.id DESC
      `)
      .all<{
        id: number;
        supporter_id: number;
        supporter_name: string;
        supporter_contact: string;
        purchase_mode: PurchaseMode;
        square_count: number;
        amount_paid_cents: number;
        pot_cents: number;
        organizer_cents: number;
        payment_method: string;
        notes: string;
        created_at: string;
      }>(),
    db
      .prepare(`
        SELECT transaction_id, row_index, col_index
        FROM squares
        WHERE transaction_id IS NOT NULL
        ORDER BY row_index ASC, col_index ASC
      `)
      .all<{ transaction_id: number; row_index: number; col_index: number }>(),
    db
      .prepare('SELECT id, label, created_at, last_used_at FROM admin_passkeys ORDER BY created_at ASC')
      .all<{ id: string; label: string; created_at: string; last_used_at: string | null }>(),
    db
      .prepare(`
        SELECT id, label, created_at, expires_at
        FROM passkey_invites
        WHERE used_at IS NULL AND expires_at > datetime('now')
        ORDER BY created_at DESC
      `)
      .all<{ id: string; label: string; created_at: string; expires_at: string }>(),
  ]);

  const sqByTx = new Map<number, Array<{ rowIndex: number; colIndex: number }>>();
  for (const r of assignedRes.results) {
    const arr = sqByTx.get(r.transaction_id) ?? [];
    arr.push({ rowIndex: r.row_index, colIndex: r.col_index });
    sqByTx.set(r.transaction_id, arr);
  }

  const supporters: SupporterRecord[] = supportersRes.results.map((s) => ({
    id: s.id,
    name: s.name,
    contact: s.contact,
    createdAt: s.created_at,
    totalSquares: s.total_squares,
    totalDonatedCents: s.total_donated_cents,
  }));

  const transactions: TransactionRecord[] = transactionsRes.results.map((t) => ({
    id: t.id,
    supporterId: t.supporter_id,
    supporterName: t.supporter_name,
    supporterContact: t.supporter_contact,
    purchaseMode: t.purchase_mode,
    squareCount: t.square_count,
    amountPaidCents: t.amount_paid_cents,
    potCents: t.pot_cents,
    organizerCents: t.organizer_cents,
    paymentMethod: t.payment_method,
    notes: t.notes,
    createdAt: t.created_at,
    assignedSquares: sqByTx.get(t.id) ?? [],
  }));

  const passkeys: PasskeyRecord[] = passkeysRes.results.map((p) => ({
    id: p.id,
    label: p.label,
    createdAt: p.created_at,
    lastUsedAt: p.last_used_at,
  }));

  const invites = invitesRes.results.map((inv) => ({
    id: inv.id,
    label: inv.label,
    createdAt: inv.created_at,
    expiresAt: inv.expires_at,
  }));

  return { ...board, supporters, transactions, passkeys, invites };
}

interface AdminSession {
  tokenHash: string;
  passkeyId: string;
  passkeyLabel: string;
  viaCookie: boolean;
}

async function getSessionFromRequest(db: D1Database, request: Request): Promise<AdminSession | null> {
  const cookies = parseCookies(request.headers.get('cookie'));
  let rawToken = cookies[SESSION_COOKIE_NAME] || '';
  let viaCookie = rawToken.length >= 32;

  if (!viaCookie) {
    const authHeader = request.headers.get('authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      rawToken = authHeader.slice('Bearer '.length).trim();
      viaCookie = false;
    }
  }

  if (!rawToken || rawToken.length < 32) return null;

  const tokenHash = await sha256Hex(rawToken);
  const row = await db
    .prepare(`
      SELECT token_hash, passkey_id, passkey_label
      FROM admin_sessions
      WHERE token_hash = ? AND expires_at > datetime('now')
    `)
    .bind(tokenHash)
    .first<{ token_hash: string; passkey_id: string; passkey_label: string }>();

  if (!row) return null;
  return {
    tokenHash: row.token_hash,
    passkeyId: row.passkey_id,
    passkeyLabel: row.passkey_label,
    viaCookie,
  };
}

async function issueAdminSession(db: D1Database, passkeyId: string, passkeyLabel: string): Promise<string> {
  const rawToken = randomHex(32);
  const tokenHash = await sha256Hex(rawToken);
  await db.batch([
    db.prepare("DELETE FROM admin_sessions WHERE expires_at <= datetime('now')"),
    db
      .prepare(`
        INSERT INTO admin_sessions (token_hash, passkey_id, passkey_label, expires_at)
        VALUES (?, ?, ?, datetime('now', ?))
      `)
      .bind(tokenHash, passkeyId, passkeyLabel, `+${SESSION_TTL_DAYS} days`),
  ]);
  return rawToken;
}

async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await request.json();
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const method = request.method.toUpperCase();

    if (!pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    if (!env.superbowl) {
      return json(
        { error: 'D1 database binding "superbowl" is missing in wrangler.toml.' },
        500
      );
    }

    try {
      await ensureDatabaseReady(env.superbowl);
      const db = env.superbowl;

      // =====================================================================
      // PUBLIC BOARD API
      // =====================================================================
      if (pathname === '/api/board' && method === 'GET') {
        return json(await getPublicBoard(db));
      }

      // =====================================================================
      // WEBAUTHN PASSKEY AUTH API
      // =====================================================================
      if (pathname === '/api/auth/status' && method === 'GET') {
        const countRow = await db
          .prepare('SELECT COUNT(*) as cnt FROM admin_passkeys')
          .first<{ cnt: number }>();
        const session = await getSessionFromRequest(db, request);
        return json({
          hasPasskeys: (countRow?.cnt ?? 0) > 0,
          authenticated: session !== null,
          passkeyLabel: session?.passkeyLabel ?? null,
        });
      }

      if (pathname === '/api/auth/passkey/invite-status' && method === 'POST') {
        const body = await readJsonBody(request);
        const inviteToken = typeof body.inviteToken === 'string' ? body.inviteToken.trim() : '';
        if (!inviteToken || inviteToken.length < 32) {
          return json({ valid: false, label: null, error: 'Invalid passkey invite link.' }, 400);
        }

        const tokenHash = await sha256Hex(inviteToken);
        const invite = await db
          .prepare('SELECT label, used_at FROM passkey_invites WHERE token_hash = ?')
          .bind(tokenHash)
          .first<{ label: string; used_at: string | null }>();

        if (!invite) {
          return json(
            { valid: false, label: null, error: 'This invite link was not found or has been revoked.' },
            404
          );
        }
        if (invite.used_at) {
          return json(
            {
              valid: false,
              label: null,
              error: 'This invite link has already been used. Sign in with your passkey instead.',
            },
            410
          );
        }

        const activeInvite = await db
          .prepare(`
            SELECT label
            FROM passkey_invites
            WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')
          `)
          .bind(tokenHash)
          .first<{ label: string }>();

        if (!activeInvite) {
          return json(
            {
              valid: false,
              label: null,
              error: 'This invite link has expired. Ask an organizer for a fresh link.',
            },
            410
          );
        }

        return json({ valid: true, label: activeInvite.label });
      }

      if (pathname === '/api/auth/passkey/register-options' && method === 'POST') {
        const existingRes = await db
          .prepare('SELECT id, transports_json FROM admin_passkeys')
          .all<{ id: string; transports_json: string }>();
        const existingPasskeys = existingRes.results;

        const body = await readJsonBody(request);
        const inviteToken = typeof body.inviteToken === 'string' ? body.inviteToken.trim() : '';
        let label: string;
        let inviteTokenHash: string | null = null;

        if (inviteToken) {
          const candidateHash = await sha256Hex(inviteToken);
          const invite = await db
            .prepare(`
              SELECT label
              FROM passkey_invites
              WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')
            `)
            .bind(candidateHash)
            .first<{ label: string }>();

          if (!invite) {
            return json(
              { error: 'This passkey invite link is invalid, already used, or expired.' },
              403
            );
          }
          label = invite.label;
          inviteTokenHash = candidateHash;
        } else {
          if (existingPasskeys.length > 0) {
            const session = await getSessionFromRequest(db, request);
            if (!session) {
              return json(
                {
                  error:
                    'Admin passkey already configured. Use an organizer invite link or sign in first.',
                },
                403
              );
            }
            if (session.viaCookie && !passesCsrfCheck(request)) {
              return json({ error: 'Cross-site request blocked.' }, 403);
            }
          }
          const rawLabel = typeof body.label === 'string' ? body.label.trim() : '';
          label = rawLabel.slice(0, 60) || `Organizer Passkey #${existingPasskeys.length + 1}`;
        }

        const { rpID } = getWebAuthnOriginAndRpId(request);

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

        // Store label + optional inviteTokenHash cleanly in existing label column as JSON envelope
        const challengeMeta = JSON.stringify({ label, inviteTokenHash });
        const challengeId = randomHex(24);
        await db.batch([
          db.prepare("DELETE FROM webauthn_challenges WHERE expires_at <= datetime('now')"),
          db
            .prepare(`
              INSERT INTO webauthn_challenges (id, challenge, label, expires_at)
              VALUES (?, ?, ?, datetime('now', ?))
            `)
            .bind(challengeId, options.challenge, challengeMeta, `+${CHALLENGE_TTL_MINUTES} minutes`),
        ]);

        return json({ challengeId, options });
      }

      if (pathname === '/api/auth/passkey/register-verify' && method === 'POST') {
        const body = await readJsonBody(request);
        const challengeId = typeof body.challengeId === 'string' ? body.challengeId : '';
        const response = body.response as RegistrationResponseJSON | undefined;

        if (!challengeId || !response) {
          return json({ error: 'Missing passkey registration payload.' }, 400);
        }

        const pending = await db
          .prepare(`
            SELECT challenge, label
            FROM webauthn_challenges
            WHERE id = ? AND expires_at > datetime('now')
          `)
          .bind(challengeId)
          .first<{ challenge: string; label: string }>();

        await db.prepare('DELETE FROM webauthn_challenges WHERE id = ?').bind(challengeId).run();

        if (!pending) {
          return json({ error: 'Registration challenge expired. Please try again.' }, 400);
        }

        let label = pending.label || 'Organizer Passkey';
        let inviteTokenHash: string | null = null;
        try {
          const parsedMeta = JSON.parse(pending.label) as {
            label?: string;
            inviteTokenHash?: string | null;
          };
          if (parsedMeta && typeof parsedMeta === 'object' && typeof parsedMeta.label === 'string') {
            label = parsedMeta.label;
            inviteTokenHash = parsedMeta.inviteTokenHash ?? null;
          }
        } catch {
          // Plain string label fallback
        }

        const session = await getSessionFromRequest(db, request);
        const countRow = await db
          .prepare('SELECT COUNT(*) as cnt FROM admin_passkeys')
          .first<{ cnt: number }>();

        if (!inviteTokenHash && (countRow?.cnt ?? 0) > 0) {
          if (!session) {
            return json(
              { error: 'Use an organizer invite link or sign in with an existing passkey.' },
              403
            );
          }
          if (session.viaCookie && !passesCsrfCheck(request)) {
            return json({ error: 'Cross-site request blocked.' }, 403);
          }
        }

        const { rpID, expectedOrigin } = getWebAuthnOriginAndRpId(request);
        const verification = await verifyRegistrationResponse({
          response,
          expectedChallenge: pending.challenge,
          expectedOrigin,
          expectedRPID: rpID,
          requireUserVerification: false,
        });

        if (!verification.verified || !verification.registrationInfo) {
          return json({ error: 'Passkey verification failed.' }, 400);
        }

        const { credential } = verification.registrationInfo;
        const publicKeyBase64 = uint8ToBase64(credential.publicKey);
        const transportsJson = JSON.stringify(credential.transports ?? []);

        if (inviteTokenHash) {
          const consumed = await db
            .prepare(`
              UPDATE passkey_invites
              SET used_at = datetime('now')
              WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')
            `)
            .bind(inviteTokenHash)
            .run();
          if ((consumed.meta.changes ?? 0) !== 1) {
            return json({ error: 'This invite link has already been used or expired.' }, 410);
          }
          await db
            .prepare(`
              INSERT INTO admin_passkeys (id, label, public_key, counter, transports_json, last_used_at)
              VALUES (?, ?, ?, ?, ?, datetime('now'))
            `)
            .bind(credential.id, label, publicKeyBase64, credential.counter, transportsJson)
            .run();
        } else if (!session) {
          // Atomic first-run guard: only inserts if zero passkeys exist at commit time
          const insertRes = await db
            .prepare(`
              INSERT INTO admin_passkeys (id, label, public_key, counter, transports_json, last_used_at)
              SELECT ?, ?, ?, ?, ?, datetime('now')
              WHERE NOT EXISTS (SELECT 1 FROM admin_passkeys)
            `)
            .bind(credential.id, label, publicKeyBase64, credential.counter, transportsJson)
            .run();
          if ((insertRes.meta.changes ?? 0) === 0) {
            return json({ error: 'An admin passkey was already registered.' }, 403);
          }
        } else {
          await db
            .prepare(`
              INSERT INTO admin_passkeys (id, label, public_key, counter, transports_json, last_used_at)
              VALUES (?, ?, ?, ?, ?, datetime('now'))
            `)
            .bind(credential.id, label, publicKeyBase64, credential.counter, transportsJson)
            .run();
        }

        const headers: Record<string, string> = {};
        if (!session || Boolean(inviteTokenHash)) {
          const rawToken = await issueAdminSession(db, credential.id, label);
          headers['Set-Cookie'] = buildSessionCookieHeader(request, rawToken);
        }

        return json({ verified: true, label }, 201, headers);
      }

      if (pathname === '/api/auth/passkey/login-options' && method === 'POST') {
        const passkeysRes = await db
          .prepare('SELECT id, transports_json FROM admin_passkeys')
          .all<{ id: string; transports_json: string }>();

        if (passkeysRes.results.length === 0) {
          return json({ error: 'No organizer passkeys are registered yet.' }, 404);
        }

        const { rpID } = getWebAuthnOriginAndRpId(request);
        const options = await generateAuthenticationOptions({
          rpID,
          allowCredentials: passkeysRes.results.map((pk) => ({
            id: pk.id,
            transports: JSON.parse(pk.transports_json) as AuthenticatorTransport[],
          })),
          userVerification: 'preferred',
        });

        const challengeId = randomHex(24);
        await db.batch([
          db.prepare("DELETE FROM webauthn_challenges WHERE expires_at <= datetime('now')"),
          db
            .prepare(`
              INSERT INTO webauthn_challenges (id, challenge, label, expires_at)
              VALUES (?, ?, '', datetime('now', ?))
            `)
            .bind(challengeId, options.challenge, `+${CHALLENGE_TTL_MINUTES} minutes`),
        ]);

        return json({ challengeId, options });
      }

      if (pathname === '/api/auth/passkey/login-verify' && method === 'POST') {
        const body = await readJsonBody(request);
        const challengeId = typeof body.challengeId === 'string' ? body.challengeId : '';
        const response = body.response as AuthenticationResponseJSON | undefined;

        if (!challengeId || !response || typeof response.id !== 'string') {
          return json({ error: 'Missing passkey login payload.' }, 400);
        }

        const pending = await db
          .prepare(`
            SELECT challenge
            FROM webauthn_challenges
            WHERE id = ? AND expires_at > datetime('now')
          `)
          .bind(challengeId)
          .first<{ challenge: string }>();

        await db.prepare('DELETE FROM webauthn_challenges WHERE id = ?').bind(challengeId).run();

        if (!pending) {
          return json({ error: 'Sign-in challenge expired. Please try again.' }, 400);
        }

        const stored = await db
          .prepare('SELECT id, label, public_key, counter, transports_json FROM admin_passkeys WHERE id = ?')
          .bind(response.id)
          .first<{
            id: string;
            label: string;
            public_key: string;
            counter: number;
            transports_json: string;
          }>();

        if (!stored) {
          return json({ error: 'Unrecognized passkey.' }, 401);
        }

        const { rpID, expectedOrigin } = getWebAuthnOriginAndRpId(request);
        const verification = await verifyAuthenticationResponse({
          response,
          expectedChallenge: pending.challenge,
          expectedOrigin,
          expectedRPID: rpID,
          credential: {
            id: stored.id,
            publicKey: base64ToUint8(stored.public_key),
            counter: stored.counter,
            transports: JSON.parse(stored.transports_json) as AuthenticatorTransport[],
          },
          requireUserVerification: false,
        });

        if (!verification.verified) {
          return json({ error: 'Passkey verification failed.' }, 401);
        }

        await db
          .prepare(`
            UPDATE admin_passkeys
            SET counter = ?, last_used_at = datetime('now')
            WHERE id = ?
          `)
          .bind(verification.authenticationInfo.newCounter, stored.id)
          .run();

        const rawToken = await issueAdminSession(db, stored.id, stored.label);
        return json(
          { verified: true, passkeyLabel: stored.label },
          200,
          { 'Set-Cookie': buildSessionCookieHeader(request, rawToken) }
        );
      }

      if (pathname === '/api/auth/logout' && method === 'POST') {
        const session = await getSessionFromRequest(db, request);
        if (session?.viaCookie && !passesCsrfCheck(request)) {
          return json({ error: 'Cross-site request blocked.' }, 403);
        }
        if (session) {
          await db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').bind(session.tokenHash).run();
        }
        return json({ ok: true }, 200, { 'Set-Cookie': buildClearSessionCookieHeader(request) });
      }

      // =====================================================================
      // PROTECTED ADMIN API
      // =====================================================================
      if (pathname.startsWith('/api/admin/')) {
        const session = await getSessionFromRequest(db, request);
        if (!session) {
          return json({ error: 'Organizer passkey authentication required.' }, 401);
        }
        if (session.viaCookie && !passesCsrfCheck(request)) {
          return json({ error: 'Cross-site request blocked.' }, 403);
        }

        if (pathname === '/api/admin/overview' && method === 'GET') {
          return json(await getAdminOverview(db));
        }

        if (pathname === '/api/admin/purchases' && method === 'POST') {
          const body = await readJsonBody(request);
          const purchaseMode: PurchaseMode =
            body.purchaseMode === 'america_mode' ? 'america_mode' : 'standard';

          const supporterIdInput =
            typeof body.supporterId === 'number' && Number.isInteger(body.supporterId)
              ? body.supporterId
              : null;
          const supporterName = typeof body.supporterName === 'string' ? body.supporterName.trim() : '';
          const supporterContact =
            typeof body.supporterContact === 'string' ? body.supporterContact.trim() : '';
          const paymentMethod =
            typeof body.paymentMethod === 'string' &&
            ['Venmo', 'Cash', 'Other'].includes(body.paymentMethod)
              ? body.paymentMethod
              : 'Venmo';
          const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 240) : '';

          if (!supporterIdInput && !supporterName) {
            return json({ error: 'Provide a supporter name or select a returning supporter.' }, 400);
          }

          const config = await getBoardConfig(db);
          const amountPaidCents = Math.round(Number(body.amountPaidDollars) * 100);
          if (!Number.isFinite(amountPaidCents) || amountPaidCents <= 0) {
            return json({ error: 'Donation / payment amount must be greater than $0.' }, 400);
          }

          let requestedSquareCount = Number(body.squareCount);
          if (purchaseMode === 'america_mode') {
            requestedSquareCount = 1;
          } else if (
            !Number.isInteger(requestedSquareCount) ||
            requestedSquareCount < 1 ||
            requestedSquareCount > 100
          ) {
            return json({ error: 'Square count must be a whole number between 1 and 100.' }, 400);
          }

          const teamADigitRaw = body.teamADigit !== undefined ? Number(body.teamADigit) : NaN;
          const teamBDigitRaw = body.teamBDigit !== undefined ? Number(body.teamBDigit) : NaN;
          if (purchaseMode === 'america_mode') {
            if (!isValidDigit(teamADigitRaw) || !isValidDigit(teamBDigitRaw)) {
              return json(
                {
                  error: `Select valid last score digits (0–9) for both ${config.teamAName} and ${config.teamBName}.`,
                },
                400
              );
            }
          }

          let chosenSquares: Array<{ id: number; row_index: number; col_index: number }> = [];
          let americaPlan: ReturnType<typeof planAmericaModeAssignment> | null = null;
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

          if (purchaseMode === 'america_mode') {
            const allSquaresRes = await db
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
              .all<{
                id: number;
                row_index: number;
                col_index: number;
                supporter_id: number | null;
                supporter_name: string | null;
                transaction_id: number | null;
                purchase_mode: PurchaseMode | null;
                assigned_at: string | null;
              }>();

            const snapshots: GridCellSnapshot[] = allSquaresRes.results.map((sq) => ({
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
              colNumbers: config.colNumbers,
              rowNumbers: config.rowNumbers,
              numbersLocked: config.numbersLocked,
              squares: snapshots,
              shuffle: cryptoShuffle,
            });

            if (!americaPlan.ok) {
              if (americaPlan.code === 'taken_america_mode') {
                return json(
                  {
                    error: americaPlan.ownerName
                      ? `That score ending was already claimed via America Mode by ${americaPlan.ownerName}.`
                      : 'That score ending was already claimed via America Mode.',
                  },
                  409
                );
              }
              if (americaPlan.code === 'taken_locked') {
                return json(
                  {
                    error: americaPlan.ownerName
                      ? `That score square is already owned by ${americaPlan.ownerName} and axis numbers are locked.`
                      : 'That score square is already claimed and axis numbers are locked.',
                  },
                  409
                );
              }
              return json(
                { error: 'No open squares remain on the board for this America Mode score combination.' },
                409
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
            const openRes = await db
              .prepare('SELECT id, row_index, col_index FROM squares WHERE supporter_id IS NULL')
              .all<{ id: number; row_index: number; col_index: number }>();
            if (openRes.results.length < requestedSquareCount) {
              return json(
                { error: `Only ${openRes.results.length} open square(s) remain on the grid.` },
                409
              );
            }
            chosenSquares = cryptoShuffle(openRes.results).slice(0, requestedSquareCount);
          }

          let resolvedSupporterId: number;
          if (supporterIdInput !== null) {
            const existingSup = await db
              .prepare('SELECT id FROM supporters WHERE id = ?')
              .bind(supporterIdInput)
              .first<{ id: number }>();
            if (!existingSup) {
              return json({ error: 'Selected returning supporter was not found.' }, 404);
            }
            resolvedSupporterId = existingSup.id;
          } else {
            const ins = await db
              .prepare('INSERT INTO supporters (name, contact) VALUES (?, ?)')
              .bind(supporterName.slice(0, 80), supporterContact.slice(0, 120))
              .run();
            resolvedSupporterId = Number(ins.meta.last_row_id);
          }

          let potCents = 0;
          if (purchaseMode === 'standard') {
            const baseValueCents = chosenSquares.length * config.squarePriceCents;
            const rawPotCents = Math.round((baseValueCents * config.potSplitPercent) / 100);
            potCents = Math.min(amountPaidCents, rawPotCents);
          }
          const organizerCents = amountPaidCents - potCents;

          const txInsert = await db
            .prepare(`
              INSERT INTO transactions (
                supporter_id, purchase_mode, square_count, amount_paid_cents,
                pot_cents, organizer_cents, payment_method, notes
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `)
            .bind(
              resolvedSupporterId,
              purchaseMode,
              chosenSquares.length,
              amountPaidCents,
              potCents,
              organizerCents,
              paymentMethod,
              notes
            )
            .run();
          const transactionId = Number(txInsert.meta.last_row_id);

          if (purchaseMode === 'america_mode' && americaPlan && americaPlan.ok) {
            const { plan } = americaPlan;
            const batchStmts: D1PreparedStatement[] = [];
            let expectedSquareChanges = 1;

            if (plan.relocation) {
              const { fromCell, toOpenCell } = plan.relocation;
              expectedSquareChanges = 2;
              batchStmts.push(
                db
                  .prepare(`
                    UPDATE squares
                    SET supporter_id = ?, transaction_id = ?, purchase_mode = ?, assigned_at = ?
                    WHERE id = ? AND supporter_id IS NULL
                  `)
                  .bind(
                    fromCell.supporterId,
                    fromCell.transactionId ?? null,
                    fromCell.purchaseMode ?? 'standard',
                    fromCell.assignedAt ?? null,
                    toOpenCell.id
                  ),
                db
                  .prepare(`
                    UPDATE squares
                    SET supporter_id = ?, transaction_id = ?, purchase_mode = 'america_mode', assigned_at = datetime('now')
                    WHERE id = ? AND supporter_id = ? AND purchase_mode = 'standard'
                  `)
                  .bind(resolvedSupporterId, transactionId, fromCell.id, fromCell.supporterId)
              );
              relocatedStandardSquare = {
                supporterName: fromCell.supporterName ?? null,
                from: { rowIndex: fromCell.rowIndex, colIndex: fromCell.colIndex },
                to: { rowIndex: toOpenCell.rowIndex, colIndex: toOpenCell.colIndex },
              };
            } else {
              batchStmts.push(
                db
                  .prepare(`
                    UPDATE squares
                    SET supporter_id = ?, transaction_id = ?, purchase_mode = 'america_mode', assigned_at = datetime('now')
                    WHERE id = ? AND supporter_id IS NULL
                  `)
                  .bind(resolvedSupporterId, transactionId, plan.targetCell.id)
              );
            }

            if (plan.newlyRevealedCol || plan.newlyRevealedRow) {
              batchStmts.push(
                db
                  .prepare(`
                    UPDATE board_config
                    SET col_numbers_json = ?, row_numbers_json = ?, updated_at = datetime('now')
                    WHERE id = 1
                  `)
                  .bind(JSON.stringify(plan.nextColNumbers), JSON.stringify(plan.nextRowNumbers))
              );
            }

            const batchRes = await db.batch(batchStmts);
            const squareChanges = batchRes
              .slice(0, expectedSquareChanges)
              .reduce((acc, r) => acc + (r.meta.changes ?? 0), 0);

            if (squareChanges !== expectedSquareChanges) {
              // Concurrent modification detected; clean up transaction row
              await db.prepare('DELETE FROM transactions WHERE id = ?').bind(transactionId).run();
              return json(
                { error: 'The grid changed during your request. Please retry.' },
                409
              );
            }
          } else {
            const assignResults = await db.batch(
              chosenSquares.map((sq) =>
                db
                  .prepare(`
                    UPDATE squares
                    SET supporter_id = ?, transaction_id = ?, purchase_mode = ?, assigned_at = datetime('now')
                    WHERE id = ? AND supporter_id IS NULL
                  `)
                  .bind(resolvedSupporterId, transactionId, purchaseMode, sq.id)
              )
            );

            const assignedCount = assignResults.reduce((acc, r) => acc + (r.meta.changes ?? 0), 0);
            if (assignedCount !== chosenSquares.length) {
              // Roll back partial assignment if a concurrent request claimed one of the squares
              await db.batch([
                db
                  .prepare(`
                    UPDATE squares
                    SET supporter_id = NULL, transaction_id = NULL, purchase_mode = NULL, assigned_at = NULL
                    WHERE transaction_id = ?
                  `)
                  .bind(transactionId),
                db.prepare('DELETE FROM transactions WHERE id = ?').bind(transactionId),
              ]);
              return json(
                { error: 'A selected square was just claimed by another request. Please try again.' },
                409
              );
            }
          }

          return json(
            {
              transactionId,
              assignedSquares: chosenSquares.map((sq) => ({
                rowIndex: sq.row_index,
                colIndex: sq.col_index,
              })),
              revealedDigits,
              relocatedStandardSquare,
              overview: await getAdminOverview(db),
            },
            201
          );
        }

        if (pathname === '/api/admin/scores' && method === 'PUT') {
          const body = await readJsonBody(request);
          const scoresInput = Array.isArray(body.quarters) ? body.quarters : null;
          if (!scoresInput) {
            return json({ error: 'Expected quarters array in request body.' }, 400);
          }

          const validQuarters = new Set<QuarterKey>(['Q1', 'Q2', 'Q3', 'Q4']);
          const statements: D1PreparedStatement[] = [];

          for (const rawItem of scoresInput) {
            const item = rawItem as Record<string, unknown>;
            if (!item || !validQuarters.has(item.quarter as QuarterKey)) {
              return json({ error: 'Invalid quarter identifier.' }, 400);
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
              return json({ error: 'Scores must be valid non-negative whole numbers.' }, 400);
            }

            statements.push(
              db
                .prepare(`
                  UPDATE quarter_scores
                  SET team_a_score = ?, team_b_score = ?, is_finalized = ?, updated_at = datetime('now')
                  WHERE quarter = ?
                `)
                .bind(aScore, bScore, item.isFinalized ? 1 : 0, item.quarter)
            );
          }

          if (statements.length > 0) {
            await db.batch(statements);
          }
          return json({ overview: await getAdminOverview(db) });
        }

        if (pathname === '/api/admin/numbers/randomize' && method === 'POST') {
          const currentConfig = await getBoardConfig(db);
          if (currentConfig.numbersLocked) {
            return json({ error: 'Axis numbers are already drawn and locked for this board.' }, 409);
          }
          const colNumbers = fillRemainingAxisNumbers(currentConfig.colNumbers, cryptoShuffle);
          const rowNumbers = fillRemainingAxisNumbers(currentConfig.rowNumbers, cryptoShuffle);

          const res = await db
            .prepare(`
              UPDATE board_config
              SET numbers_locked = 1, col_numbers_json = ?, row_numbers_json = ?, updated_at = datetime('now')
              WHERE id = 1 AND numbers_locked = 0
            `)
            .bind(JSON.stringify(colNumbers), JSON.stringify(rowNumbers))
            .run();

          if ((res.meta.changes ?? 0) === 0) {
            return json({ error: 'Axis numbers are already drawn and locked for this board.' }, 409);
          }

          return json({ overview: await getAdminOverview(db) });
        }

        if (pathname === '/api/admin/settings' && method === 'PUT') {
          const b = await readJsonBody(request);
          const teamAName = typeof b.teamAName === 'string' ? b.teamAName.trim().slice(0, 40) : '';
          const teamBName = typeof b.teamBName === 'string' ? b.teamBName.trim().slice(0, 40) : '';
          const squarePriceCents = Math.round(Number(b.squarePriceDollars) * 100);
          const americaModePriceCents = Math.round(Number(b.americaModePriceDollars) * 100);
          const potSplitPercent = Math.round(Number(b.potSplitPercent));
          const venmoHandle = typeof b.venmoHandle === 'string' ? b.venmoHandle.trim().slice(0, 50) : '';
          const venmoUrl = typeof b.venmoUrl === 'string' ? b.venmoUrl.trim().slice(0, 200) : '';
          const contactPrimary =
            typeof b.contactPrimary === 'string' ? b.contactPrimary.trim().slice(0, 60) : '';
          const contactSecondary =
            typeof b.contactSecondary === 'string' ? b.contactSecondary.trim().slice(0, 60) : '';
          const q1Pct = Math.round(Number(b.q1Pct));
          const q2Pct = Math.round(Number(b.q2Pct));
          const q3Pct = Math.round(Number(b.q3Pct));
          const q4Pct = Math.round(Number(b.q4Pct));

          if (!teamAName || !teamBName) {
            return json({ error: 'Both team names are required.' }, 400);
          }
          if (!Number.isFinite(squarePriceCents) || squarePriceCents < 100) {
            return json({ error: 'Square price must be at least $1.' }, 400);
          }
          if (!Number.isFinite(americaModePriceCents) || americaModePriceCents < squarePriceCents) {
            return json(
              { error: 'America Mode price must be at least the regular square price.' },
              400
            );
          }
          if (!Number.isFinite(potSplitPercent) || potSplitPercent < 0 || potSplitPercent > 100) {
            return json({ error: 'Prize pot split must be between 0% and 100%.' }, 400);
          }
          if (!venmoHandle || !isSafeHttpsUrl(venmoUrl)) {
            return json({ error: 'Provide a valid Venmo handle and https:// Venmo link.' }, 400);
          }
          if (
            [q1Pct, q2Pct, q3Pct, q4Pct].some((v) => !Number.isFinite(v) || v < 0 || v > 100) ||
            q1Pct + q2Pct + q3Pct + q4Pct !== 100
          ) {
            return json({ error: 'Quarter payout percentages must add up to exactly 100%.' }, 400);
          }

          await db
            .prepare(`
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
            `)
            .bind(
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
            )
            .run();

          return json({ overview: await getAdminOverview(db) });
        }

        if (pathname === '/api/admin/passkeys/invites' && method === 'POST') {
          const body = await readJsonBody(request);
          const rawLabel = typeof body.label === 'string' ? body.label.trim() : '';
          if (!rawLabel) {
            return json(
              { error: 'Enter a name for the passkey (for example, "Doug Smith").' },
              400
            );
          }
          const label = rawLabel.slice(0, 60);
          const inviteId = randomHex(8);
          const rawInviteToken = randomHex(24);
          const tokenHash = await sha256Hex(rawInviteToken);

          await db.batch([
            db.prepare("DELETE FROM passkey_invites WHERE expires_at <= datetime('now')"),
            db
              .prepare(`
                INSERT INTO passkey_invites (id, token_hash, label, expires_at)
                VALUES (?, ?, ?, datetime('now', ?))
              `)
              .bind(inviteId, tokenHash, label, `+${INVITE_TTL_DAYS} days`),
          ]);

          const { expectedOrigin } = getWebAuthnOriginAndRpId(request);
          const inviteUrl = `${expectedOrigin}/admin?invite=${rawInviteToken}`;

          return json(
            {
              inviteId,
              label,
              inviteUrl,
              overview: await getAdminOverview(db),
            },
            201
          );
        }

        if (pathname.startsWith('/api/admin/passkeys/invites/') && method === 'DELETE') {
          const targetId = decodeURIComponent(
            pathname.slice('/api/admin/passkeys/invites/'.length)
          );
          const delRes = await db
            .prepare('DELETE FROM passkey_invites WHERE id = ?')
            .bind(targetId)
            .run();
          if ((delRes.meta.changes ?? 0) === 0) {
            return json({ error: 'Invite link not found.' }, 404);
          }
          return json({ overview: await getAdminOverview(db) });
        }

        if (pathname.startsWith('/api/admin/passkeys/') && method === 'DELETE') {
          const targetId = decodeURIComponent(pathname.slice('/api/admin/passkeys/'.length));
          const countRow = await db
            .prepare('SELECT COUNT(*) as cnt FROM admin_passkeys')
            .first<{ cnt: number }>();
          if ((countRow?.cnt ?? 0) <= 1) {
            return json({ error: 'Cannot delete the last remaining organizer passkey.' }, 400);
          }
          const delRes = await db
            .prepare('DELETE FROM admin_passkeys WHERE id = ?')
            .bind(targetId)
            .run();
          if ((delRes.meta.changes ?? 0) === 0) {
            return json({ error: 'Passkey not found.' }, 404);
          }
          return json({ overview: await getAdminOverview(db) });
        }

        if (pathname === '/api/admin/board/reset' && method === 'POST') {
          await db.batch([
            db.prepare(`
              UPDATE squares
              SET supporter_id = NULL, transaction_id = NULL, purchase_mode = NULL, assigned_at = NULL
            `),
            db.prepare('DELETE FROM transactions'),
            db.prepare('DELETE FROM supporters'),
            db.prepare('UPDATE quarter_scores SET team_a_score = NULL, team_b_score = NULL, is_finalized = 0'),
            db.prepare(`
              UPDATE board_config
              SET numbers_locked = 0, col_numbers_json = NULL, row_numbers_json = NULL, updated_at = datetime('now')
              WHERE id = 1
            `),
          ]);
          return json({ overview: await getAdminOverview(db) });
        }
      }

      return json({ error: 'API route not found.' }, 404);
    } catch (err) {
      console.error('Worker API error:', err);
      return json({ error: 'Internal server error.' }, 500);
    }
  },
};
