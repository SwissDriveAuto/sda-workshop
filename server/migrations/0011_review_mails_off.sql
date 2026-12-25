-- the mails to a moderator are off until the person switches them on. In place of `review_mails` of 0010, which was on
-- for everybody and which no code reads any more: a migration only adds, so that column stays
alter table profiles add column wants_review_mails boolean not null default false;
