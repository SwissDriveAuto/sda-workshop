-- a blocked account that is deleted leaves this for a year, so that the person cannot come back at once.
-- `address` is a hash with the key of the server: nobody can read an e-mail address from it
create table blocked_addresses (
  address text primary key,
  ends_at timestamptz not null
);
