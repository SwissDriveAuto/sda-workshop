-- objects of accounts: drafts so far. Every file in the storage is either in `files` or in `removals`

create table objects (
  -- random: an address says nothing about the content
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles on delete cascade,
  created_at timestamptz not null default now()
);
create index objects_profile on objects (profile_id);

-- a version never changes: a new text or a new model is a new one
create table versions (
  id uuid primary key,
  object_id uuid not null references objects on delete cascade,
  number integer not null,
  name text not null,
  kind text not null,
  bytes bigint not null,
  -- what the check noted
  report jsonb not null,
  -- the wording that the person confirmed (server/confirmation.ts), and when
  confirmation integer not null,
  confirmed_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (object_id, number)
);

create table files (
  version_id uuid not null references versions on delete cascade,
  -- in the zip of the author
  path text not null,
  -- in the storage: chosen by the server
  key text not null unique,
  bytes bigint not null,
  sha256 text not null,
  primary key (version_id, path)
);

-- a zip on its way
create table uploads (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles on delete cascade,
  -- null: a new object
  object_id uuid references objects on delete cascade,
  key text not null unique,
  bytes bigint not null,
  sha256 text not null,
  confirmation integer not null,
  confirmed_at timestamptz not null default now(),
  -- of the signed address
  expires_at timestamptz not null,
  state text not null default 'open' check (state in ('open', 'done', 'refused')),
  -- who checks it now, and until when nobody else may
  lease uuid,
  lease_ends_at timestamptz,
  -- how often a check began
  tries integer not null default 0,
  report jsonb,
  version_id uuid references versions on delete set null
);
create index uploads_profile on uploads (profile_id);

-- files in the storage that go away, from `not_before` on. Written before the file itself, so that none is forgotten
create table removals (
  key text primary key,
  not_before timestamptz not null,
  -- the cleaning that deletes it now, until `not_before`. Who writes a new time here ends that
  taken uuid,
  tries integer not null default 0
);
create index removals_not_before on removals (not_before);
