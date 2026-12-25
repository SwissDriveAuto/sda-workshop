-- reports of visitors, hidden objects and blocks. Nothing here is deleted, so that a maintainer can undo everything.
-- An object is named by its id in the releases, because the ones of Git are not in this database

create table reports (
  id bigint generated always as identity primary key,
  slug text not null,
  reason text not null check (reason in ('rights', 'private', 'place', 'offensive', 'broken', 'other')),
  words text not null default '',
  -- null: a visitor without an account, or the account is gone. Nothing else tells who it was
  profile_id uuid references profiles on delete set null,
  created_at timestamptz not null default now(),
  -- a maintainer has looked at it
  closed_at timestamptz,
  closed_by uuid references profiles on delete set null
);
create index reports_slug on reports (slug);
create index reports_profile on reports (profile_id);

-- one row for each time that an object was hidden. It is hidden while `shown_at` is null
create table hidings (
  id bigint generated always as identity primary key,
  slug text not null,
  hidden_at timestamptz not null default now(),
  hidden_by uuid references profiles on delete set null,
  shown_at timestamptz,
  shown_by uuid references profiles on delete set null
);
create unique index hidings_now on hidings (slug) where shown_at is null;
create index hidings_slug on hidings (slug);

create table block_changes (
  id bigint generated always as identity primary key,
  profile_id uuid not null references profiles on delete cascade,
  blocked boolean not null,
  -- null: the command of the operator
  changed_by uuid references profiles on delete set null,
  changed_at timestamptz not null default now()
);
create index block_changes_profile on block_changes (profile_id);
