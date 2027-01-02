-- Cloudflare D1-compatible SQLite schema for Palm Springs Hotshots Super Bowl Squares

CREATE TABLE IF NOT EXISTS game_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  team_a_name TEXT NOT NULL DEFAULT 'Kansas City',
  team_b_name TEXT NOT NULL DEFAULT 'Philadelphia',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  subdomain TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT 'Palm Springs Hotshots Fundraiser',
  short_mark TEXT NOT NULL DEFAULT 'HS',
  fundraiser_note TEXT NOT NULL DEFAULT 'Team gear, travel & tournament fees',
  event_name TEXT NOT NULL DEFAULT 'Super Bowl LXI',
  event_date TEXT NOT NULL DEFAULT 'February 14, 2027',
  payout_mode TEXT NOT NULL DEFAULT 'fixed',
  fixed_q1_cents INTEGER NOT NULL DEFAULT 15000,
  fixed_q2_cents INTEGER NOT NULL DEFAULT 15000,
  fixed_q3_cents INTEGER NOT NULL DEFAULT 15000,
  fixed_q4_cents INTEGER NOT NULL DEFAULT 30000,
  square_price_cents INTEGER NOT NULL DEFAULT 2000,
  custom_pick_enabled INTEGER NOT NULL DEFAULT 0,
  custom_pick_label TEXT NOT NULL DEFAULT 'Pick-Your-Numbers',
  america_mode_price_cents INTEGER NOT NULL DEFAULT 10000,
  pot_split_percent INTEGER NOT NULL DEFAULT 10,
  fixed_prize_pool_cents INTEGER NOT NULL DEFAULT 0,
  numbers_locked INTEGER NOT NULL DEFAULT 0,
  col_numbers_json TEXT,
  row_numbers_json TEXT,
  venmo_handle TEXT NOT NULL DEFAULT '@HotShotsSoftball',
  venmo_url TEXT NOT NULL DEFAULT 'https://venmo.com/u/HotShotsSoftball',
  contact_primary TEXT NOT NULL DEFAULT 'Mikey',
  contact_secondary TEXT NOT NULL DEFAULT 'Ivory',
  organizers_json TEXT,
  q1_pct INTEGER NOT NULL DEFAULT 20,
  q2_pct INTEGER NOT NULL DEFAULT 20,
  q3_pct INTEGER NOT NULL DEFAULT 20,
  q4_pct INTEGER NOT NULL DEFAULT 40,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS supporters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT NOT NULL DEFAULT 'hotshots',
  name TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT NOT NULL DEFAULT 'hotshots',
  supporter_id INTEGER NOT NULL,
  purchase_mode TEXT NOT NULL CHECK (purchase_mode IN ('standard', 'america_mode')),
  square_count INTEGER NOT NULL CHECK (square_count >= 1),
  amount_paid_cents INTEGER NOT NULL CHECK (amount_paid_cents >= 0),
  pot_cents INTEGER NOT NULL CHECK (pot_cents >= 0),
  organizer_cents INTEGER NOT NULL CHECK (organizer_cents >= 0),
  payment_method TEXT NOT NULL DEFAULT 'Venmo',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (supporter_id) REFERENCES supporters(id)
);

CREATE TABLE IF NOT EXISTS squares (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT NOT NULL DEFAULT 'hotshots',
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

CREATE TABLE IF NOT EXISTS quarter_scores (
  quarter TEXT PRIMARY KEY CHECK (quarter IN ('Q1', 'Q2', 'Q3', 'Q4')),
  team_a_score INTEGER,
  team_b_score INTEGER,
  is_finalized INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS admin_passkeys (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT 'hotshots',
  label TEXT NOT NULL,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  transports_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_used_at TEXT,
  FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT 'hotshots',
  passkey_id TEXT NOT NULL,
  passkey_label TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (passkey_id) REFERENCES admin_passkeys(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS passkey_invites (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT 'hotshots',
  token_hash TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  used_at TEXT,
  FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_organizations_subdomain ON organizations(subdomain);
CREATE INDEX IF NOT EXISTS idx_supporters_org ON supporters(org_id);
CREATE INDEX IF NOT EXISTS idx_squares_org ON squares(org_id);
CREATE INDEX IF NOT EXISTS idx_squares_supporter ON squares(supporter_id);
CREATE INDEX IF NOT EXISTS idx_squares_transaction ON squares(transaction_id);
CREATE INDEX IF NOT EXISTS idx_transactions_org ON transactions(org_id);
CREATE INDEX IF NOT EXISTS idx_transactions_supporter ON transactions(supporter_id);
CREATE INDEX IF NOT EXISTS idx_admin_passkeys_org ON admin_passkeys(org_id);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_org ON admin_sessions(org_id);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires ON admin_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_passkey_invites_org ON passkey_invites(org_id);
CREATE INDEX IF NOT EXISTS idx_passkey_invites_expires ON passkey_invites(expires_at);
