-- One company-wide plan for every Threadwire product, by number of users,
-- each with a starting storage allowance. Replaces the per-product
-- Pro / Gold / Platinum seat blocks (product_tiers stays, unused, so nothing
-- is lost).
--
--   team        1 to 25 users     25 GB
--   business   26 to 100 users   100 GB
--   scale     101 to 500 users   500 GB
--   enterprise  no user limit      3 TB to start
--
-- storage_limit_gb, when set, overrides the plan's starting storage (for an
-- Enterprise company that has bought more).
--
-- users.approval_status: someone who signs up with the name of a company that
-- already exists waits as 'pending' until that company's admin approves them,
-- instead of joining straight away.

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS plan text NOT NULL DEFAULT 'team';

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS storage_limit_gb integer;

DO $$ BEGIN
  ALTER TABLE organizations ADD CONSTRAINT organizations_plan_check
    CHECK (plan IN ('team', 'business', 'scale', 'enterprise'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'approved';

DO $$ BEGIN
  ALTER TABLE users ADD CONSTRAINT users_approval_status_check
    CHECK (approval_status IN ('approved', 'pending'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Put every existing company on the smallest plan that fits what it already
-- has, so nobody is cut off: its licensed users, or the largest seat block it
-- bought under the old tiers. Companies marked Enterprise go to Enterprise.
-- Runs only once (the marker below), so a plan changed later is never undone.
CREATE TABLE IF NOT EXISTS schema_markers (name text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now());

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = '026_company_plans_backfill') THEN
    UPDATE organizations o
       SET plan = CASE
         WHEN o.enterprise THEN 'enterprise'
         WHEN need.n <= 25 THEN 'team'
         WHEN need.n <= 100 THEN 'business'
         WHEN need.n <= 500 THEN 'scale'
         ELSE 'enterprise' END
      FROM (
        SELECT o2.id,
               GREATEST(
                 (SELECT count(*) FROM users u WHERE u.org_id = o2.id AND u.is_active AND u.license_assigned),
                 COALESCE((SELECT max(CASE t.value #>> '{}' WHEN 'platinum' THEN 100 WHEN 'gold' THEN 50 WHEN 'pro' THEN 10 ELSE 0 END)
                             FROM jsonb_each(COALESCE(o2.product_tiers, '{}'::jsonb)) t), 0)
               ) AS n
          FROM organizations o2
      ) need
     WHERE need.id = o.id;
    INSERT INTO schema_markers (name) VALUES ('026_company_plans_backfill');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS users_org_approval ON users (org_id, approval_status);
