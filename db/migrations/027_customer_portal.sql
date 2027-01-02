-- Customer portal: people from a Threadwire customer's own customers, who
-- sign in only to Threadwire Docs and see only what is shared with their
-- company. They never count toward the Threadwire plan's user limit.
--
-- portal_customer is the id of the customer record in that company's Docs
-- vault; portal_customer_name is kept for lists and emails.
ALTER TABLE users   ADD COLUMN IF NOT EXISTS portal_customer      text;
ALTER TABLE users   ADD COLUMN IF NOT EXISTS portal_customer_name text;
ALTER TABLE invites ADD COLUMN IF NOT EXISTS portal_customer      text;
ALTER TABLE invites ADD COLUMN IF NOT EXISTS portal_customer_name text;

CREATE INDEX IF NOT EXISTS users_org_portal ON users (org_id, portal_customer) WHERE portal_customer IS NOT NULL;

-- Terms of Service: when each person accepted, and which version.
ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_version     text;
