-- Switch prize pool from fixed dollar amount to percentage split (10% prize pool / 90% team default)
UPDATE organizations
SET
  pot_split_percent = 10,
  fixed_prize_pool_cents = 0,
  updated_at = datetime('now')
WHERE fixed_prize_pool_cents > 0 AND pot_split_percent = 0;
