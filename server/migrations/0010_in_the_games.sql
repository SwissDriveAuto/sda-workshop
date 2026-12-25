-- the first object release with this version: the start of its id, and when it was noted. `publish` writes both. Null: in no release yet
alter table reviews add column release text;
alter table reviews add column released_at timestamptz;
alter table reviews add check ((release is null) = (released_at is null));
-- the mail about it to the author. Versions that were approved before this get none: their release can be long ago
alter table reviews add column release_told_at timestamptz;
update reviews set release_told_at = now() where state = 'approved';
-- a moderator gets a mail when an object waits for a review, at most one a day
alter table profiles add column review_mails boolean not null default true;
