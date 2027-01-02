-- Add event name/date and configurable fixed vs. percentage payout mode (default fixed $150/$150/$150/$300)
ALTER TABLE organizations ADD COLUMN event_name TEXT NOT NULL DEFAULT 'Super Bowl LXI';
ALTER TABLE organizations ADD COLUMN event_date TEXT NOT NULL DEFAULT 'February 14, 2027';
ALTER TABLE organizations ADD COLUMN payout_mode TEXT NOT NULL DEFAULT 'fixed';
ALTER TABLE organizations ADD COLUMN fixed_q1_cents INTEGER NOT NULL DEFAULT 15000;
ALTER TABLE organizations ADD COLUMN fixed_q2_cents INTEGER NOT NULL DEFAULT 15000;
ALTER TABLE organizations ADD COLUMN fixed_q3_cents INTEGER NOT NULL DEFAULT 15000;
ALTER TABLE organizations ADD COLUMN fixed_q4_cents INTEGER NOT NULL DEFAULT 30000;
