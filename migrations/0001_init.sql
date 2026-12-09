-- Cloudflare D1 migration for Bobcats Super Bowl Squares
-- Apply with: npx wrangler d1 execute superbowl --remote --file=./migrations/0001_init.sql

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
);

CREATE TABLE IF NOT EXISTS supporters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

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
);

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
);

CREATE TABLE IF NOT EXISTS quarter_scores (
  quarter TEXT PRIMARY KEY CHECK (quarter IN ('Q1', 'Q2', 'Q3', 'Q4')),
  team_a_score INTEGER,
  team_b_score INTEGER,
  is_finalized INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS admin_passkeys (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  transports_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_used_at TEXT
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  passkey_id TEXT NOT NULL,
  passkey_label TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  FOREIGN KEY (passkey_id) REFERENCES admin_passkeys(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS webauthn_challenges (
  id TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS passkey_invites (
  id TEXT PRIMARY KEY,
  token_hash TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_squares_supporter ON squares(supporter_id);
CREATE INDEX IF NOT EXISTS idx_squares_transaction ON squares(transaction_id);
CREATE INDEX IF NOT EXISTS idx_transactions_supporter ON transactions(supporter_id);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires ON admin_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_webauthn_challenges_expires ON webauthn_challenges(expires_at);
CREATE INDEX IF NOT EXISTS idx_passkey_invites_expires ON passkey_invites(expires_at);

INSERT OR IGNORE INTO board_config (id) VALUES (1);

INSERT OR IGNORE INTO quarter_scores (quarter) VALUES ('Q1'), ('Q2'), ('Q3'), ('Q4');

WITH RECURSIVE digits(n) AS (
  SELECT 0
  UNION ALL
  SELECT n + 1 FROM digits WHERE n < 9
)
INSERT OR IGNORE INTO squares (row_index, col_index)
SELECT r.n, c.n FROM digits r CROSS JOIN digits c;
