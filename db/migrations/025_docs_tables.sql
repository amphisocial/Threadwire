-- Migration 025: Threadwire Docs keeps each part of a company's vault in its
-- own table, instead of one JSON document per company (migration 023).
-- Safe to run more than once.
--
-- What's where
--   Structure      doc_object_types, doc_properties, doc_value_lists,
--                  doc_value_list_items, doc_classes, doc_class_properties,
--                  doc_workflows, doc_workflow_states, doc_workflow_transitions,
--                  doc_views
--   People         doc_people, doc_groups, doc_group_members
--   Permissions    doc_acl_entries (default permissions of a class, and
--                  permissions set on one record)
--   Records        doc_objects (documents, customers, projects, suppliers),
--                  doc_versions, doc_version_files, doc_property_values,
--                  doc_state_history, doc_signatures
--   Files          doc_files (from 023) gains each file's extracted text, with
--                  a full-text index; the bytes stay on the server's disk
--   Collaboration  doc_comments, doc_acknowledgements, doc_favorites,
--                  doc_assignments, doc_assignment_people, doc_notifications,
--                  doc_share_links, doc_recent
--   Audit          doc_audit: append-only and hash-chained, so a changed or
--                  removed entry shows when the chain is checked
--
-- The Docs service (apps/doc/server) copies a company's old JSON vault into
-- these tables the first time it starts after this migration, then clears
-- doc_vaults.state.
--
-- Keys: every table starts with org_id, and every row goes when its company
-- goes. Links between Docs tables are checked when each save commits
-- (DEFERRABLE INITIALLY DEFERRED), because a save writes many tables at once.

-- The vault row: its name and settings. `state` is only kept for vaults that
-- haven't been copied into the tables yet.
ALTER TABLE doc_vaults ALTER COLUMN state DROP NOT NULL;
ALTER TABLE doc_vaults ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE doc_vaults ADD COLUMN IF NOT EXISTS format integer;
ALTER TABLE doc_vaults ADD COLUMN IF NOT EXISTS settings jsonb;
ALTER TABLE doc_vaults ADD COLUMN IF NOT EXISTS vault_created_at timestamptz;
ALTER TABLE doc_vaults ADD COLUMN IF NOT EXISTS extra jsonb;

-- Text inside stored files, for full-text search.
ALTER TABLE doc_files ADD COLUMN IF NOT EXISTS text text NOT NULL DEFAULT '';
ALTER TABLE doc_files ADD COLUMN IF NOT EXISTS text_tsv tsvector
  GENERATED ALWAYS AS (to_tsvector('english', left(text, 200000))) STORED;
CREATE INDEX IF NOT EXISTS doc_files_text_tsv ON doc_files USING gin (text_tsv);

-- People and groups ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS doc_people (
  org_id    uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_key  text NOT NULL,           -- the person's email, lower case
  position  integer NOT NULL,
  name      text,
  role      text,                    -- admin | member
  extra     jsonb,
  PRIMARY KEY (org_id, user_key)
);

CREATE TABLE IF NOT EXISTS doc_groups (
  org_id    uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id        text NOT NULL,
  position  integer NOT NULL,
  name      text,
  extra     jsonb,
  PRIMARY KEY (org_id, id)
);

CREATE TABLE IF NOT EXISTS doc_group_members (
  org_id    uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  group_id  text NOT NULL,
  position  integer NOT NULL,
  user_key  text NOT NULL,
  PRIMARY KEY (org_id, group_id, position),
  FOREIGN KEY (org_id, group_id) REFERENCES doc_groups (org_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

-- Structure ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS doc_object_types (
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id         text NOT NULL,
  position   integer NOT NULL,
  name       text,
  plural     text,
  icon       text,
  has_files  boolean NOT NULL DEFAULT false,
  extra      jsonb,
  PRIMARY KEY (org_id, id)
);

CREATE TABLE IF NOT EXISTS doc_value_lists (
  org_id  uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id      text NOT NULL,
  name    text,
  PRIMARY KEY (org_id, id)
);

CREATE TABLE IF NOT EXISTS doc_value_list_items (
  org_id    uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  list_id   text NOT NULL,
  position  integer NOT NULL,
  label     text NOT NULL,
  PRIMARY KEY (org_id, list_id, position),
  FOREIGN KEY (org_id, list_id) REFERENCES doc_value_lists (org_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS doc_properties (
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id             text NOT NULL,
  position       integer NOT NULL,
  name           text,
  data_type      text,               -- text | number | date | bool | choice | lookup | user
  lookup_type    text,               -- object type a lookup points to
  multi          boolean NOT NULL DEFAULT false,
  unit           text,
  value_list_id  text,
  extra          jsonb,
  PRIMARY KEY (org_id, id),
  FOREIGN KEY (org_id, value_list_id) REFERENCES doc_value_lists (org_id, id) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS doc_workflows (
  org_id    uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id        text NOT NULL,
  position  integer NOT NULL,
  name      text,
  extra     jsonb,
  PRIMARY KEY (org_id, id)
);

CREATE TABLE IF NOT EXISTS doc_workflow_states (
  org_id       uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  workflow_id  text NOT NULL,
  id           text NOT NULL,
  position     integer NOT NULL,
  name         text,
  color        text,
  locked       boolean NOT NULL DEFAULT false,   -- no edits in this state
  final        boolean NOT NULL DEFAULT false,
  require_ack  boolean NOT NULL DEFAULT false,   -- people must confirm they read it
  extra        jsonb,
  PRIMARY KEY (org_id, workflow_id, id),
  FOREIGN KEY (org_id, workflow_id) REFERENCES doc_workflows (org_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS doc_workflow_transitions (
  org_id             uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  workflow_id        text NOT NULL,
  id                 text NOT NULL,
  position           integer NOT NULL,
  from_state         text,
  to_state           text,
  name               text,
  assign_to          text,           -- approvers, or empty
  signature_meaning  text,           -- set when the step needs an electronic signature
  approver_only      boolean NOT NULL DEFAULT false,
  admin_only         boolean NOT NULL DEFAULT false,
  needs_comment      boolean NOT NULL DEFAULT false,
  extra              jsonb,
  PRIMARY KEY (org_id, workflow_id, id),
  FOREIGN KEY (org_id, workflow_id) REFERENCES doc_workflows (org_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS doc_classes (
  org_id            uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id                text NOT NULL,
  position          integer NOT NULL,
  object_type_id    text,
  name              text,
  workflow_id       text,
  has_retention     boolean NOT NULL DEFAULT false,
  retention_basis   text,
  retention_years   numeric,
  retention_action  text,
  retention_extra   jsonb,
  keywords          text,
  has_default_acl   boolean NOT NULL DEFAULT false,
  extra             jsonb,
  PRIMARY KEY (org_id, id)
);

CREATE TABLE IF NOT EXISTS doc_class_properties (
  org_id             uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  class_id           text NOT NULL,
  property_id        text NOT NULL,
  position           integer,        -- order on the form; empty if only listed as required
  required_position  integer,        -- set when the property is required
  PRIMARY KEY (org_id, class_id, property_id),
  FOREIGN KEY (org_id, class_id) REFERENCES doc_classes (org_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS doc_views (
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id         text NOT NULL,
  position   integer NOT NULL,
  name       text,
  owner_key  text,
  shared     boolean NOT NULL DEFAULT false,
  builtin    boolean NOT NULL DEFAULT false,
  filter     jsonb,
  group_by   jsonb,
  extra      jsonb,
  PRIMARY KEY (org_id, id)
);

-- Permissions: who may read or edit. owner_kind 'class' holds a class's
-- default permissions, 'object' the permissions set on one record.
CREATE TABLE IF NOT EXISTS doc_acl_entries (
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  owner_kind  text NOT NULL CHECK (owner_kind IN ('class', 'object')),
  owner_id    text NOT NULL,
  access      text NOT NULL CHECK (access IN ('read', 'edit')),
  position    integer NOT NULL,
  principal   text NOT NULL,          -- a person's email, a group, or everyone
  PRIMARY KEY (org_id, owner_kind, owner_id, access, position)
);
CREATE INDEX IF NOT EXISTS doc_acl_entries_principal ON doc_acl_entries (org_id, principal);

-- Records --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS doc_objects (
  org_id                uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id                    text NOT NULL,
  position              integer NOT NULL,
  object_type_id        text,
  class_id              text,
  title                 text,
  created_at            timestamptz,
  created_by            text,
  modified_at           timestamptz,
  modified_by           text,
  checked_out_by        text,
  checked_out_at        timestamptz,
  deleted               boolean NOT NULL DEFAULT false,
  deleted_at            timestamptz,
  deleted_by            text,
  archived              boolean NOT NULL DEFAULT false,
  is_template           boolean NOT NULL DEFAULT false,
  has_custom_acl        boolean NOT NULL DEFAULT false,
  workflow_id           text,
  state_id              text,
  has_retention         boolean NOT NULL DEFAULT false,
  legal_hold            boolean NOT NULL DEFAULT false,
  retention_flagged_at  timestamptz,
  retention_extra       jsonb,
  search_text           text,         -- title, class, details and state, for search
  search_tsv            tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce(search_text, ''))) STORED,
  extra                 jsonb,
  PRIMARY KEY (org_id, id)
);
CREATE INDEX IF NOT EXISTS doc_objects_search ON doc_objects USING gin (search_tsv);
CREATE INDEX IF NOT EXISTS doc_objects_class ON doc_objects (org_id, class_id);
CREATE INDEX IF NOT EXISTS doc_objects_state ON doc_objects (org_id, workflow_id, state_id);
CREATE INDEX IF NOT EXISTS doc_objects_modified ON doc_objects (org_id, modified_at DESC);

CREATE TABLE IF NOT EXISTS doc_versions (
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  object_id  text NOT NULL,
  v          integer NOT NULL,
  position   integer NOT NULL,
  at         timestamptz,
  by_user    text,
  comment    text,
  title      text,
  extra      jsonb,
  PRIMARY KEY (org_id, object_id, v),
  FOREIGN KEY (org_id, object_id) REFERENCES doc_objects (org_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

-- Electronic signatures, one per signed version.
CREATE TABLE IF NOT EXISTS doc_signatures (
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  object_id  text NOT NULL,
  v          integer NOT NULL,
  signed_by  text,
  name       text,                     -- the name typed when signing
  meaning    text,                     -- what the signature means, like "Approved"
  reason     text,
  signed_at  timestamptz,
  extra      jsonb,
  PRIMARY KEY (org_id, object_id, v),
  FOREIGN KEY (org_id, object_id, v) REFERENCES doc_versions (org_id, object_id, v) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS doc_version_files (
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  object_id      text NOT NULL,
  v              integer NOT NULL,
  position       integer NOT NULL,
  sha256         text NOT NULL,
  name           text,
  mime           text,
  size_bytes     bigint,
  text_override  text,                 -- only when this copy's text differs from doc_files.text
  PRIMARY KEY (org_id, object_id, v, position),
  FOREIGN KEY (org_id, object_id, v) REFERENCES doc_versions (org_id, object_id, v) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (org_id, sha256) REFERENCES doc_files (org_id, sha256) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS doc_version_files_sha ON doc_version_files (org_id, sha256);

-- A record's details. v = 0 holds the current values, v >= 1 the values as
-- saved with that version. Multi-value details get one row per value.
-- kind: t text, n number, d date, b yes/no, r link to another record,
-- z empty, e empty list, j anything else (as JSON in value_text).
CREATE TABLE IF NOT EXISTS doc_property_values (
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  object_id      text NOT NULL,
  v              integer NOT NULL,
  property_id    text NOT NULL,
  position       integer NOT NULL,
  prop_position  integer NOT NULL,
  is_array       boolean NOT NULL DEFAULT false,
  kind           char(1) NOT NULL,
  value_text     text,
  value_number   numeric,
  value_bool     boolean,
  value_date     date,
  PRIMARY KEY (org_id, object_id, v, property_id, position),
  FOREIGN KEY (org_id, object_id) REFERENCES doc_objects (org_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS doc_property_values_lookup ON doc_property_values (org_id, property_id, value_text) WHERE v = 0;
CREATE INDEX IF NOT EXISTS doc_property_values_date ON doc_property_values (org_id, property_id, value_date) WHERE v = 0 AND kind = 'd';

CREATE TABLE IF NOT EXISTS doc_state_history (
  org_id       uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  object_id    text NOT NULL,
  position     integer NOT NULL,
  at           timestamptz,
  by_user      text,
  from_state   text,
  to_state     text,
  name         text,
  comment      text,
  signature_v  integer,               -- version whose signature this step made
  extra        jsonb,
  PRIMARY KEY (org_id, object_id, position),
  FOREIGN KEY (org_id, object_id) REFERENCES doc_objects (org_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

-- Collaboration --------------------------------------------------------------
CREATE TABLE IF NOT EXISTS doc_comments (
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  object_id  text NOT NULL,
  id         text NOT NULL,
  position   integer NOT NULL,
  by_user    text,
  at         timestamptz,
  body       text,
  v          integer,
  extra      jsonb,
  PRIMARY KEY (org_id, object_id, id),
  FOREIGN KEY (org_id, object_id) REFERENCES doc_objects (org_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

-- "I have read this" confirmations, for documents that require them.
CREATE TABLE IF NOT EXISTS doc_acknowledgements (
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  object_id  text NOT NULL,
  position   integer NOT NULL,
  by_user    text,
  at         timestamptz,
  v          integer,
  PRIMARY KEY (org_id, object_id, position),
  FOREIGN KEY (org_id, object_id) REFERENCES doc_objects (org_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS doc_favorites (
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  object_id  text NOT NULL,
  position   integer NOT NULL,
  user_key   text NOT NULL,
  PRIMARY KEY (org_id, object_id, position),
  FOREIGN KEY (org_id, object_id) REFERENCES doc_objects (org_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS doc_assignments (
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id             text NOT NULL,
  position       integer NOT NULL,
  object_id      text,
  title          text,
  kind           text,                -- task | approve
  due            text,
  created_by     text,
  created_at     timestamptz,
  done           boolean NOT NULL DEFAULT false,
  outcome        text,
  comment        text,
  completed_at   timestamptz,
  transition_id  text,
  extra          jsonb,
  PRIMARY KEY (org_id, id)
);
CREATE INDEX IF NOT EXISTS doc_assignments_object ON doc_assignments (org_id, object_id);

-- role: assignee (asked to do it) or completed (has done it)
CREATE TABLE IF NOT EXISTS doc_assignment_people (
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  assignment_id  text NOT NULL,
  role           text NOT NULL CHECK (role IN ('assignee', 'completed')),
  position       integer NOT NULL,
  user_key       text NOT NULL,
  PRIMARY KEY (org_id, assignment_id, role, position),
  FOREIGN KEY (org_id, assignment_id) REFERENCES doc_assignments (org_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS doc_assignment_people_user ON doc_assignment_people (org_id, user_key);

CREATE TABLE IF NOT EXISTS doc_notifications (
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id         text NOT NULL,
  seq        bigserial,
  to_user    text,
  at         timestamptz,
  body       text,
  object_id  text,
  is_read    boolean NOT NULL DEFAULT false,
  extra      jsonb,
  PRIMARY KEY (org_id, id)
);
CREATE INDEX IF NOT EXISTS doc_notifications_to ON doc_notifications (org_id, to_user, seq DESC);

CREATE TABLE IF NOT EXISTS doc_share_links (
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  token       text NOT NULL,
  position    integer NOT NULL,
  object_id   text,
  v           integer,
  created_by  text,
  created_at  timestamptz,
  expires_at  timestamptz,
  revoked     boolean NOT NULL DEFAULT false,
  downloads   integer NOT NULL DEFAULT 0,
  extra       jsonb,
  PRIMARY KEY (org_id, token)
);

-- Each person's recently opened records, newest first.
CREATE TABLE IF NOT EXISTS doc_recent (
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_key       text NOT NULL,
  position       integer NOT NULL,
  user_position  integer NOT NULL,
  object_id      text NOT NULL,
  PRIMARY KEY (org_id, user_key, position)
);

-- Audit trail ----------------------------------------------------------------
-- Rows are only ever added. hash = sha256(prev_hash + the row), so editing or
-- removing an entry breaks every hash after it.
CREATE TABLE IF NOT EXISTS doc_audit (
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  seq        bigserial,
  id         text NOT NULL,
  at         timestamptz,
  by_user    text,
  action     text,
  object_id  text,
  title      text,
  detail     text,
  extra      jsonb,
  prev_hash  text NOT NULL,
  hash       text NOT NULL,
  PRIMARY KEY (org_id, id)
);
CREATE INDEX IF NOT EXISTS doc_audit_seq ON doc_audit (org_id, seq DESC);
CREATE INDEX IF NOT EXISTS doc_audit_object ON doc_audit (org_id, object_id, seq DESC);
