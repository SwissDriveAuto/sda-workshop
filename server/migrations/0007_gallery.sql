-- the object.json of a version, as JSON in text, from the moment that it is sent for review: the gallery shows it without asking the storage.
-- (not jsonb, which takes no zero character.) Null: sent before this migration; such a version is not in the gallery
alter table reviews add column object text;
