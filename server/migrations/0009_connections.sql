-- games that may read the own objects of a person, after the person said yes. No secret is here: codes and keys are hashes with the key of the server

-- a yes that the server of the game has not taken yet. The row goes with its first use
create table connection_codes (
  code_hash text primary key,
  profile_id uuid not null references profiles on delete cascade,
  -- the id of the game in the settings
  game text not null,
  redirect_uri text not null,
  -- PKCE, S256
  challenge text not null,
  ends_at timestamptz not null
);
create index connection_codes_profile on connection_codes (profile_id);
create index connection_codes_ends_at on connection_codes (ends_at);

create table connections (
  -- the game gets it too: random, it means nothing anywhere else
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles on delete cascade,
  game text not null,
  key_hash text not null unique,
  -- of the code that it came from: the same code once more ends the connection
  code_hash text not null unique,
  created_at timestamptz not null default now(),
  -- to the day
  used_at timestamptz not null default now(),
  -- one key for a person and a game
  unique (profile_id, game)
);
create index connections_used_at on connections (used_at);

-- the object.json of a version, as JSON in text (see 0007): the list for a game needs the place without asking the storage.
-- Null: uploaded before this migration, or by the code before it. The list then reads the file once and fills it in
alter table versions add column object text;
