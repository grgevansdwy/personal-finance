-- Some banks write Apple's billing descriptor as "APPLE COM BILL" (no dot or slash).
create or replace function public.seed_subscriptions(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_cat uuid;
begin
  -- Adopt a category the user already named "Subscriptions".
  update categories set plaid_key = 'SUBSCRIPTIONS'
   where user_id = p_user and lower(name) = 'subscriptions' and plaid_key is null;
  if exists (select 1 from categories where user_id = p_user and plaid_key = 'SUBSCRIPTIONS') then
    return; -- already seeded once; never re-add rules the user deleted
  end if;

  insert into categories (user_id, name, plaid_key, color, sort)
  values (p_user, 'Subscriptions', 'SUBSCRIPTIONS', '#7c3aed', 15)
  returning id into v_cat;

  insert into category_rules (user_id, priority, match_field, match_op, match_value, set_category_id)
  select p_user, 20, 'any', 'contains', v, v_cat
  from unnest(array[
    'spotify', 'netflix', 'hulu', 'disney plus', 'disneyplus', 'hbo max', 'max.com',
    'paramount+', 'paramount plus', 'peacock', 'youtube premium', 'youtubepremium', 'youtube tv',
    'apple.com/bill', 'apple com bill', 'icloud', 'apple music', 'apple tv', 'google one', 'google storage',
    'amazon prime', 'prime video', 'audible', 'kindle unlimited',
    'openai', 'chatgpt', 'anthropic', 'claude.ai', 'adobe', 'microsoft 365', 'dropbox',
    'patreon', 'crunchyroll', 'duolingo', 'siriusxm', 'tidal', 'nytimes', 'new york times'
  ]) as v;
end $$;
revoke all on function public.seed_subscriptions(uuid) from public, anon, authenticated;

insert into category_rules (user_id, priority, match_field, match_op, match_value, set_category_id)
select c.user_id, 20, 'any', 'contains', 'apple com bill', c.id
  from categories c
 where c.plaid_key = 'SUBSCRIPTIONS'
   and not exists (select 1 from category_rules r where r.user_id = c.user_id and r.match_value = 'apple com bill');

update transactions t
   set auto_category_id = c.id
  from categories c
 where c.user_id = t.user_id and c.plaid_key = 'SUBSCRIPTIONS'
   and t.removed_at is null
   and t.user_category_id is null
   and t.auto_category_id is distinct from c.id
   and coalesce(t.auto_kind, '') not in ('transfer', 'excluded')
   and (lower(t.name) like '%apple com bill%' or lower(coalesce(t.original_description, '')) like '%apple com bill%');
