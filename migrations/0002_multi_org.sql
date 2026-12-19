-- Cloudflare D1 migration: Multi-Organization Support & Custom Pick Mode Toggle
-- Preserves all existing Bobcats board data, supporters, transactions, and passkeys under org_id='bobcats'
-- and adds HotShots ('hotshots') sharing game_state and quarter_scores.
-- Apply with: npx wrangler d1 execute superbowl --remote --file=./migrations/0002_multi_org.sql

PRAGMA foreign_keys = OFF;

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

-- Migrate existing board_config into 'bobcats' organization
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

-- Ensure default 'bobcats' and 'hotshots' exist
INSERT OR IGNORE INTO organizations (
  id, subdomain, name, subtitle, short_mark, fundraiser_note,
  square_price_cents, custom_pick_enabled, custom_pick_label, america_mode_price_cents,
  pot_split_percent, venmo_handle, venmo_url, contact_primary, contact_secondary
) VALUES (
  'bobcats', 'bobcats', 'Bobcats', 'Bobcats Softball Team Fundraiser', 'BC', 'Gear, fields & tournament fees',
  2000, 1, 'America Mode', 10000,
  50, '@BobcatsSoftball', 'https://venmo.com/u/BobcatsSoftball', 'Doug Smith', 'Josh Lindsay'
);

INSERT OR IGNORE INTO organizations (
  id, subdomain, name, subtitle, short_mark, fundraiser_note,
  square_price_cents, custom_pick_enabled, custom_pick_label, america_mode_price_cents,
  pot_split_percent, venmo_handle, venmo_url, contact_primary, contact_secondary
) VALUES (
  'hotshots', 'hotshots', 'HotShots', 'HotShots Team Fundraiser', 'HS', 'Team gear, travel & tournament fees',
  2000, 0, 'Pick-Your-Numbers', 10000,
  50, '@HotShotsSoftball', 'https://venmo.com/u/HotShotsSoftball', 'Mikey', 'Ivory & Josh'
);

-- Scope supporters, transactions, passkeys, sessions, invites, challenges by org_id
ALTER TABLE supporters ADD COLUMN org_id TEXT NOT NULL DEFAULT 'bobcats';
ALTER TABLE transactions ADD COLUMN org_id TEXT NOT NULL DEFAULT 'bobcats';
ALTER TABLE admin_passkeys ADD COLUMN org_id TEXT NOT NULL DEFAULT 'bobcats';
ALTER TABLE admin_sessions ADD COLUMN org_id TEXT NOT NULL DEFAULT 'bobcats';
ALTER TABLE passkey_invites ADD COLUMN org_id TEXT NOT NULL DEFAULT 'bobcats';
ALTER TABLE webauthn_challenges ADD COLUMN org_id TEXT NOT NULL DEFAULT 'bobcats';

-- Rebuild squares table with UNIQUE(org_id, row_index, col_index) while preserving existing Bobcats squares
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
  UNIQUE(org_id, row_index, col_index),
  FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (supporter_id) REFERENCES supporters(id),
  FOREIGN KEY (transaction_id) REFERENCES transactions(id)
);

INSERT OR IGNORE INTO squares_v2 (
  id, org_id, row_index, col_index, supporter_id, transaction_id,
  purchase_mode, effective_from_quarter, assigned_at
)
SELECT
  id, 'bobcats', row_index, col_index, supporter_id, transaction_id,
  purchase_mode, effective_from_quarter, assigned_at
FROM squares;

DROP TABLE squares;
ALTER TABLE squares_v2 RENAME TO squares;

-- Seed 100 open squares for HotShots (and ensure Bobcats has all 100)
WITH RECURSIVE digits(n) AS (
  SELECT 0
  UNION ALL
  SELECT n + 1 FROM digits WHERE n < 9
)
INSERT OR IGNORE INTO squares (org_id, row_index, col_index)
SELECT 'bobcats', r.n, c.n FROM digits r CROSS JOIN digits c;

WITH RECURSIVE digits(n) AS (
  SELECT 0
  UNION ALL
  SELECT n + 1 FROM digits WHERE n < 9
)
INSERT OR IGNORE INTO squares (org_id, row_index, col_index)
SELECT 'hotshots', r.n, c.n FROM digits r CROSS JOIN digits c;

CREATE INDEX IF NOT EXISTS idx_organizations_subdomain ON organizations(subdomain);
CREATE INDEX IF NOT EXISTS idx_supporters_org ON supporters(org_id);
CREATE INDEX IF NOT EXISTS idx_squares_org ON squares(org_id);
CREATE INDEX IF NOT EXISTS idx_squares_supporter ON squares(supporter_id);
CREATE INDEX IF NOT EXISTS idx_squares_transaction ON squares(transaction_id);
CREATE INDEX IF NOT EXISTS idx_transactions_org ON transactions(org_id);
CREATE INDEX IF NOT EXISTS idx_transactions_supporter ON transactions(supporter_id);
CREATE INDEX IF NOT EXISTS idx_admin_passkeys_org ON admin_passkeys(org_id);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_org ON admin_sessions(org_id);
CREATE INDEX IF NOT EXISTS idx_passkey_invites_org ON passkey_invites(org_id);

PRAGMA foreign_keys = ON;
