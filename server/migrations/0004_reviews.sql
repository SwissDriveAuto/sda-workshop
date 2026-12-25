-- the review: a decision belongs to one version, which never changes

-- the `id` in the object.json of the approved versions, from the first approval on: the name in the releases
alter table objects add column slug text unique;

-- the account is gone, approved versions stay, and the person did not want the name in the credits
alter table profiles add column anonymous boolean not null default false;

-- no row: the version is a draft
create table reviews (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null unique references versions on delete cascade,
  object_id uuid not null references objects on delete cascade,
  -- the `id` in its object.json
  slug text not null,
  -- of the names and the hashes of all its files (`versionHash` in server/reviews.ts)
  hash text not null,
  state text not null default 'in-review' check (state in ('in-review', 'needs-changes', 'approved', 'refused')),
  -- for the author
  reason text not null default '',
  submitted_at timestamptz not null default now(),
  decided_at timestamptz,
  -- null after the decision: the account of the moderator is gone
  decided_by uuid references profiles on delete set null,
  check ((state = 'in-review') = (decided_at is null)),
  check ((state in ('needs-changes', 'refused')) = (reason <> ''))
);
-- one version of an object waits at a time
create unique index reviews_waiting on reviews (object_id) where state = 'in-review';
create index reviews_object on reviews (object_id);
create index reviews_state on reviews (state, submitted_at);
