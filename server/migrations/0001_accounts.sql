-- accounts of the workshop. A migration only adds: write a new file, never change one that is there

-- the only table with an e-mail address
create table users (
  id text primary key,
  email text not null unique,
  email_verified boolean not null,
  -- needed by the library, always empty: the public name is in profiles
  name text not null check (name = ''),
  image text check (image is null),
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table sessions (
  id text primary key,
  user_id text not null references users on delete cascade,
  token text not null unique,
  expires_at timestamptz not null,
  -- the library would fill these two: they stay empty
  ip_address text check (ip_address is null),
  user_agent text check (user_agent is null),
  created_at timestamptz not null,
  updated_at timestamptz not null
);
create index sessions_user on sessions (user_id);

-- needed by the library for passwords and other ways to sign in, of which there are none
create table accounts (
  id text primary key,
  user_id text not null references users on delete cascade,
  account_id text not null,
  provider_id text not null,
  access_token text,
  refresh_token text,
  id_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scope text,
  password text,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

-- the codes: `identifier` and the code in `value` are hashes with the key of the server
create table verifications (
  id text primary key,
  identifier text not null unique,
  value text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

-- what others may see. Without its user when the account is gone and the name stays on approved objects
create table profiles (
  id uuid primary key default gen_random_uuid(),
  user_id text unique references users on delete set null,
  name text,
  name_key text unique,
  role text not null default 'contributor' check (role in ('contributor', 'reviewer', 'maintainer')),
  blocked boolean not null default false,
  created_at timestamptz not null default now(),
  check ((name is null) = (name_key is null))
);

create table role_changes (
  id bigint generated always as identity primary key,
  profile_id uuid not null references profiles on delete cascade,
  role text not null,
  -- null: the command of the operator
  changed_by uuid references profiles on delete set null,
  changed_at timestamptz not null default now()
);
create index role_changes_profile on role_changes (profile_id);

-- counters: `key` is a hash with the key of the server, or the name of a counter for all
create table limits (
  key text primary key,
  used integer not null,
  ends_at timestamptz not null
);
create index limits_ends_at on limits (ends_at);
