-- the first object release with this version: the start of its id, and when it was noted. `publish` writes both. Null: in no release yet
alter table reviews add column release text;
alter table reviews add column released_at timestamptz;
alter table reviews add check ((release is null) = (released_at is null));
-- the mail about it to the author. Every version that is here already counts as told, because its release can be
-- long ago; an approval from now on empties it
alter table reviews add column release_told_at timestamptz default now();
alter table reviews alter column release_told_at set default null;
-- a moderator gets a mail when an object waits for a review, about one a day at most
alter table profiles add column review_mails boolean not null default true;
