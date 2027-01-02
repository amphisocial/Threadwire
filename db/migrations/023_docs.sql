-- Migration 023: Threadwire Docs (doc.threadwire.ai) keeps its records in
-- Postgres. Safe to run more than once.
--
--   doc_vaults  one row per company: classes, properties, workflows, documents,
--               versions, permissions, comments and the audit trail, as the
--               vault rules in apps/doc/src/core read and write them.
--   doc_files   one row per stored file: its checksum, size and type. The bytes
--               stay on the server's disk (~/threadwire-doc-data/<org>/files),
--               named by checksum.
--   doc_events  one row per change, for a history you can query with SQL.

CREATE TABLE IF NOT EXISTS doc_vaults (
  org_id      uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  state       jsonb NOT NULL,
  rev         bigint NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS doc_files (
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  sha256      text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes  bigint NOT NULL,
  mime        text NOT NULL DEFAULT 'application/octet-stream',
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, sha256)
);

CREATE TABLE IF NOT EXISTS doc_events (
  id          bigserial PRIMARY KEY,
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  rev         bigint NOT NULL,
  user_email  text,
  op          text NOT NULL,
  object_id   text,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS doc_events_org_at ON doc_events (org_id, at DESC);
