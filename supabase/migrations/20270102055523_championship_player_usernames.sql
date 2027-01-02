-- Google members can choose short handles, including initials. Keep the
-- existing lower(username) unique index shared with password accounts.
set local lock_timeout = '5s';

alter table championship.guests
  drop constraint guests_username_check,
  add constraint guests_username_check
    check (username ~ '^[A-Za-z][A-Za-z0-9_]{1,17}$');

-- Retain the player key and the original results. An existing username
-- already takes precedence over any previously generated guest alias.
update championship.guests set guest_alias=null
  where username is not null and guest_alias is not null;
