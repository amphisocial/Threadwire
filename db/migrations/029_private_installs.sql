-- Private installs: a company running Threadwire in its own cloud.
--
-- licenses_issued  kept on Threadwire's own server: every license key a
--                  platform admin issued, so it can be looked up or re-copied.
--                  Stays empty in a customer's install.
-- tw_install       kept in a customer's install: one row with the install's id
--                  and the latest time it has seen, so a server clock wound
--                  back to stretch a license is noticed. Empty on Threadwire's
--                  own server.
-- Safe to run more than once.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS licenses_issued (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    license_id   text NOT NULL UNIQUE,
    customer     text NOT NULL,
    products     text[] NOT NULL,
    expires_on   date NOT NULL,
    max_users    integer,
    site         text,
    note         text,
    license_key  text NOT NULL,
    issued_by    uuid REFERENCES users(id) ON DELETE SET NULL,
    issued_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS licenses_issued_customer_idx ON licenses_issued (lower(customer));

CREATE TABLE IF NOT EXISTS tw_install (
    id           integer PRIMARY KEY CHECK (id = 1),
    install_id   uuid NOT NULL DEFAULT gen_random_uuid(),
    last_seen    timestamptz NOT NULL DEFAULT now(),
    license_id   text
);
