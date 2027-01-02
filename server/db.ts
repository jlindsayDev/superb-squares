import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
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
} from '../src/shared/types.ts';
import { parseAxisNumbersJson } from '../src/shared/americaMode.ts';
import {
  DEFAULT_CUSTOM_PICK_LABEL,
  DEFAULT_EVENT_DATE,
  DEFAULT_EVENT_NAME,
  DEFAULT_ORG_SEEDS,
  DEFAULT_ORG_SLUG,
  parseOrganizersList,
} from '../src/shared/orgs.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'bobcats-squares.db');
export const db = new Database(dbPath);
db.pragma('busy_timeout = 5000');
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

const QUARTER_LABELS: Record<QuarterKey, string> = {
  Q1: '1st Quarter',
  Q2: 'Halftime',
  Q3: '3rd Quarter',
  Q4: 'Final Score',
};

function tableExists(name: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name) as { name: string } | undefined;
  return Boolean(row);
}

function columnExists(table: string, col: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return cols.some((c) => c.name === col);
}

/**
 * Safely upgrades any pre-existing single-org local SQLite DB to the multi-org schema
 * without losing existing Bobcats data, passkeys, or scores.
 */
function migrateLegacySingleOrgIfNeeded(): void {
  if (!tableExists('board_config') || tableExists('organizations')) {
    return;
  }

  db.pragma('foreign_keys = OFF');
  try {
    const migrate = db.transaction(() => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS game_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          team_a_name TEXT NOT NULL DEFAULT 'Kansas City',
          team_b_name TEXT NOT NULL DEFAULT 'Philadelphia',
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        INSERT OR IGNORE INTO game_state (id, team_a_name, team_b_name)
        SELECT 1, team_a_name, team_b_name FROM board_config WHERE id = 1;

        INSERT OR IGNORE INTO game_state (id, team_a_name, team_b_name)
        VALUES (1, 'Kansas City', 'Philadelphia');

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
          venmo_handle TEXT NOT NULL DEFAULT '@TeamFundraiser',
          venmo_url TEXT NOT NULL DEFAULT 'https://venmo.com/',
          contact_primary TEXT NOT NULL DEFAULT 'Organizer',
          contact_secondary TEXT NOT NULL DEFAULT '',
          q1_pct INTEGER NOT NULL DEFAULT 15,
          q2_pct INTEGER NOT NULL DEFAULT 25,
          q3_pct INTEGER NOT NULL DEFAULT 20,
          q4_pct INTEGER NOT NULL DEFAULT 40,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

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
        FROM board_config WHERE id = 1;
      `);

      for (const tbl of [
        'supporters',
        'transactions',
        'admin_passkeys',
        'admin_sessions',
        'passkey_invites',
      ]) {
        if (tableExists(tbl) && !columnExists(tbl, 'org_id')) {
          db.exec(`ALTER TABLE ${tbl} ADD COLUMN org_id TEXT NOT NULL DEFAULT 'bobcats';`);
        }
      }

      if (tableExists('squares') && !columnExists('squares', 'org_id')) {
        db.exec(`
          CREATE TABLE squares_v2 (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            org_id TEXT NOT NULL DEFAULT 'bobcats',
            row_index INTEGER NOT NULL CHECK (row_index >= 0 AND row_index <= 9),
            col_index INTEGER NOT NULL CHECK (col_index >= 0 AND col_index <= 9),
            supporter_id INTEGER,
            transaction_id INTEGER,
            purchase_mode TEXT CHECK (purchase_mode IN ('standard', 'america_mode')),
            effective_from_quarter INTEGER NOT NULL DEFAULT 1,
            assigned_at TEXT,
            UNIQUE(org_id, row_index, col_index),
            FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE,
            FOREIGN KEY (supporter_id) REFERENCES supporters(id),
            FOREIGN KEY (transaction_id) REFERENCES transactions(id)
          );

          INSERT INTO squares_v2 (
            id, org_id, row_index, col_index, supporter_id, transaction_id,
            purchase_mode, effective_from_quarter, assigned_at
          )
          SELECT
            id, 'bobcats', row_index, col_index, supporter_id, transaction_id,
            purchase_mode, effective_from_quarter, assigned_at
          FROM squares;

          DROP TABLE squares;
          ALTER TABLE squares_v2 RENAME TO squares;
        `);
      }
    });
    migrate();
  } finally {
    db.pragma('foreign_keys = ON');
  }
}

migrateLegacySingleOrgIfNeeded();

// Apply multi-organization schema (idempotent)
const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf-8');
db.exec(schemaSql);

// One-time auto-upgrade for legacy fixed_prize_pool_cents column
if (tableExists('organizations') && !columnExists('organizations', 'fixed_prize_pool_cents')) {
  db.exec(`
    ALTER TABLE organizations ADD COLUMN fixed_prize_pool_cents INTEGER NOT NULL DEFAULT 0;
    UPDATE organizations
    SET
      pot_split_percent = 10,
      custom_pick_enabled = 0,
      fixed_prize_pool_cents = 0,
      updated_at = datetime('now');
  `);
}

// One-time migration from fixed prize pool to percentage-based prize pool (default 10% prizes / 90% team)
if (tableExists('organizations') && columnExists('organizations', 'fixed_prize_pool_cents')) {
  db.exec(`
    UPDATE organizations
    SET pot_split_percent = 10, fixed_prize_pool_cents = 0, updated_at = datetime('now')
    WHERE fixed_prize_pool_cents > 0 AND pot_split_percent = 0;
  `);
}

// One-time auto-upgrade for variable organizers_json list
if (tableExists('organizations') && !columnExists('organizations', 'organizers_json')) {
  db.exec(`ALTER TABLE organizations ADD COLUMN organizers_json TEXT;`);
  const existingOrgs = db
    .prepare('SELECT id, contact_primary, contact_secondary FROM organizations')
    .all() as Array<{ id: string; contact_primary: string; contact_secondary: string }>;
  const updateOrg = db.prepare('UPDATE organizations SET organizers_json = ? WHERE id = ?');
  for (const row of existingOrgs) {
    const list = parseOrganizersList(null, row.contact_primary, row.contact_secondary);
    updateOrg.run(JSON.stringify(list), row.id);
  }
}

// One-time auto-upgrade for event name/date and fixed vs. percentage payout mode
if (tableExists('organizations')) {
  if (!columnExists('organizations', 'event_name')) {
    db.exec(`ALTER TABLE organizations ADD COLUMN event_name TEXT NOT NULL DEFAULT 'Super Bowl LXI';`);
  }
  if (!columnExists('organizations', 'event_date')) {
    db.exec(`ALTER TABLE organizations ADD COLUMN event_date TEXT NOT NULL DEFAULT 'February 14, 2027';`);
  }
  if (!columnExists('organizations', 'payout_mode')) {
    db.exec(`ALTER TABLE organizations ADD COLUMN payout_mode TEXT NOT NULL DEFAULT 'fixed';`);
  }
  if (!columnExists('organizations', 'fixed_q1_cents')) {
    db.exec(`ALTER TABLE organizations ADD COLUMN fixed_q1_cents INTEGER NOT NULL DEFAULT 15000;`);
  }
  if (!columnExists('organizations', 'fixed_q2_cents')) {
    db.exec(`ALTER TABLE organizations ADD COLUMN fixed_q2_cents INTEGER NOT NULL DEFAULT 15000;`);
  }
  if (!columnExists('organizations', 'fixed_q3_cents')) {
    db.exec(`ALTER TABLE organizations ADD COLUMN fixed_q3_cents INTEGER NOT NULL DEFAULT 15000;`);
  }
  if (!columnExists('organizations', 'fixed_q4_cents')) {
    db.exec(`ALTER TABLE organizations ADD COLUMN fixed_q4_cents INTEGER NOT NULL DEFAULT 30000;`);
  }
}

function ensureSquaresForOrg(orgId: string): void {
  const countRow = db
    .prepare('SELECT COUNT(*) as cnt FROM squares WHERE org_id = ?')
    .get(orgId) as { cnt: number };
  if (countRow.cnt >= 100) return;

  const insertSquare = db.prepare(
    'INSERT OR IGNORE INTO squares (org_id, row_index, col_index) VALUES (?, ?, ?)'
  );
  const seedGrid = db.transaction(() => {
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 10; c++) {
        insertSquare.run(orgId, r, c);
      }
    }
  });
  seedGrid();
}

function ensureBaseRows(): void {
  const existingGame = db.prepare('SELECT id FROM game_state WHERE id = 1').get();
  if (!existingGame) {
    db.prepare(`
      INSERT INTO game_state (id, team_a_name, team_b_name)
      VALUES (1, 'Kansas City', 'Philadelphia')
    `).run();
  }

  const insertOrg = db.prepare(`
    INSERT OR IGNORE INTO organizations (
      id, subdomain, name, subtitle, short_mark, fundraiser_note,
      event_name, event_date, payout_mode, fixed_q1_cents, fixed_q2_cents, fixed_q3_cents, fixed_q4_cents,
      square_price_cents, custom_pick_enabled, custom_pick_label, america_mode_price_cents,
      pot_split_percent, fixed_prize_pool_cents, numbers_locked, col_numbers_json, row_numbers_json,
      venmo_handle, venmo_url, contact_primary, contact_secondary, organizers_json,
      q1_pct, q2_pct, q3_pct, q4_pct
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const seed of DEFAULT_ORG_SEEDS) {
    insertOrg.run(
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
      seed.organizers[0] ?? '',
      seed.organizers[1] ?? '',
      JSON.stringify(seed.organizers),
      seed.q1Pct,
      seed.q2Pct,
      seed.q3Pct,
      seed.q4Pct
    );
    ensureSquaresForOrg(seed.id);
  }

  const quarterCountRow = db
    .prepare('SELECT COUNT(*) as cnt FROM quarter_scores')
    .get() as { cnt: number };
  if (quarterCountRow.cnt === 0) {
    const insertQuarter = db.prepare(
      'INSERT INTO quarter_scores (quarter, team_a_score, team_b_score, is_finalized) VALUES (?, NULL, NULL, 0)'
    );
    const seedQuarters = db.transaction(() => {
      for (const q of ['Q1', 'Q2', 'Q3', 'Q4'] as QuarterKey[]) {
        insertQuarter.run(q);
      }
    });
    seedQuarters();
  }
}

ensureBaseRows();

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
  contact_primary: string;
  contact_secondary: string;
  organizers_json: string | null;
  q1_pct: number;
  q2_pct: number;
  q3_pct: number;
  q4_pct: number;
}

interface RawGameStateRow {
  team_a_name: string;
  team_b_name: string;
}

export function getBoardConfig(orgId: string = DEFAULT_ORG_SLUG): BoardConfig {
  const row = db
    .prepare('SELECT * FROM organizations WHERE id = ?')
    .get(orgId) as RawOrgRow | undefined;
  if (!row) {
    throw new Error(`ORGANIZATION_NOT_FOUND:${orgId}`);
  }
  const game = db
    .prepare('SELECT team_a_name, team_b_name FROM game_state WHERE id = 1')
    .get() as RawGameStateRow;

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
    teamAName: game.team_a_name,
    teamBName: game.team_b_name,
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

export function getPublicBoard(orgId: string = DEFAULT_ORG_SLUG): PublicBoardResponse {
  ensureSquaresForOrg(orgId);
  const config = getBoardConfig(orgId);

  const rawSquares = db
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
    .all(orgId) as Array<{
      id: number;
      row_index: number;
      col_index: number;
      supporter_id: number | null;
      supporter_name: string | null;
      purchase_mode: PurchaseMode | null;
      assigned_at: string | null;
    }>;

  const totalsRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(amount_paid_cents), 0) AS total_collected,
        COALESCE(SUM(pot_cents), 0) AS total_pot,
        COALESCE(SUM(organizer_cents), 0) AS total_organizer
      FROM transactions
      WHERE org_id = ?
    `)
    .get(orgId) as {
      total_collected: number;
      total_pot: number;
      total_organizer: number;
    };

  let squaresSold = 0;
  let standardSquaresSold = 0;
  let americaModeSquaresSold = 0;
  for (const s of rawSquares) {
    if (s.supporter_id !== null) {
      squaresSold++;
      if (s.purchase_mode === 'america_mode') {
        americaModeSquaresSold++;
      } else {
        standardSquaresSold++;
      }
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
    : Math.round((totalsRow.total_collected * config.potSplitPercent) / 100);
  const organizerNetCents = isFixedPayout
    ? Math.max(0, totalsRow.total_collected - prizePotCents)
    : totalsRow.total_collected - prizePotCents;

  const stats: BoardStats = {
    totalSquares: 100,
    squaresSold,
    squaresRemaining: 100 - squaresSold,
    standardSquaresSold,
    americaModeSquaresSold,
    totalCollectedCents: totalsRow.total_collected,
    prizePotCents,
    organizerNetCents,
  };

  const pctByQuarter: Record<QuarterKey, number> = {
    Q1: config.q1Pct,
    Q2: config.q2Pct,
    Q3: config.q3Pct,
    Q4: config.q4Pct,
  };

  const rawQuarters = db
    .prepare('SELECT quarter, team_a_score, team_b_score, is_finalized FROM quarter_scores ORDER BY quarter ASC')
    .all() as Array<{
      quarter: QuarterKey;
      team_a_score: number | null;
      team_b_score: number | null;
      is_finalized: number;
    }>;

  const winningMap = new Map<string, QuarterKey[]>();
  const squareLookup = new Map<string, (typeof rawSquares)[number]>();
  for (const sq of rawSquares) {
    squareLookup.set(`${sq.row_index}-${sq.col_index}`, sq);
  }

  const quarters: QuarterResult[] = rawQuarters.map((q) => {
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

  const rawTopSupporters = db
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
    .all(orgId) as Array<{
      supporter_id: number;
      name: string;
      total_squares: number;
      standard_squares: number;
      america_mode_squares: number;
      total_donated_cents: number;
    }>;

  const topSupporters: TopSupporter[] = rawTopSupporters.map((r) => ({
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

export function getAdminOverview(orgId: string = DEFAULT_ORG_SLUG): AdminOverviewResponse {
  const board = getPublicBoard(orgId);

  const rawSupporters = db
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
    .all(orgId) as Array<{
      id: number;
      name: string;
      contact: string;
      created_at: string;
      total_squares: number;
      total_donated_cents: number;
    }>;

  const supporters: SupporterRecord[] = rawSupporters.map((s) => ({
    id: s.id,
    name: s.name,
    contact: s.contact,
    createdAt: s.created_at,
    totalSquares: s.total_squares,
    totalDonatedCents: s.total_donated_cents,
  }));

  const rawTransactions = db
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
    .all(orgId) as Array<{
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
    }>;

  const assignedSquaresRows = db
    .prepare(`
      SELECT transaction_id, row_index, col_index
      FROM squares
      WHERE org_id = ? AND transaction_id IS NOT NULL
      ORDER BY row_index ASC, col_index ASC
    `)
    .all(orgId) as Array<{ transaction_id: number; row_index: number; col_index: number }>;

  const sqByTx = new Map<number, Array<{ rowIndex: number; colIndex: number }>>();
  for (const r of assignedSquaresRows) {
    const arr = sqByTx.get(r.transaction_id) ?? [];
    arr.push({ rowIndex: r.row_index, colIndex: r.col_index });
    sqByTx.set(r.transaction_id, arr);
  }

  const transactions: TransactionRecord[] = rawTransactions.map((t) => ({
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

  const rawPasskeys = db
    .prepare('SELECT id, label, created_at, last_used_at FROM admin_passkeys WHERE org_id = ? ORDER BY created_at ASC')
    .all(orgId) as Array<{
      id: string;
      label: string;
      created_at: string;
      last_used_at: string | null;
    }>;

  const passkeys: PasskeyRecord[] = rawPasskeys.map((p) => ({
    id: p.id,
    label: p.label,
    createdAt: p.created_at,
    lastUsedAt: p.last_used_at,
  }));

  const rawInvites = db
    .prepare(`
      SELECT id, label, created_at, expires_at
      FROM passkey_invites
      WHERE org_id = ? AND used_at IS NULL AND expires_at > datetime('now')
      ORDER BY created_at DESC
    `)
    .all(orgId) as Array<{
      id: string;
      label: string;
      created_at: string;
      expires_at: string;
    }>;

  const invites = rawInvites.map((inv) => ({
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

export function cryptoShuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Clears only this organization's squares, transactions, supporters, and axis numbers.
 * Shared quarter scores and other organizations' boards remain untouched.
 */
export function resetBoardData(orgId: string): void {
  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE squares
      SET supporter_id = NULL, transaction_id = NULL, purchase_mode = NULL, assigned_at = NULL
      WHERE org_id = ?
    `).run(orgId);
    db.prepare('DELETE FROM transactions WHERE org_id = ?').run(orgId);
    db.prepare('DELETE FROM supporters WHERE org_id = ?').run(orgId);
    db.prepare(`
      UPDATE organizations
      SET numbers_locked = 0, col_numbers_json = NULL, row_numbers_json = NULL, updated_at = datetime('now')
      WHERE id = ?
    `).run(orgId);
  });
  tx();
}
