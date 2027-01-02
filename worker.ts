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
  PayoutMode,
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
import {
  DEFAULT_CUSTOM_PICK_LABEL,
  DEFAULT_EVENT_DATE,
  DEFAULT_EVENT_NAME,
  DEFAULT_ORG_SEEDS,
  DEFAULT_ORG_SLUG,
  getSessionCookieName,
  parseOrganizersList,
  sanitizeOrganizersList,
} from './src/shared/orgs.ts';
import { injectShareMetaTags } from './src/shared/seoMeta.ts';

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

const ORG_ID = DEFAULT_ORG_SLUG;

const QUARTER_LABELS: Record<QuarterKey, string> = {
  Q1: '1st Quarter',
  Q2: 'Halftime',
  Q3: '3rd Quarter',
  Q4: 'Final Score',
};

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

function buildSessionCookieHeader(request: Request, orgId: string, rawToken: string): string {
  const cookieName = getSessionCookieName(orgId);
  const secureAttr = isHttpsRequest(request) ? '; Secure' : '';
  return `${cookieName}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly${secureAttr}; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}`;
}

function buildClearSessionCookieHeaders(request: Request, orgId: string): string[] {
  const cookieName = getSessionCookieName(orgId);
  const secureAttr = isHttpsRequest(request) ? '; Secure' : '';
  return [`${cookieName}=; Path=/; HttpOnly${secureAttr}; SameSite=Lax; Max-Age=0`];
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

async function d1TableExists(db: D1Database, tableName: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .bind(tableName)
    .first<{ name: string }>();
  return Boolean(row);
}

async function d1ColumnExists(db: D1Database, tableName: string, colName: string): Promise<boolean> {
  const res = await db.prepare(`PRAGMA table_info(${tableName})`).all<{ name: string }>();
  return res.results.some((c) => c.name === colName);
}

async function ensureDatabaseReady(db: D1Database): Promise<void> {
  if (schemaInitialized) return;

  // Check if upgrading an existing single-org D1 database (from 0001_init.sql)
  const hasLegacyBoardConfig = await d1TableExists(db, 'board_config');
  const hasOrganizations = await d1TableExists(db, 'organizations');

  // Create core multi-org tables (idempotent)
  await db.batch([
    db.prepare(`
      CREATE TABLE IF NOT EXISTS game_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        team_a_name TEXT NOT NULL DEFAULT 'Kansas City',
        team_b_name TEXT NOT NULL DEFAULT 'Philadelphia',
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS organizations (
        id TEXT PRIMARY KEY,
        subdomain TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        subtitle TEXT NOT NULL DEFAULT 'Super Bowl Squares Fundraiser',
        short_mark TEXT NOT NULL DEFAULT 'SQ',
        fundraiser_note TEXT NOT NULL DEFAULT 'Team gear, fields & tournament fees',
        square_price_cents INTEGER NOT NULL DEFAULT 2000,
        custom_pick_enabled INTEGER NOT NULL DEFAULT 0,
        custom_pick_label TEXT NOT NULL DEFAULT 'Pick-Your-Numbers',
        america_mode_price_cents INTEGER NOT NULL DEFAULT 10000,
        pot_split_percent INTEGER NOT NULL DEFAULT 50,
        numbers_locked INTEGER NOT NULL DEFAULT 0,
        col_numbers_json TEXT,
        row_numbers_json TEXT,
        venmo_handle TEXT NOT NULL DEFAULT '@HotShotsSoftball',
        venmo_url TEXT NOT NULL DEFAULT 'https://venmo.com/u/HotShotsSoftball',
        organizers_json TEXT,
        contact_primary TEXT NOT NULL DEFAULT 'Mikey',
        contact_secondary TEXT NOT NULL DEFAULT 'Ivory',
        q1_pct INTEGER NOT NULL DEFAULT 15,
        q2_pct INTEGER NOT NULL DEFAULT 25,
        q3_pct INTEGER NOT NULL DEFAULT 20,
        q4_pct INTEGER NOT NULL DEFAULT 40,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS supporters (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        org_id TEXT NOT NULL DEFAULT 'bobcats',
        name TEXT NOT NULL,
        contact TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        org_id TEXT NOT NULL DEFAULT 'bobcats',
        supporter_id INTEGER NOT NULL,
        purchase_mode TEXT NOT NULL CHECK (purchase_mode IN ('standard', 'america_mode')),
        square_count INTEGER NOT NULL CHECK (square_count >= 1),
        amount_paid_cents INTEGER NOT NULL CHECK (amount_paid_cents >= 0),
        pot_cents INTEGER NOT NULL CHECK (pot_cents >= 0),
        organizer_cents INTEGER NOT NULL CHECK (organizer_cents >= 0),
        payment_method TEXT NOT NULL DEFAULT 'Venmo',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS squares (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        org_id TEXT NOT NULL DEFAULT 'bobcats',
        row_index INTEGER NOT NULL CHECK (row_index >= 0 AND row_index <= 9),
        col_index INTEGER NOT NULL CHECK (col_index >= 0 AND col_index <= 9),
        supporter_id INTEGER,
        transaction_id INTEGER,
        purchase_mode TEXT CHECK (purchase_mode IN ('standard', 'america_mode')),
        effective_from_quarter INTEGER NOT NULL DEFAULT 1,
        assigned_at TEXT,
        UNIQUE(org_id, row_index, col_index)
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
        org_id TEXT NOT NULL DEFAULT 'bobcats',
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
        org_id TEXT NOT NULL DEFAULT 'bobcats',
        passkey_id TEXT NOT NULL,
        passkey_label TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        expires_at TEXT NOT NULL
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS webauthn_challenges (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL DEFAULT 'bobcats',
        challenge TEXT NOT NULL,
        label TEXT NOT NULL DEFAULT '',
        invite_token_hash TEXT,
        expires_at TEXT NOT NULL
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS passkey_invites (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL DEFAULT 'bobcats',
        token_hash TEXT UNIQUE NOT NULL,
        label TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        expires_at TEXT NOT NULL,
        used_at TEXT
      )
    `),
  ]);

  // Auto-migrate legacy columns if upgrading in-place from 0001_init.sql
  if (hasLegacyBoardConfig && !hasOrganizations) {
    await db.batch([
      db.prepare(`
        INSERT OR IGNORE INTO game_state (id, team_a_name, team_b_name)
        SELECT 1, team_a_name, team_b_name FROM board_config WHERE id = 1
      `),
      db.prepare(`
        INSERT OR IGNORE INTO organizations (
          id, subdomain, name, subtitle, short_mark, fundraiser_note,
          square_price_cents, custom_pick_enabled, custom_pick_label, america_mode_price_cents,
          pot_split_percent, numbers_locked, col_numbers_json, row_numbers_json,
          venmo_handle, venmo_url, contact_primary, contact_secondary,
          q1_pct, q2_pct, q3_pct, q4_pct
        )
        SELECT
          'bobcats', 'bobcats', 'Bobcats', 'Bobcats Softball Team Fundraiser', 'BC', 'Gear, fields & tournament fees',
          square_price_cents, 1, 'America Mode', america_mode_price_cents,
          pot_split_percent, numbers_locked, col_numbers_json, row_numbers_json,
          venmo_handle, venmo_url, contact_primary, contact_secondary,
          q1_pct, q2_pct, q3_pct, q4_pct
        FROM board_config WHERE id = 1
      `),
    ]);
  }

  for (const tbl of [
    'supporters',
    'transactions',
    'admin_passkeys',
    'admin_sessions',
    'passkey_invites',
    'webauthn_challenges',
  ]) {
    if (!(await d1ColumnExists(db, tbl, 'org_id'))) {
      await db.prepare(`ALTER TABLE ${tbl} ADD COLUMN org_id TEXT NOT NULL DEFAULT 'bobcats'`).run();
    }
  }

  if (!(await d1ColumnExists(db, 'webauthn_challenges', 'invite_token_hash'))) {
    await db.prepare('ALTER TABLE webauthn_challenges ADD COLUMN invite_token_hash TEXT').run();
  }

  if (!(await d1ColumnExists(db, 'squares', 'org_id'))) {
    await db.batch([
      db.prepare(`
        CREATE TABLE IF NOT EXISTS squares_v2 (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          org_id TEXT NOT NULL DEFAULT 'bobcats',
          row_index INTEGER NOT NULL CHECK (row_index >= 0 AND row_index <= 9),
          col_index INTEGER NOT NULL CHECK (col_index >= 0 AND col_index <= 9),
          supporter_id INTEGER,
          transaction_id INTEGER,
          purchase_mode TEXT CHECK (purchase_mode IN ('standard', 'america_mode')),
          effective_from_quarter INTEGER NOT NULL DEFAULT 1,
          assigned_at TEXT,
          UNIQUE(org_id, row_index, col_index)
        )
      `),
      db.prepare(`
        INSERT OR IGNORE INTO squares_v2 (
          id, org_id, row_index, col_index, supporter_id, transaction_id,
          purchase_mode, effective_from_quarter, assigned_at
        )
        SELECT
          id, 'bobcats', row_index, col_index, supporter_id, transaction_id,
          purchase_mode, effective_from_quarter, assigned_at
        FROM squares
      `),
      db.prepare('DROP TABLE squares'),
      db.prepare('ALTER TABLE squares_v2 RENAME TO squares'),
    ]);
  }

  if (!(await d1ColumnExists(db, 'organizations', 'fixed_prize_pool_cents'))) {
    await db.batch([
      db.prepare('ALTER TABLE organizations ADD COLUMN fixed_prize_pool_cents INTEGER NOT NULL DEFAULT 0'),
      db.prepare(`
        UPDATE organizations
        SET
          pot_split_percent = 10,
          custom_pick_enabled = 0,
          fixed_prize_pool_cents = 0,
          updated_at = datetime('now')
      `),
    ]);
  } else {
    await db
      .prepare(`
        UPDATE organizations
        SET pot_split_percent = 10, fixed_prize_pool_cents = 0, updated_at = datetime('now')
        WHERE fixed_prize_pool_cents > 0 AND pot_split_percent = 0
      `)
      .run();
  }

  if (!(await d1ColumnExists(db, 'organizations', 'organizers_json'))) {
    await db.prepare('ALTER TABLE organizations ADD COLUMN organizers_json TEXT').run();
    const existingOrgs = await db
      .prepare('SELECT id, contact_primary, contact_secondary FROM organizations')
      .all<{ id: string; contact_primary: string | null; contact_secondary: string | null }>();
    const updates = existingOrgs.results.map((org) => {
      const parsed = parseOrganizersList(null, org.contact_primary, org.contact_secondary);
      return db
        .prepare('UPDATE organizations SET organizers_json = ? WHERE id = ?')
        .bind(JSON.stringify(parsed), org.id);
    });
    if (updates.length > 0) {
      await db.batch(updates);
    }
  }

  // Idempotent auto-upgrade for event name/date and fixed vs. percentage payout mode
  const newOrgColumns: Array<[string, string]> = [
    ['event_name', "TEXT NOT NULL DEFAULT 'Super Bowl LXI'"],
    ['event_date', "TEXT NOT NULL DEFAULT 'February 14, 2027'"],
    ['payout_mode', "TEXT NOT NULL DEFAULT 'fixed'"],
    ['fixed_q1_cents', 'INTEGER NOT NULL DEFAULT 15000'],
    ['fixed_q2_cents', 'INTEGER NOT NULL DEFAULT 15000'],
    ['fixed_q3_cents', 'INTEGER NOT NULL DEFAULT 15000'],
    ['fixed_q4_cents', 'INTEGER NOT NULL DEFAULT 30000'],
  ];
  for (const [colName, colDef] of newOrgColumns) {
    if (!(await d1ColumnExists(db, 'organizations', colName))) {
      await db.prepare(`ALTER TABLE organizations ADD COLUMN ${colName} ${colDef}`).run();
    }
  }

  // Ensure indexes, game_state, HotShots org, quarter_scores, and 100 squares
  const seedStatements: D1PreparedStatement[] = [
    db.prepare('CREATE INDEX IF NOT EXISTS idx_organizations_subdomain ON organizations(subdomain)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_supporters_org ON supporters(org_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_squares_org ON squares(org_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_squares_supporter ON squares(supporter_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_squares_transaction ON squares(transaction_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_transactions_org ON transactions(org_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_transactions_supporter ON transactions(supporter_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_admin_passkeys_org ON admin_passkeys(org_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_admin_sessions_org ON admin_sessions(org_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires ON admin_sessions(expires_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_passkey_invites_org ON passkey_invites(org_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_passkey_invites_expires ON passkey_invites(expires_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_webauthn_challenges_expires ON webauthn_challenges(expires_at)'),
    db.prepare("INSERT OR IGNORE INTO game_state (id, team_a_name, team_b_name) VALUES (1, 'Kansas City', 'Philadelphia')"),
    db.prepare("INSERT OR IGNORE INTO quarter_scores (quarter) VALUES ('Q1'), ('Q2'), ('Q3'), ('Q4')"),
  ];

  for (const seed of DEFAULT_ORG_SEEDS) {
    seedStatements.push(
      db
        .prepare(`
          INSERT OR IGNORE INTO organizations (
            id, subdomain, name, subtitle, short_mark, fundraiser_note,
            event_name, event_date, payout_mode, fixed_q1_cents, fixed_q2_cents, fixed_q3_cents, fixed_q4_cents,
            square_price_cents, custom_pick_enabled, custom_pick_label, america_mode_price_cents,
            pot_split_percent, fixed_prize_pool_cents, numbers_locked, col_numbers_json, row_numbers_json,
            venmo_handle, venmo_url, organizers_json, contact_primary, contact_secondary,
            q1_pct, q2_pct, q3_pct, q4_pct
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .bind(
          seed.id,
          seed.subdomain,
          seed.name,
          seed.subtitle,
          seed.shortMark,
          seed.fundraiserNote,
          seed.eventName,
          seed.eventDate,
          seed.payoutMode,
          seed.fixedQ1Cents,
          seed.fixedQ2Cents,
          seed.fixedQ3Cents,
          seed.fixedQ4Cents,
          seed.squarePriceCents,
          seed.customPickEnabled ? 1 : 0,
          seed.customPickLabel,
          seed.americaModePriceCents,
          seed.potSplitPercent,
          0,
          seed.venmoHandle,
          seed.venmoUrl,
          JSON.stringify(seed.organizers),
          seed.organizers[0] ?? '',
          seed.organizers[1] ?? '',
          seed.q1Pct,
          seed.q2Pct,
          seed.q3Pct,
          seed.q4Pct
        )
    );
  }

  await db.batch(seedStatements);

  // Ensure HotShots has all 100 squares
  const sqCount = await db
    .prepare('SELECT COUNT(*) AS cnt FROM squares WHERE org_id = ?')
    .bind(ORG_ID)
    .first<{ cnt: number }>();
  if (!sqCount || sqCount.cnt < 100) {
    const inserts: D1PreparedStatement[] = [];
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 10; c++) {
        inserts.push(
          db
            .prepare('INSERT OR IGNORE INTO squares (org_id, row_index, col_index) VALUES (?, ?, ?)')
            .bind(ORG_ID, r, c)
        );
      }
    }
    await db.batch(inserts);
  }

  schemaInitialized = true;
}

interface RawOrgRow {
  id: string;
  subdomain: string;
  name: string;
  subtitle: string;
  short_mark: string;
  fundraiser_note: string;
  event_name: string | null;
  event_date: string | null;
  payout_mode: string | null;
  fixed_q1_cents: number | null;
  fixed_q2_cents: number | null;
  fixed_q3_cents: number | null;
  fixed_q4_cents: number | null;
  square_price_cents: number;
  custom_pick_enabled: number;
  custom_pick_label: string;
  america_mode_price_cents: number;
  pot_split_percent: number;
  fixed_prize_pool_cents: number;
  numbers_locked: number;
  col_numbers_json: string | null;
  row_numbers_json: string | null;
  venmo_handle: string;
  venmo_url: string;
  organizers_json: string | null;
  contact_primary: string;
  contact_secondary: string;
  q1_pct: number;
  q2_pct: number;
  q3_pct: number;
  q4_pct: number;
}

async function getBoardConfig(db: D1Database, orgId: string = ORG_ID): Promise<BoardConfig> {
  const row = await db
    .prepare('SELECT * FROM organizations WHERE id = ?')
    .bind(orgId)
    .first<RawOrgRow>();
  if (!row) {
    throw new Error(`Organization not found: ${orgId}`);
  }
  const game = await db
    .prepare('SELECT team_a_name, team_b_name FROM game_state WHERE id = 1')
    .first<{ team_a_name: string; team_b_name: string }>();

  const payoutMode: PayoutMode = row.payout_mode === 'percentage' ? 'percentage' : 'fixed';

  return {
    orgId: row.id,
    orgSubdomain: row.subdomain,
    orgName: row.name,
    orgSubtitle: row.subtitle,
    orgShortMark: row.short_mark,
    fundraiserNote: row.fundraiser_note,
    eventName: row.event_name?.trim() || DEFAULT_EVENT_NAME,
    eventDate: row.event_date?.trim() || DEFAULT_EVENT_DATE,
    payoutMode,
    fixedQ1Cents: row.fixed_q1_cents ?? 15000,
    fixedQ2Cents: row.fixed_q2_cents ?? 15000,
    fixedQ3Cents: row.fixed_q3_cents ?? 15000,
    fixedQ4Cents: row.fixed_q4_cents ?? 30000,
    customPickEnabled: row.custom_pick_enabled === 1,
    customPickLabel: row.custom_pick_label || DEFAULT_CUSTOM_PICK_LABEL,
    teamAName: game?.team_a_name ?? 'Kansas City',
    teamBName: game?.team_b_name ?? 'Philadelphia',
    squarePriceCents: row.square_price_cents,
    americaModePriceCents: row.america_mode_price_cents,
    potSplitPercent: row.pot_split_percent,
    numbersLocked: row.numbers_locked === 1,
    colNumbers: parseAxisNumbersJson(row.col_numbers_json),
    rowNumbers: parseAxisNumbersJson(row.row_numbers_json),
    venmoHandle: row.venmo_handle,
    venmoUrl: row.venmo_url,
    organizers: parseOrganizersList(row.organizers_json, row.contact_primary, row.contact_secondary),
    q1Pct: row.q1_pct,
    q2Pct: row.q2_pct,
    q3Pct: row.q3_pct,
    q4Pct: row.q4_pct,
  };
}

async function getPublicBoard(
  db: D1Database,
  orgId: string = ORG_ID
): Promise<PublicBoardResponse> {
  const config = await getBoardConfig(db, orgId);

  const [squaresRes, totalsRow, quartersRes, topSupportersRes] = await Promise.all([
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
        LEFT JOIN supporters sup ON sup.id = sq.supporter_id AND sup.org_id = sq.org_id
        WHERE sq.org_id = ?
        ORDER BY sq.row_index ASC, sq.col_index ASC
      `)
      .bind(orgId)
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
        WHERE org_id = ?
      `)
      .bind(orgId)
      .first<{ total_collected: number; total_pot: number; total_organizer: number }>(),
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
          COALESCE((SELECT COUNT(*) FROM squares sq WHERE sq.org_id = s.org_id AND sq.supporter_id = s.id), 0) AS total_squares,
          COALESCE((SELECT COUNT(*) FROM squares sq WHERE sq.org_id = s.org_id AND sq.supporter_id = s.id AND sq.purchase_mode = 'standard'), 0) AS standard_squares,
          COALESCE((SELECT COUNT(*) FROM squares sq WHERE sq.org_id = s.org_id AND sq.supporter_id = s.id AND sq.purchase_mode = 'america_mode'), 0) AS america_mode_squares,
          COALESCE((SELECT SUM(t.amount_paid_cents) FROM transactions t WHERE t.org_id = s.org_id AND t.supporter_id = s.id), 0) AS total_donated_cents
        FROM supporters s
        WHERE s.org_id = ? AND EXISTS (SELECT 1 FROM transactions t WHERE t.org_id = s.org_id AND t.supporter_id = s.id)
        ORDER BY total_donated_cents DESC, total_squares DESC, s.name ASC
        LIMIT 15
      `)
      .bind(orgId)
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
  const totals = totalsRow ?? { total_collected: 0, total_pot: 0, total_organizer: 0 };

  let squaresSold = 0;
  let standardSquaresSold = 0;
  let americaModeSquaresSold = 0;
  for (const s of rawSquares) {
    if (s.supporter_id !== null) {
      squaresSold++;
      if (s.purchase_mode === 'america_mode') americaModeSquaresSold++;
      else standardSquaresSold++;
    }
  }

  const fixedByQuarter: Record<QuarterKey, number> = {
    Q1: config.fixedQ1Cents,
    Q2: config.fixedQ2Cents,
    Q3: config.fixedQ3Cents,
    Q4: config.fixedQ4Cents,
  };
  const isFixedPayout = config.payoutMode === 'fixed';
  const prizePotCents = isFixedPayout
    ? config.fixedQ1Cents + config.fixedQ2Cents + config.fixedQ3Cents + config.fixedQ4Cents
    : Math.round((totals.total_collected * config.potSplitPercent) / 100);
  const organizerNetCents = isFixedPayout
    ? Math.max(0, totals.total_collected - prizePotCents)
    : totals.total_collected - prizePotCents;

  const stats: BoardStats = {
    totalSquares: 100,
    squaresSold,
    squaresRemaining: 100 - squaresSold,
    standardSquaresSold,
    americaModeSquaresSold,
    totalCollectedCents: totals.total_collected,
    prizePotCents,
    organizerNetCents,
  };

  const pctByQuarter: Record<QuarterKey, number> = {
    Q1: config.q1Pct,
    Q2: config.q2Pct,
    Q3: config.q3Pct,
    Q4: config.q4Pct,
  };

  const winningMap = new Map<string, QuarterKey[]>();
  const squareLookup = new Map<string, (typeof rawSquares)[number]>();
  for (const sq of rawSquares) {
    squareLookup.set(`${sq.row_index}-${sq.col_index}`, sq);
  }

  const quarters: QuarterResult[] = quartersRes.results.map((q) => {
    const prizeCents = isFixedPayout
      ? fixedByQuarter[q.quarter]
      : Math.round((stats.prizePotCents * pctByQuarter[q.quarter]) / 100);
    const payoutPercent = isFixedPayout
      ? stats.prizePotCents > 0
        ? Math.round((prizeCents / stats.prizePotCents) * 100)
        : 0
      : pctByQuarter[q.quarter];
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

  const topSupporters: TopSupporter[] = topSupportersRes.results.map((r) => ({
    supporterId: r.supporter_id,
    name: r.name,
    totalSquares: r.total_squares,
    standardSquares: r.standard_squares,
    americaModeSquares: r.america_mode_squares,
    totalDonatedCents: r.total_donated_cents,
  }));

  return {
    config,
    stats,
    squares,
    quarters,
    topSupporters,
  };
}

async function getAdminOverview(
  db: D1Database,
  orgId: string = ORG_ID
): Promise<AdminOverviewResponse> {
  const [board, supportersRes, transactionsRes, assignedSquaresRes, passkeysRes, invitesRes] =
    await Promise.all([
      getPublicBoard(db, orgId),
      db
        .prepare(`
          SELECT
            s.id,
            s.name,
            s.contact,
            s.created_at,
            COALESCE((SELECT COUNT(*) FROM squares sq WHERE sq.org_id = s.org_id AND sq.supporter_id = s.id), 0) AS total_squares,
            COALESCE((SELECT SUM(t.amount_paid_cents) FROM transactions t WHERE t.org_id = s.org_id AND t.supporter_id = s.id), 0) AS total_donated_cents
          FROM supporters s
          WHERE s.org_id = ?
          ORDER BY s.name ASC
        `)
        .bind(orgId)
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
          JOIN supporters s ON s.id = t.supporter_id AND s.org_id = t.org_id
          WHERE t.org_id = ?
          ORDER BY t.created_at DESC, t.id DESC
        `)
        .bind(orgId)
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
          WHERE org_id = ? AND transaction_id IS NOT NULL
          ORDER BY row_index ASC, col_index ASC
        `)
        .bind(orgId)
        .all<{ transaction_id: number; row_index: number; col_index: number }>(),
      db
        .prepare('SELECT id, label, created_at, last_used_at FROM admin_passkeys WHERE org_id = ? ORDER BY created_at ASC')
        .bind(orgId)
        .all<{ id: string; label: string; created_at: string; last_used_at: string | null }>(),
      db
        .prepare(`
          SELECT id, label, created_at, expires_at
          FROM passkey_invites
          WHERE org_id = ? AND used_at IS NULL AND expires_at > datetime('now')
          ORDER BY created_at DESC
        `)
        .bind(orgId)
        .all<{ id: string; label: string; created_at: string; expires_at: string }>(),
    ]);

  const sqByTx = new Map<number, Array<{ rowIndex: number; colIndex: number }>>();
  for (const r of assignedSquaresRes.results) {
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

  return {
    ...board,
    supporters,
    transactions,
    passkeys,
    invites,
  };
}

interface AuthenticatedSession {
  orgId: string;
  tokenHash: string;
  passkeyId: string;
  passkeyLabel: string;
  viaCookie: boolean;
}

async function getSessionFromRequest(
  request: Request,
  db: D1Database,
  orgId: string
): Promise<AuthenticatedSession | null> {
  const cookies = parseCookies(request.headers.get('cookie'));
  const cookieName = getSessionCookieName(orgId);
  let rawToken = cookies[cookieName] || '';
  let viaCookie = rawToken.length >= 32;

  if (!viaCookie) {
    const authHeader = request.headers.get('authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      rawToken = authHeader.slice('Bearer '.length).trim();
      viaCookie = false;
    }
  }

  if (!rawToken || rawToken.length < 32) {
    return null;
  }

  const tokenHash = await sha256Hex(rawToken);
  const row = await db
    .prepare(`
      SELECT token_hash, org_id, passkey_id, passkey_label
      FROM admin_sessions
      WHERE token_hash = ? AND org_id = ? AND expires_at > datetime('now')
    `)
    .bind(tokenHash, orgId)
    .first<{ token_hash: string; org_id: string; passkey_id: string; passkey_label: string }>();

  if (!row) return null;
  return {
    tokenHash: row.token_hash,
    orgId: row.org_id,
    passkeyId: row.passkey_id,
    passkeyLabel: row.passkey_label,
    viaCookie,
  };
}

async function requireAdminSession(
  request: Request,
  db: D1Database,
  orgId: string
): Promise<{ session: AuthenticatedSession } | { response: Response }> {
  const session = await getSessionFromRequest(request, db, orgId);
  if (!session) {
    return { response: json({ error: 'Organizer passkey authentication required.' }, 401) };
  }
  if (session.viaCookie && !passesCsrfCheck(request)) {
    return { response: json({ error: 'Cross-site request blocked.' }, 403) };
  }
  return { session };
}

async function issueAdminSession(
  db: D1Database,
  orgId: string,
  passkeyId: string,
  passkeyLabel: string
): Promise<string> {
  const rawToken = randomHex(32);
  const tokenHash = await sha256Hex(rawToken);
  await db.batch([
    db.prepare("DELETE FROM admin_sessions WHERE expires_at <= datetime('now')"),
    db
      .prepare(`
        INSERT INTO admin_sessions (token_hash, org_id, passkey_id, passkey_label, expires_at)
        VALUES (?, ?, ?, ?, datetime('now', ?))
      `)
      .bind(tokenHash, orgId, passkeyId, passkeyLabel, `+${SESSION_TTL_DAYS} days`),
  ]);
  return rawToken;
}

async function parseJsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

async function handleApiRequest(request: Request, env: Env): Promise<Response> {
  const db = env.superbowl;
  if (!db) {
    return json(
      { error: 'D1 database binding "superbowl" is missing in Worker configuration.' },
      500
    );
  }

  await ensureDatabaseReady(db);

  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = request.method.toUpperCase();

  if (pathname === '/api/health' && method === 'GET') {
    return json({ ok: true });
  }

  const orgId = ORG_ID;

  // =========================================================================
  // PUBLIC BOARD API
  // =========================================================================

  if (pathname === '/api/board' && method === 'GET') {
    try {
      return json(await getPublicBoard(db, orgId));
    } catch (err) {
      console.error('GET /api/board error:', err);
      return json({ error: 'Failed to load board data.' }, 500);
    }
  }

  // =========================================================================
  // WEBAUTHN PASSKEY AUTHENTICATION API
  // =========================================================================

  if (pathname === '/api/auth/status' && method === 'GET') {
    const [config, countRow, session] = await Promise.all([
      getBoardConfig(db, orgId),
      db
        .prepare('SELECT COUNT(*) AS cnt FROM admin_passkeys WHERE org_id = ?')
        .bind(orgId)
        .first<{ cnt: number }>(),
      getSessionFromRequest(request, db, orgId),
    ]);
    return json({
      orgId: config.orgId,
      orgName: config.orgName,
      orgSubtitle: config.orgSubtitle,
      orgShortMark: config.orgShortMark,
      hasPasskeys: (countRow?.cnt ?? 0) > 0,
      authenticated: session !== null,
      passkeyLabel: session?.passkeyLabel ?? null,
    });
  }

  if (pathname === '/api/auth/passkey/invite-status' && method === 'POST') {
    const config = await getBoardConfig(db, orgId);
    const body = await parseJsonBody(request);
    const inviteToken = typeof body.inviteToken === 'string' ? body.inviteToken.trim() : '';
    if (!inviteToken || inviteToken.length < 32) {
      return json(
        {
          valid: false,
          label: null,
          orgId: config.orgId,
          orgName: config.orgName,
          orgSubtitle: config.orgSubtitle,
          orgShortMark: config.orgShortMark,
          error: 'Invalid passkey invite link.',
        },
        400
      );
    }

    const tokenHash = await sha256Hex(inviteToken);
    const invite = await db
      .prepare('SELECT label, used_at FROM passkey_invites WHERE token_hash = ? AND org_id = ?')
      .bind(tokenHash, orgId)
      .first<{ label: string; used_at: string | null }>();

    if (!invite) {
      return json(
        {
          valid: false,
          label: null,
          orgId: config.orgId,
          orgName: config.orgName,
          orgSubtitle: config.orgSubtitle,
          orgShortMark: config.orgShortMark,
          error: 'This invite link was not found for this board or has been revoked.',
        },
        404
      );
    }
    if (invite.used_at) {
      return json(
        {
          valid: false,
          label: null,
          orgId: config.orgId,
          orgName: config.orgName,
          orgSubtitle: config.orgSubtitle,
          orgShortMark: config.orgShortMark,
          error: 'This invite link has already been used. Sign in with your passkey instead.',
        },
        410
      );
    }

    const active = await db
      .prepare(`
        SELECT label FROM passkey_invites
        WHERE token_hash = ? AND org_id = ? AND used_at IS NULL AND expires_at > datetime('now')
      `)
      .bind(tokenHash, orgId)
      .first<{ label: string }>();

    if (!active) {
      return json(
        {
          valid: false,
          label: null,
          orgId: config.orgId,
          orgName: config.orgName,
          orgSubtitle: config.orgSubtitle,
          orgShortMark: config.orgShortMark,
          error: 'This invite link has expired. Ask an organizer for a fresh link.',
        },
        410
      );
    }

    return json({
      valid: true,
      label: active.label,
      orgId: config.orgId,
      orgName: config.orgName,
      orgSubtitle: config.orgSubtitle,
      orgShortMark: config.orgShortMark,
    });
  }

  if (pathname === '/api/auth/passkey/register-options' && method === 'POST') {
    try {
      const body = await parseJsonBody(request);
      const config = await getBoardConfig(db, orgId);
      const existingRes = await db
        .prepare('SELECT id, transports_json FROM admin_passkeys WHERE org_id = ?')
        .bind(orgId)
        .all<{ id: string; transports_json: string }>();
      const existingPasskeys = existingRes.results;

      const inviteToken = typeof body.inviteToken === 'string' ? body.inviteToken.trim() : '';
      let label: string;
      let inviteTokenHash: string | null = null;

      if (inviteToken) {
        const candidateHash = await sha256Hex(inviteToken);
        const invite = await db
          .prepare(`
            SELECT label FROM passkey_invites
            WHERE token_hash = ? AND org_id = ? AND used_at IS NULL AND expires_at > datetime('now')
          `)
          .bind(candidateHash, orgId)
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
          const authCheck = await requireAdminSession(request, db, orgId);
          if ('response' in authCheck) {
            return json(
              {
                error:
                  'Admin passkey already configured. Use an organizer invite link or sign in first.',
              },
              403
            );
          }
        }
        const rawLabel = typeof body.label === 'string' ? body.label.trim() : '';
        label = rawLabel.slice(0, 60) || `Organizer Passkey #${existingPasskeys.length + 1}`;
      }

      const { rpID } = getWebAuthnOriginAndRpId(request);
      const options = await generateRegistrationOptions({
        rpName: `${config.orgName} Super Bowl Squares`,
        rpID,
        userName: `${orgId}-admin-${existingPasskeys.length + 1}`,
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

      const challengeId = randomHex(24);
      await db.batch([
        db.prepare("DELETE FROM webauthn_challenges WHERE expires_at <= datetime('now')"),
        db
          .prepare(`
            INSERT INTO webauthn_challenges (id, org_id, challenge, label, invite_token_hash, expires_at)
            VALUES (?, ?, ?, ?, ?, datetime('now', ?))
          `)
          .bind(
            challengeId,
            orgId,
            options.challenge,
            label,
            inviteTokenHash,
            `+${CHALLENGE_TTL_MINUTES} minutes`
          ),
      ]);

      return json({ challengeId, options });
    } catch (err) {
      console.error('register-options error:', err);
      return json({ error: 'Unable to initialize passkey registration.' }, 500);
    }
  }

  if (pathname === '/api/auth/passkey/register-verify' && method === 'POST') {
    try {
      const body = await parseJsonBody(request);
      const challengeId = typeof body.challengeId === 'string' ? body.challengeId : '';
      const response = body.response as RegistrationResponseJSON | undefined;

      if (!challengeId || !response) {
        return json({ error: 'Missing passkey registration payload.' }, 400);
      }

      const pending = await db
        .prepare(`
          SELECT id, org_id, challenge, label, invite_token_hash
          FROM webauthn_challenges
          WHERE id = ? AND org_id = ? AND expires_at > datetime('now')
        `)
        .bind(challengeId, orgId)
        .first<{
          id: string;
          org_id: string;
          challenge: string;
          label: string;
          invite_token_hash: string | null;
        }>();

      await db.prepare('DELETE FROM webauthn_challenges WHERE id = ?').bind(challengeId).run();

      if (!pending) {
        return json({ error: 'Registration challenge expired. Please try again.' }, 400);
      }

      const countRow = await db
        .prepare('SELECT COUNT(*) AS cnt FROM admin_passkeys WHERE org_id = ?')
        .bind(orgId)
        .first<{ cnt: number }>();
      const existingCount = countRow?.cnt ?? 0;
      const session = await getSessionFromRequest(request, db, orgId);
      const usingInvite = Boolean(pending.invite_token_hash);

      if (!usingInvite && existingCount > 0) {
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
      const label = pending.label || 'Organizer Passkey';

      if (pending.invite_token_hash) {
        const consumed = await db
          .prepare(`
            UPDATE passkey_invites
            SET used_at = datetime('now')
            WHERE token_hash = ? AND org_id = ? AND used_at IS NULL AND expires_at > datetime('now')
          `)
          .bind(pending.invite_token_hash, orgId)
          .run();
        if ((consumed.meta.changes ?? 0) !== 1) {
          return json({ error: 'This invite link has already been used or expired.' }, 410);
        }
      }

      await db
        .prepare(`
          INSERT INTO admin_passkeys (id, org_id, label, public_key, counter, transports_json, last_used_at)
          VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
        `)
        .bind(credential.id, orgId, label, publicKeyBase64, credential.counter, transportsJson)
        .run();

      const extraHeaders: Record<string, string> = {};
      if (!session || usingInvite) {
        const rawToken = await issueAdminSession(db, orgId, credential.id, label);
        extraHeaders['Set-Cookie'] = buildSessionCookieHeader(request, orgId, rawToken);
      }

      return json({ verified: true, label }, 201, extraHeaders);
    } catch (err) {
      console.error('register-verify error:', err);
      return json({ error: 'Could not verify passkey registration.' }, 400);
    }
  }

  if (pathname === '/api/auth/passkey/login-options' && method === 'POST') {
    try {
      const passkeysRes = await db
        .prepare('SELECT id, transports_json FROM admin_passkeys WHERE org_id = ?')
        .bind(orgId)
        .all<{ id: string; transports_json: string }>();

      if (passkeysRes.results.length === 0) {
        return json({ error: 'No organizer passkeys are registered yet for this board.' }, 404);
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
            INSERT INTO webauthn_challenges (id, org_id, challenge, label, expires_at)
            VALUES (?, ?, ?, '', datetime('now', ?))
          `)
          .bind(challengeId, orgId, options.challenge, `+${CHALLENGE_TTL_MINUTES} minutes`),
      ]);

      return json({ challengeId, options });
    } catch (err) {
      console.error('login-options error:', err);
      return json({ error: 'Unable to start passkey sign-in.' }, 500);
    }
  }

  if (pathname === '/api/auth/passkey/login-verify' && method === 'POST') {
    try {
      const body = await parseJsonBody(request);
      const challengeId = typeof body.challengeId === 'string' ? body.challengeId : '';
      const response = body.response as AuthenticationResponseJSON | undefined;

      if (!challengeId || !response || typeof response.id !== 'string') {
        return json({ error: 'Missing passkey login payload.' }, 400);
      }

      const pending = await db
        .prepare(`
          SELECT id, org_id, challenge
          FROM webauthn_challenges
          WHERE id = ? AND org_id = ? AND expires_at > datetime('now')
        `)
        .bind(challengeId, orgId)
        .first<{ id: string; org_id: string; challenge: string }>();

      await db.prepare('DELETE FROM webauthn_challenges WHERE id = ?').bind(challengeId).run();

      if (!pending) {
        return json({ error: 'Sign-in challenge expired. Please try again.' }, 400);
      }

      const stored = await db
        .prepare(
          'SELECT id, label, public_key, counter, transports_json FROM admin_passkeys WHERE id = ? AND org_id = ?'
        )
        .bind(response.id, orgId)
        .first<{
          id: string;
          label: string;
          public_key: string;
          counter: number;
          transports_json: string;
        }>();

      if (!stored) {
        return json({ error: 'Unrecognized passkey for this fundraiser board.' }, 401);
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
          WHERE id = ? AND org_id = ?
        `)
        .bind(verification.authenticationInfo.newCounter, stored.id, orgId)
        .run();

      const rawToken = await issueAdminSession(db, orgId, stored.id, stored.label);
      return json(
        { verified: true, passkeyLabel: stored.label },
        200,
        { 'Set-Cookie': buildSessionCookieHeader(request, orgId, rawToken) }
      );
    } catch (err) {
      console.error('login-verify error:', err);
      return json({ error: 'Passkey sign-in failed.' }, 401);
    }
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const session = await getSessionFromRequest(request, db, orgId);
    if (session?.viaCookie && !passesCsrfCheck(request)) {
      return json({ error: 'Cross-site request blocked.' }, 403);
    }
    if (session) {
      await db
        .prepare('DELETE FROM admin_sessions WHERE token_hash = ? AND org_id = ?')
        .bind(session.tokenHash, orgId)
        .run();
    }
    const headers = new Headers({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    for (const cookieHdr of buildClearSessionCookieHeaders(request, orgId)) {
      headers.append('Set-Cookie', cookieHdr);
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
  }

  // =========================================================================
  // PROTECTED ORGANIZER ADMIN API (SCOPED PER ORGANIZATION)
  // =========================================================================

  if (pathname === '/api/admin/overview' && method === 'GET') {
    const authCheck = await requireAdminSession(request, db, orgId);
    if ('response' in authCheck) return authCheck.response;
    try {
      return json(await getAdminOverview(db, orgId));
    } catch (err) {
      console.error('GET /api/admin/overview error:', err);
      return json({ error: 'Failed to load admin dashboard.' }, 500);
    }
  }

  if (pathname === '/api/admin/purchases' && method === 'POST') {
    const authCheck = await requireAdminSession(request, db, orgId);
    if ('response' in authCheck) return authCheck.response;
    try {
      const body = await parseJsonBody(request);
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
        ['Free Entry', 'Venmo', 'Cash', 'Check', 'Other'].includes(body.paymentMethod)
          ? body.paymentMethod
          : 'Free Entry';
      const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 240) : '';

      if (!supporterIdInput && !supporterName) {
        return json({ error: 'Provide an entrant name or select a returning supporter.' }, 400);
      }

      const config = await getBoardConfig(db, orgId);
      if (purchaseMode === 'america_mode' && !config.customPickEnabled) {
        return json(
          {
            error: `${config.customPickLabel} is currently disabled for ${config.orgName}. Enable it in Settings first.`,
          },
          400
        );
      }

      const amountDollars = Number(body.amountPaidDollars ?? 0);
      const amountPaidCents = Math.round(amountDollars * 100);
      if (!Number.isFinite(amountPaidCents) || amountPaidCents < 0) {
        return json({ error: 'Optional donation amount must be $0 or more.' }, 400);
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
            LEFT JOIN supporters sup ON sup.id = sq.supporter_id AND sup.org_id = sq.org_id
            WHERE sq.org_id = ?
          `)
          .bind(orgId)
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
                  ? `That score ending was already claimed via ${config.customPickLabel} by ${americaPlan.ownerName}.`
                  : `That score ending was already claimed via ${config.customPickLabel}.`,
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
            {
              error: `No open squares remain on the board for this ${config.customPickLabel} combination.`,
            },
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
          .prepare(
            'SELECT id, row_index, col_index FROM squares WHERE org_id = ? AND supporter_id IS NULL'
          )
          .bind(orgId)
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
          .prepare('SELECT id FROM supporters WHERE id = ? AND org_id = ?')
          .bind(supporterIdInput, orgId)
          .first<{ id: number }>();
        if (!existingSup) {
          return json({ error: 'Selected returning supporter was not found.' }, 404);
        }
        resolvedSupporterId = existingSup.id;
      } else {
        const ins = await db
          .prepare('INSERT INTO supporters (org_id, name, contact) VALUES (?, ?, ?)')
          .bind(orgId, supporterName.slice(0, 80), supporterContact.slice(0, 120))
          .run();
        resolvedSupporterId = Number(ins.meta.last_row_id);
      }

      const potCents =
        config.payoutMode === 'percentage'
          ? Math.round((amountPaidCents * config.potSplitPercent) / 100)
          : 0;
      const organizerCents = amountPaidCents - potCents;

      const txRes = await db
        .prepare(`
          INSERT INTO transactions (
            org_id, supporter_id, purchase_mode, square_count, amount_paid_cents,
            pot_cents, organizer_cents, payment_method, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .bind(
          orgId,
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

      const transactionId = Number(txRes.meta.last_row_id);

      if (purchaseMode === 'america_mode' && americaPlan && americaPlan.ok) {
        const { plan } = americaPlan;
        const batchStmts: D1PreparedStatement[] = [];

        if (plan.relocation) {
          const { fromCell, toOpenCell } = plan.relocation;
          batchStmts.push(
            db
              .prepare(`
                UPDATE squares
                SET supporter_id = ?, transaction_id = ?, purchase_mode = ?, assigned_at = ?
                WHERE id = ? AND org_id = ? AND supporter_id IS NULL
              `)
              .bind(
                fromCell.supporterId,
                fromCell.transactionId ?? null,
                fromCell.purchaseMode ?? 'standard',
                fromCell.assignedAt ?? null,
                toOpenCell.id,
                orgId
              )
          );
          batchStmts.push(
            db
              .prepare(`
                UPDATE squares
                SET supporter_id = ?, transaction_id = ?, purchase_mode = 'america_mode', assigned_at = datetime('now')
                WHERE id = ? AND org_id = ? AND supporter_id = ? AND purchase_mode = 'standard'
              `)
              .bind(resolvedSupporterId, transactionId, plan.targetCell.id, orgId, fromCell.supporterId)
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
                WHERE id = ? AND org_id = ? AND supporter_id IS NULL
              `)
              .bind(resolvedSupporterId, transactionId, plan.targetCell.id, orgId)
          );
        }

        if (plan.newlyRevealedCol || plan.newlyRevealedRow) {
          batchStmts.push(
            db
              .prepare(`
                UPDATE organizations
                SET col_numbers_json = ?, row_numbers_json = ?, updated_at = datetime('now')
                WHERE id = ?
              `)
              .bind(
                JSON.stringify(plan.nextColNumbers),
                JSON.stringify(plan.nextRowNumbers),
                orgId
              )
          );
        }

        const results = await db.batch(batchStmts);
        const expectedSquareUpdates = plan.relocation ? 2 : 1;
        const squareUpdateFailed = results
          .slice(0, expectedSquareUpdates)
          .some((r) => (r.meta.changes ?? 0) !== 1);

        if (squareUpdateFailed) {
          const rollbackStmts: D1PreparedStatement[] = [
            db
              .prepare(`
                UPDATE squares
                SET supporter_id = NULL, transaction_id = NULL, purchase_mode = NULL, assigned_at = NULL
                WHERE org_id = ? AND transaction_id = ?
              `)
              .bind(orgId, transactionId),
            db
              .prepare('DELETE FROM transactions WHERE id = ? AND org_id = ?')
              .bind(transactionId, orgId),
          ];
          if (plan.relocation) {
            const { fromCell, toOpenCell } = plan.relocation;
            rollbackStmts.push(
              db
                .prepare(`
                  UPDATE squares
                  SET supporter_id = NULL, transaction_id = NULL, purchase_mode = NULL, assigned_at = NULL
                  WHERE id = ? AND org_id = ? AND supporter_id = ?
                `)
                .bind(toOpenCell.id, orgId, fromCell.supporterId)
            );
          }
          await db.batch(rollbackStmts);
          return json(
            { error: 'The board changed while assigning that square. Refresh and try again.' },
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
                WHERE id = ? AND org_id = ? AND supporter_id IS NULL
              `)
              .bind(resolvedSupporterId, transactionId, purchaseMode, sq.id, orgId)
          )
        );

        const assignedCount = assignResults.reduce((acc, r) => acc + (r.meta.changes ?? 0), 0);
        if (assignedCount !== chosenSquares.length) {
          await db.batch([
            db
              .prepare(`
                UPDATE squares
                SET supporter_id = NULL, transaction_id = NULL, purchase_mode = NULL, assigned_at = NULL
                WHERE org_id = ? AND transaction_id = ?
              `)
              .bind(orgId, transactionId),
            db
              .prepare('DELETE FROM transactions WHERE id = ? AND org_id = ?')
              .bind(transactionId, orgId),
          ]);
          return json(
            { error: 'One of those squares was claimed simultaneously. Please try again.' },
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
          overview: await getAdminOverview(db, orgId),
        },
        201
      );
    } catch (err) {
      console.error('POST /api/admin/purchases error:', err);
      return json({ error: 'Failed to record supporter purchase.' }, 500);
    }
  }

  // Shared game scores across all organizations
  if (pathname === '/api/admin/scores' && method === 'PUT') {
    const authCheck = await requireAdminSession(request, db, orgId);
    if ('response' in authCheck) return authCheck.response;
    try {
      const body = await parseJsonBody(request);
      const scoresInput = Array.isArray(body.quarters) ? body.quarters : null;
      if (!scoresInput) {
        return json({ error: 'Expected quarters array in request body.' }, 400);
      }

      const validQuarters = new Set<QuarterKey>(['Q1', 'Q2', 'Q3', 'Q4']);
      const statements: D1PreparedStatement[] = [];

      for (const rawItem of scoresInput) {
        const item = rawItem as Record<string, unknown> | null;
        if (!item || !validQuarters.has(item.quarter as QuarterKey)) {
          return json({ error: 'Scores must be valid non-negative whole numbers.' }, 400);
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

        const isFinalized = item.isFinalized ? 1 : 0;
        statements.push(
          db
            .prepare(`
              UPDATE quarter_scores
              SET team_a_score = ?, team_b_score = ?, is_finalized = ?, updated_at = datetime('now')
              WHERE quarter = ?
            `)
            .bind(aScore, bScore, isFinalized, item.quarter)
        );
      }

      if (statements.length > 0) {
        await db.batch(statements);
      }
      return json({ overview: await getAdminOverview(db, orgId) });
    } catch (err) {
      console.error('PUT /api/admin/scores error:', err);
      return json({ error: 'Failed to update quarter scores.' }, 500);
    }
  }

  if (pathname === '/api/admin/numbers/randomize' && method === 'POST') {
    const authCheck = await requireAdminSession(request, db, orgId);
    if ('response' in authCheck) return authCheck.response;
    try {
      const config = await getBoardConfig(db, orgId);
      if (config.numbersLocked) {
        return json({ error: 'Axis numbers are already drawn and locked for this board.' }, 409);
      }

      const colNumbers = fillRemainingAxisNumbers(config.colNumbers, cryptoShuffle);
      const rowNumbers = fillRemainingAxisNumbers(config.rowNumbers, cryptoShuffle);

      await db
        .prepare(`
          UPDATE organizations
          SET numbers_locked = 1, col_numbers_json = ?, row_numbers_json = ?, updated_at = datetime('now')
          WHERE id = ?
        `)
        .bind(JSON.stringify(colNumbers), JSON.stringify(rowNumbers), orgId)
        .run();

      return json({ overview: await getAdminOverview(db, orgId) });
    } catch (err) {
      console.error('POST /api/admin/numbers/randomize error:', err);
      return json({ error: 'Failed to randomize and lock axis numbers.' }, 500);
    }
  }

  if (pathname === '/api/admin/settings' && method === 'PUT') {
    const authCheck = await requireAdminSession(request, db, orgId);
    if ('response' in authCheck) return authCheck.response;
    try {
      const existing = await getBoardConfig(db, orgId);
      const b = await parseJsonBody(request);

      const orgName =
        typeof b.orgName === 'string' && b.orgName.trim()
          ? b.orgName.trim().slice(0, 50)
          : existing.orgName;
      const orgSubtitle =
        typeof b.orgSubtitle === 'string' && b.orgSubtitle.trim()
          ? b.orgSubtitle.trim().slice(0, 90)
          : existing.orgSubtitle;
      const orgShortMark =
        typeof b.orgShortMark === 'string' && b.orgShortMark.trim()
          ? b.orgShortMark.trim().toUpperCase().slice(0, 3)
          : existing.orgShortMark;
      const fundraiserNote =
        typeof b.fundraiserNote === 'string' && b.fundraiserNote.trim()
          ? b.fundraiserNote.trim().slice(0, 90)
          : existing.fundraiserNote;
      const eventName =
        typeof b.eventName === 'string' && b.eventName.trim()
          ? b.eventName.trim().slice(0, 60)
          : existing.eventName;
      const eventDate =
        typeof b.eventDate === 'string' && b.eventDate.trim()
          ? b.eventDate.trim().slice(0, 60)
          : existing.eventDate;
      const payoutMode =
        b.payoutMode === 'fixed' || b.payoutMode === 'percentage'
          ? b.payoutMode
          : existing.payoutMode;
      const fixedQ1Cents =
        b.fixedQ1Dollars !== undefined ? Math.round(Number(b.fixedQ1Dollars) * 100) : existing.fixedQ1Cents;
      const fixedQ2Cents =
        b.fixedQ2Dollars !== undefined ? Math.round(Number(b.fixedQ2Dollars) * 100) : existing.fixedQ2Cents;
      const fixedQ3Cents =
        b.fixedQ3Dollars !== undefined ? Math.round(Number(b.fixedQ3Dollars) * 100) : existing.fixedQ3Cents;
      const fixedQ4Cents =
        b.fixedQ4Dollars !== undefined ? Math.round(Number(b.fixedQ4Dollars) * 100) : existing.fixedQ4Cents;

      const customPickEnabled =
        typeof b.customPickEnabled === 'boolean' ? b.customPickEnabled : existing.customPickEnabled;
      const customPickLabel =
        typeof b.customPickLabel === 'string' && b.customPickLabel.trim()
          ? b.customPickLabel.trim().slice(0, 40)
          : existing.customPickLabel || DEFAULT_CUSTOM_PICK_LABEL;

      const teamAName = typeof b.teamAName === 'string' ? b.teamAName.trim().slice(0, 40) : '';
      const teamBName = typeof b.teamBName === 'string' ? b.teamBName.trim().slice(0, 40) : '';
      const squarePriceCents = Math.round(Number(b.squarePriceDollars) * 100);
      const americaModePriceCents = Math.round(Number(b.americaModePriceDollars) * 100);
      const potSplitPercent =
        b.potSplitPercent !== undefined ? Math.round(Number(b.potSplitPercent)) : existing.potSplitPercent;
      const venmoHandle = typeof b.venmoHandle === 'string' ? b.venmoHandle.trim().slice(0, 50) : '';
      const venmoUrl = typeof b.venmoUrl === 'string' ? b.venmoUrl.trim().slice(0, 200) : '';
      const organizers = Array.isArray(b.organizers)
        ? sanitizeOrganizersList(b.organizers)
        : existing.organizers;
      const q1Pct = b.q1Pct !== undefined ? Math.round(Number(b.q1Pct)) : existing.q1Pct;
      const q2Pct = b.q2Pct !== undefined ? Math.round(Number(b.q2Pct)) : existing.q2Pct;
      const q3Pct = b.q3Pct !== undefined ? Math.round(Number(b.q3Pct)) : existing.q3Pct;
      const q4Pct = b.q4Pct !== undefined ? Math.round(Number(b.q4Pct)) : existing.q4Pct;

      if (!teamAName || !teamBName) {
        return json({ error: 'Both matchup team names are required.' }, 400);
      }
      if (!Number.isFinite(squarePriceCents) || squarePriceCents < 0) {
        return json({ error: 'Square price must be $0 or more.' }, 400);
      }
      if (
        payoutMode === 'fixed' &&
        [fixedQ1Cents, fixedQ2Cents, fixedQ3Cents, fixedQ4Cents].some(
          (v) => !Number.isFinite(v) || v < 0
        )
      ) {
        return json({ error: 'Fixed quarter payouts must be $0 or more.' }, 400);
      }
      if (
        customPickEnabled &&
        (!Number.isFinite(americaModePriceCents) || americaModePriceCents < squarePriceCents)
      ) {
        return json(
          { error: `${customPickLabel} amount must be at least the square price.` },
          400
        );
      }
      const safeCustomPickPriceCents =
        Number.isFinite(americaModePriceCents) && americaModePriceCents >= squarePriceCents
          ? americaModePriceCents
          : Math.max(squarePriceCents, existing.americaModePriceCents);

      if (
        payoutMode === 'percentage' &&
        (!Number.isFinite(potSplitPercent) || potSplitPercent < 0 || potSplitPercent > 100)
      ) {
        return json({ error: 'Prize pool percentage must be between 0% and 100%.' }, 400);
      }
      if (!venmoHandle || !isSafeHttpsUrl(venmoUrl)) {
        return json({ error: 'Provide a valid Venmo handle and https:// Venmo link.' }, 400);
      }
      if (organizers.length === 0) {
        return json({ error: 'Add at least one organizer name.' }, 400);
      }
      if (
        payoutMode === 'percentage' &&
        ([q1Pct, q2Pct, q3Pct, q4Pct].some((v) => !Number.isFinite(v) || v < 0 || v > 100) ||
          q1Pct + q2Pct + q3Pct + q4Pct !== 100)
      ) {
        return json({ error: 'Quarter payout percentages must add up to exactly 100%.' }, 400);
      }

      const safePotSplit =
        Number.isFinite(potSplitPercent) && potSplitPercent >= 0 && potSplitPercent <= 100
          ? potSplitPercent
          : existing.potSplitPercent;
      const safeFixedQ1 = Number.isFinite(fixedQ1Cents) && fixedQ1Cents >= 0 ? fixedQ1Cents : existing.fixedQ1Cents;
      const safeFixedQ2 = Number.isFinite(fixedQ2Cents) && fixedQ2Cents >= 0 ? fixedQ2Cents : existing.fixedQ2Cents;
      const safeFixedQ3 = Number.isFinite(fixedQ3Cents) && fixedQ3Cents >= 0 ? fixedQ3Cents : existing.fixedQ3Cents;
      const safeFixedQ4 = Number.isFinite(fixedQ4Cents) && fixedQ4Cents >= 0 ? fixedQ4Cents : existing.fixedQ4Cents;
      const safePctsValid =
        [q1Pct, q2Pct, q3Pct, q4Pct].every((v) => Number.isFinite(v) && v >= 0 && v <= 100) &&
        q1Pct + q2Pct + q3Pct + q4Pct === 100;

      await db.batch([
        db
          .prepare(`
            UPDATE game_state
            SET team_a_name = ?, team_b_name = ?, updated_at = datetime('now')
            WHERE id = 1
          `)
          .bind(teamAName, teamBName),
        db
          .prepare(`
            UPDATE organizations
            SET
              name = ?,
              subtitle = ?,
              short_mark = ?,
              fundraiser_note = ?,
              event_name = ?,
              event_date = ?,
              payout_mode = ?,
              fixed_q1_cents = ?,
              fixed_q2_cents = ?,
              fixed_q3_cents = ?,
              fixed_q4_cents = ?,
              custom_pick_enabled = ?,
              custom_pick_label = ?,
              square_price_cents = ?,
              america_mode_price_cents = ?,
              pot_split_percent = ?,
              fixed_prize_pool_cents = ?,
              venmo_handle = ?,
              venmo_url = ?,
              organizers_json = ?,
              contact_primary = ?,
              contact_secondary = ?,
              q1_pct = ?,
              q2_pct = ?,
              q3_pct = ?,
              q4_pct = ?,
              updated_at = datetime('now')
            WHERE id = ?
          `)
          .bind(
            orgName,
            orgSubtitle,
            orgShortMark,
            fundraiserNote,
            eventName,
            eventDate,
            payoutMode,
            safeFixedQ1,
            safeFixedQ2,
            safeFixedQ3,
            safeFixedQ4,
            customPickEnabled ? 1 : 0,
            customPickLabel,
            squarePriceCents,
            safeCustomPickPriceCents,
            safePotSplit,
            0,
            venmoHandle,
            venmoUrl,
            JSON.stringify(organizers),
            organizers[0] ?? '',
            organizers[1] ?? '',
            safePctsValid ? q1Pct : existing.q1Pct,
            safePctsValid ? q2Pct : existing.q2Pct,
            safePctsValid ? q3Pct : existing.q3Pct,
            safePctsValid ? q4Pct : existing.q4Pct,
            orgId
          ),
      ]);

      return json({ overview: await getAdminOverview(db, orgId) });
    } catch (err) {
      console.error('PUT /api/admin/settings error:', err);
      return json({ error: 'Failed to save fundraiser settings.' }, 500);
    }
  }

  if (pathname === '/api/admin/passkeys/invites' && method === 'POST') {
    const authCheck = await requireAdminSession(request, db, orgId);
    if ('response' in authCheck) return authCheck.response;
    try {
      const body = await parseJsonBody(request);
      const rawLabel = typeof body.label === 'string' ? body.label.trim() : '';
      if (!rawLabel) {
        return json({ error: 'Enter a name for the passkey (for example, "Mikey").' }, 400);
      }
      const label = rawLabel.slice(0, 60);
      const inviteId = randomHex(8);
      const rawInviteToken = randomHex(24);
      const tokenHash = await sha256Hex(rawInviteToken);

      await db.batch([
        db.prepare("DELETE FROM passkey_invites WHERE expires_at <= datetime('now')"),
        db
          .prepare(`
            INSERT INTO passkey_invites (id, org_id, token_hash, label, expires_at)
            VALUES (?, ?, ?, ?, datetime('now', ?))
          `)
          .bind(inviteId, orgId, tokenHash, label, `+${INVITE_TTL_DAYS} days`),
      ]);

      const { expectedOrigin } = getWebAuthnOriginAndRpId(request);
      const inviteUrl = `${expectedOrigin}/admin?invite=${rawInviteToken}`;

      return json(
        {
          inviteId,
          label,
          inviteUrl,
          overview: await getAdminOverview(db, orgId),
        },
        201
      );
    } catch (err) {
      console.error('POST /api/admin/passkeys/invites error:', err);
      return json({ error: 'Failed to create passkey invite link.' }, 500);
    }
  }

  if (pathname.startsWith('/api/admin/passkeys/invites/') && method === 'DELETE') {
    const authCheck = await requireAdminSession(request, db, orgId);
    if ('response' in authCheck) return authCheck.response;
    try {
      const targetId = decodeURIComponent(pathname.slice('/api/admin/passkeys/invites/'.length));
      const res = await db
        .prepare('DELETE FROM passkey_invites WHERE id = ? AND org_id = ?')
        .bind(targetId, orgId)
        .run();
      if ((res.meta.changes ?? 0) === 0) {
        return json({ error: 'Invite link not found.' }, 404);
      }
      return json({ overview: await getAdminOverview(db, orgId) });
    } catch (err) {
      console.error('DELETE /api/admin/passkeys/invites error:', err);
      return json({ error: 'Failed to revoke invite link.' }, 500);
    }
  }

  if (pathname.startsWith('/api/admin/passkeys/') && method === 'DELETE') {
    const authCheck = await requireAdminSession(request, db, orgId);
    if ('response' in authCheck) return authCheck.response;
    try {
      const targetId = decodeURIComponent(pathname.slice('/api/admin/passkeys/'.length));
      const countRow = await db
        .prepare('SELECT COUNT(*) AS cnt FROM admin_passkeys WHERE org_id = ?')
        .bind(orgId)
        .first<{ cnt: number }>();
      if ((countRow?.cnt ?? 0) <= 1) {
        return json({ error: 'Cannot delete the last remaining organizer passkey.' }, 400);
      }
      const res = await db
        .prepare('DELETE FROM admin_passkeys WHERE id = ? AND org_id = ?')
        .bind(targetId, orgId)
        .run();
      if ((res.meta.changes ?? 0) === 0) {
        return json({ error: 'Passkey not found.' }, 404);
      }
      return json({ overview: await getAdminOverview(db, orgId) });
    } catch (err) {
      console.error('DELETE /api/admin/passkeys error:', err);
      return json({ error: 'Failed to remove passkey.' }, 500);
    }
  }

  if (pathname === '/api/admin/board/reset' && method === 'POST') {
    const authCheck = await requireAdminSession(request, db, orgId);
    if ('response' in authCheck) return authCheck.response;
    try {
      await db.batch([
        db
          .prepare(`
            UPDATE squares
            SET supporter_id = NULL, transaction_id = NULL, purchase_mode = NULL, assigned_at = NULL
            WHERE org_id = ?
          `)
          .bind(orgId),
        db.prepare('DELETE FROM transactions WHERE org_id = ?').bind(orgId),
        db.prepare('DELETE FROM supporters WHERE org_id = ?').bind(orgId),
        db
          .prepare(`
            UPDATE organizations
            SET numbers_locked = 0, col_numbers_json = NULL, row_numbers_json = NULL, updated_at = datetime('now')
            WHERE id = ?
          `)
          .bind(orgId),
      ]);
      return json({ overview: await getAdminOverview(db, orgId) });
    } catch (err) {
      console.error('POST /api/admin/board/reset error:', err);
      return json({ error: 'Failed to reset board data.' }, 500);
    }
  }

  return json({ error: 'API route not found.' }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env);
    }

    const assetResponse = await env.ASSETS.fetch(request);
    const contentType = assetResponse.headers.get('content-type') || '';
    if (request.method === 'GET' && contentType.toLowerCase().includes('text/html')) {
      const rawHtml = await assetResponse.text();
      const rewrittenHtml = injectShareMetaTags(rawHtml, {
        origin: url.origin,
        pathname: url.pathname,
      });
      const headers = new Headers(assetResponse.headers);
      headers.delete('content-length');
      return new Response(rewrittenHtml, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers,
      });
    }

    return assetResponse;
  },
};
