-- A short random code per person to put in the Zelle request memo. It stays the same while
-- anything is still to request, and changes once everything has been requested.
-- Each split keeps the code it was requested with.

-- 6 characters, no 0/O/1/I. The first 6 bytes of a v4 UUID are all random.
create or replace function public.new_request_code() returns text
language sql volatile set search_path = pg_catalog, public as $$
  select string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', get_byte(b.bytes, i) % 32 + 1, 1), '' order by i)
  from (select uuid_send(gen_random_uuid()) as bytes) b, generate_series(0, 5) i
$$;
revoke all on function public.new_request_code() from public, anon;
grant execute on function public.new_request_code() to authenticated, service_role;

alter table public.people add column request_code text not null default public.new_request_code();
alter table public.splits add column request_code text;

create or replace function public.splits_stamp_request_code() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'requested' then
    select request_code into new.request_code from people where id = new.person_id;
  else
    new.request_code := null;
  end if;
  return new;
end $$;
create trigger splits_stamp_request_code
  before update of status on public.splits
  for each row when (old.status is distinct from new.status)
  execute function public.splits_stamp_request_code();

-- Runs after the whole update, so items requested together all get the same code.
create or replace function public.splits_rotate_request_code() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'requested' then
    if not exists (select 1 from splits where person_id = new.person_id and status = 'open') then
      update people set request_code = new_request_code() where id = new.person_id;
    end if;
  -- Undo: go back to the code that was already sent, unless a newer batch is in progress.
  elsif old.request_code is not null
    and not exists (select 1 from splits where person_id = new.person_id and status = 'open' and id <> new.id) then
    update people set request_code = old.request_code where id = new.person_id;
  end if;
  return null;
end $$;
create trigger splits_rotate_request_code
  after update of status on public.splits
  for each row when (old.status is distinct from new.status)
  execute function public.splits_rotate_request_code();
