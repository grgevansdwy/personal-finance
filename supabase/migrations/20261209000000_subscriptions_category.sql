-- A "Subscriptions" category plus rules for well-known subscription services, so
-- Spotify, iCloud, Netflix etc. land there instead of Entertainment / General Services.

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
    'apple.com/bill', 'icloud', 'apple music', 'apple tv', 'google one', 'google storage',
    'amazon prime', 'prime video', 'audible', 'kindle unlimited',
    'openai', 'chatgpt', 'anthropic', 'claude.ai', 'adobe', 'microsoft 365', 'dropbox',
    'patreon', 'crunchyroll', 'duolingo', 'siriusxm', 'tidal', 'nytimes', 'new york times'
  ]) as v;
end $$;
revoke all on function public.seed_subscriptions(uuid) from public, anon, authenticated;

-- New users get it from seed_user (which runs on sign-up and on every sign-in).
create or replace function public.seed_user(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into user_settings (user_id) values (p_user) on conflict do nothing;

  insert into categories (user_id, name, plaid_key, color, sort) values
    (p_user, 'Income',                  'INCOME',                    '#15803d', 1),
    (p_user, 'Food & Drink',            'FOOD_AND_DRINK',            '#ea580c', 10),
    (p_user, 'Groceries',               'GROCERIES',                 '#65a30d', 11),
    (p_user, 'Shopping',                'GENERAL_MERCHANDISE',       '#db2777', 12),
    (p_user, 'Transportation',          'TRANSPORTATION',            '#0891b2', 13),
    (p_user, 'Travel',                  'TRAVEL',                    '#0284c7', 14),
    (p_user, 'Entertainment',           'ENTERTAINMENT',             '#c026d3', 15),
    (p_user, 'Personal Care',           'PERSONAL_CARE',             '#e11d48', 16),
    (p_user, 'Medical',                 'MEDICAL',                   '#dc2626', 17),
    (p_user, 'Rent & Utilities',        'RENT_AND_UTILITIES',        '#2563eb', 18),
    (p_user, 'Home Improvement',        'HOME_IMPROVEMENT',          '#a16207', 19),
    (p_user, 'General Services',        'GENERAL_SERVICES',          '#4f46e5', 20),
    (p_user, 'Government & Non-Profit', 'GOVERNMENT_AND_NON_PROFIT', '#475569', 21),
    (p_user, 'Loan Payments',           'LOAN_PAYMENTS',             '#7c2d12', 22),
    (p_user, 'Bank Fees',               'BANK_FEES',                 '#991b1b', 23),
    (p_user, 'Transfers',               'TRANSFER',                  '#64748b', 30),
    (p_user, 'Investments',             'INVESTMENTS',               '#0f766e', 31),
    (p_user, 'Uncategorized',           'OTHER',                     '#94a3b8', 99)
  on conflict do nothing;

  -- Investment / savings destinations are never income or spending.
  if not exists (select 1 from category_rules where user_id = p_user) then
    insert into category_rules (user_id, priority, match_field, match_op, match_value, set_kind, set_category_id)
    select p_user, 10, 'any', 'contains', v, 'excluded',
           (select id from categories where user_id = p_user and plaid_key = 'INVESTMENTS')
    from unnest(array['robinhood','fidelity','interactive brokers','ibkr',
                      'goldman sachs','marcus by goldman','marcus invest']) as v;
  end if;

  perform public.seed_subscriptions(p_user);
end $$;
revoke all on function public.seed_user(uuid) from public, anon, authenticated;

-- Existing users: add the category + rules, then move matching transactions now.
-- This is a one-time move the user asked for, so it includes reviewed transactions,
-- but never overrides a category the user picked by hand (user_category_id).
select public.seed_subscriptions(id) from auth.users;

update transactions t
   set auto_category_id = r.set_category_id
  from category_rules r
  join categories c on c.id = r.set_category_id and c.plaid_key = 'SUBSCRIPTIONS'
 where r.user_id = t.user_id
   and t.removed_at is null
   and t.user_category_id is null
   and t.auto_category_id is distinct from r.set_category_id
   and coalesce(t.auto_kind, '') not in ('transfer', 'excluded')
   and (   lower(coalesce(t.merchant_name, '')) like '%' || r.match_value || '%'
        or lower(t.name) like '%' || r.match_value || '%'
        or lower(coalesce(t.original_description, '')) like '%' || r.match_value || '%');
