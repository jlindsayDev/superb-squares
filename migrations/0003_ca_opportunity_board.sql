-- Cloudflare D1 migration: California Free-Entry Opportunity Board + Fixed Prize Pool
-- Decouples fixed sponsor/team quarter prizes from optional supporter donations so 100% of
-- voluntary team donations support the team and free entries have equal odds.

ALTER TABLE organizations ADD COLUMN fixed_prize_pool_cents INTEGER NOT NULL DEFAULT 20000;

UPDATE organizations
SET
  pot_split_percent = 0,
  custom_pick_enabled = 0,
  fixed_prize_pool_cents = 20000,
  updated_at = datetime('now');
