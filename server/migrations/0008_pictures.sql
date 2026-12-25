-- the name in the storage of the picture of an approved version, for the gallery. The server draws it after the approval. Null: none yet
alter table reviews add column picture text unique;
