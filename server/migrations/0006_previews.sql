-- the link with which a game shows one version before it is approved. One for each version, whoever switched it on.
-- The key itself is nowhere: the server makes it from `seed` and its secret, so the tables alone open nothing

create table previews (
  version_id uuid primary key references versions on delete cascade,
  -- random
  seed text not null,
  -- of the key, with the secret of the server
  key_hash text not null unique,
  ends_at timestamptz not null
);
create index previews_ends_at on previews (ends_at);
