-- the highest number that a version of the object had when drafts of it were deleted: no number is given twice.
-- 0: nothing was deleted since this migration
alter table objects add column last_number integer not null default 0;
