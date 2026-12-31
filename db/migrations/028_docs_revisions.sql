-- Migration 028: controlled documents in Threadwire Docs.
-- Safe to run more than once.
--
-- A controlled document gets its number from a numbering scheme (a prefix
-- and a digit count an admin sets, like DOC-00012), and keeps its content in
-- lettered revisions (A, B, C ...). Each revision has its own files, the
-- customer ECOs behind it, and its own release: the approvers it went to and
-- each one's decision and signature.
--
--   doc_number_schemes       the numbering an admin set up
--   doc_revisions            one row per revision of a controlled document
--   doc_revision_files       the files on each revision (text stays in doc_files)
--   doc_revision_ecos        the customer ECOs each revision implements
--   doc_revision_approvals   who was asked to release a revision, and what they decided
--
-- The record's versions (doc_versions) still keep every change, so history,
-- search and share links work as for any document.

CREATE TABLE IF NOT EXISTS doc_number_schemes (
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id         text NOT NULL,
  position   integer NOT NULL,
  name       text,
  prefix     text NOT NULL,
  digits     integer NOT NULL DEFAULT 5,
  start_at   bigint NOT NULL DEFAULT 1,
  extra      jsonb,
  PRIMARY KEY (org_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS doc_number_schemes_prefix ON doc_number_schemes (org_id, lower(prefix));

CREATE TABLE IF NOT EXISTS doc_revisions (
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  object_id      text NOT NULL,
  letter         text NOT NULL,
  position       integer NOT NULL,
  state          text NOT NULL,             -- draft, review, released, superseded
  customer_rev   text,                      -- the customer's own revision for it
  note           text,                      -- why this revision was made
  based_on       text,                      -- the revision it started from
  created_at     timestamptz,
  created_by     text,
  submitted_at   timestamptz,
  submitted_by   text,
  released_at    timestamptz,
  superseded_at  timestamptz,
  superseded_by  text,
  extra          jsonb,                     -- earlier review rounds, and anything newer
  PRIMARY KEY (org_id, object_id, letter),
  FOREIGN KEY (org_id, object_id) REFERENCES doc_objects (org_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS doc_revisions_state ON doc_revisions (org_id, state);

CREATE TABLE IF NOT EXISTS doc_revision_files (
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  object_id      text NOT NULL,
  letter         text NOT NULL,
  position       integer NOT NULL,
  sha256         text NOT NULL,
  name           text,
  mime           text,
  size_bytes     bigint,
  text_override  text,                      -- only when this copy's text differs from doc_files.text
  eco_id         text,                      -- the ECO this file belongs to, if any
  carried_from   text,                      -- the revision it was carried over from
  added_at       timestamptz,
  added_by       text,
  extra          jsonb,
  PRIMARY KEY (org_id, object_id, letter, position),
  FOREIGN KEY (org_id, object_id, letter) REFERENCES doc_revisions (org_id, object_id, letter) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (org_id, sha256) REFERENCES doc_files (org_id, sha256) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS doc_revision_files_sha ON doc_revision_files (org_id, sha256);

CREATE TABLE IF NOT EXISTS doc_revision_ecos (
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  object_id  text NOT NULL,
  letter     text NOT NULL,
  position   integer NOT NULL,
  eco_id     text NOT NULL,
  PRIMARY KEY (org_id, object_id, letter, position),
  FOREIGN KEY (org_id, object_id, letter) REFERENCES doc_revisions (org_id, object_id, letter) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS doc_revision_ecos_eco ON doc_revision_ecos (org_id, eco_id);

CREATE TABLE IF NOT EXISTS doc_revision_approvals (
  org_id             uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  object_id          text NOT NULL,
  letter             text NOT NULL,
  position           integer NOT NULL,
  user_key           text NOT NULL,
  adhoc              boolean NOT NULL DEFAULT false,  -- added for this revision, not from the Approvers group
  decision           text,                            -- approved, rejected, or empty while waiting
  decided_at         timestamptz,
  comment            text,
  signature_name     text,
  signature_meaning  text,
  signed_at          timestamptz,
  extra              jsonb,
  PRIMARY KEY (org_id, object_id, letter, position),
  FOREIGN KEY (org_id, object_id, letter) REFERENCES doc_revisions (org_id, object_id, letter) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS doc_revision_approvals_user ON doc_revision_approvals (org_id, user_key) WHERE decision IS NULL;
