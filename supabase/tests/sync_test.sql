-- Integration test for apply_plaid_sync + RLS. Run: npm run test:db  (needs `supabase start`)
-- Everything runs in a transaction that is rolled back.
begin;
set local client_min_messages = warning;

-- two users
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'me@test.dev', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b2', 'other@test.dev', 'authenticated', 'authenticated');

do $$ begin
  assert (select count(*) from categories where user_id = '00000000-0000-0000-0000-0000000000a1') = 19, 'categories seeded';
  assert (select count(*) from category_rules where user_id = '00000000-0000-0000-0000-0000000000a1') = 7 + 38, 'investment + subscription rules seeded';
  assert (select start_date from user_settings where user_id = '00000000-0000-0000-0000-0000000000a1') = '2026-11-01', 'start date';
end $$;

insert into plaid_items (id, user_id, plaid_item_id, institution_id, institution_name, access_token_enc)
values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'item-1', 'ins_1', 'Test Bank', 'enc');
insert into accounts (id, user_id, item_id, plaid_account_id, name, type) values
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000001', 'acc-chk', 'Checking', 'depository'),
  ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000001', 'acc-sav', 'Savings', 'depository');

-- lock works once
do $$ declare r record; begin
  select * into r from claim_sync('10000000-0000-0000-0000-000000000001', 120);
  assert r.claimed, 'first claim';
  select * into r from claim_sync('10000000-0000-0000-0000-000000000001', 120);
  assert not r.claimed, 'second claim blocked';
end $$;

-- sync 1: a pending dinner + a savings transfer pair + old txn before start date
select apply_plaid_sync('10000000-0000-0000-0000-000000000001', $j$[
  {"plaid_transaction_id":"p-dinner","plaid_account_id":"acc-chk","pending":true,"amount_cents":-12000,"iso_currency_code":"USD","txn_date":"2026-11-10","posted_date":"2026-11-10","name":"DINNER PLACE","auto_kind":"expense"},
  {"plaid_transaction_id":"t-out","plaid_account_id":"acc-chk","pending":false,"amount_cents":-50000,"txn_date":"2026-11-11","posted_date":"2026-11-11","name":"TRANSFER TO SAV","auto_kind":"expense"},
  {"plaid_transaction_id":"t-in","plaid_account_id":"acc-sav","pending":false,"amount_cents":50000,"txn_date":"2026-11-12","posted_date":"2026-11-12","name":"TRANSFER FROM CHK","auto_kind":"income"},
  {"plaid_transaction_id":"old","plaid_account_id":"acc-chk","pending":false,"amount_cents":-100,"txn_date":"2026-06-01","posted_date":"2026-06-01","name":"OLD","auto_kind":"expense"}
]$j$::jsonb, '[]'::jsonb, 'cursor-1');

do $$ begin
  assert (select cursor from plaid_items where id = '10000000-0000-0000-0000-000000000001') = 'cursor-1', 'cursor advanced';
  assert (select sync_locked_until from plaid_items where id = '10000000-0000-0000-0000-000000000001') is null, 'lock released';
  assert (select auto_kind from transactions where plaid_transaction_id = 't-out') = 'transfer', 'transfer pair detected (out)';
  assert (select auto_kind from transactions where plaid_transaction_id = 't-in') = 'transfer', 'transfer pair detected (in)';
end $$;

-- user edits the pending dinner (notes/kind are fine; done + split are not)
insert into people (id, user_id, name) values ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Alex');
update transactions set notes = 'bday', user_name = 'Birthday dinner', user_kind = 'expense' where plaid_transaction_id = 'p-dinner';
do $$ begin
  begin
    update transactions set reviewed_at = now() where plaid_transaction_id = 'p-dinner';
    assert false, 'pending must not be reviewable';
  exception when check_violation then null;
  end;
  begin
    insert into splits (user_id, transaction_id, person_id, amount_cents)
    select user_id, id, '30000000-0000-0000-0000-000000000001', 8000 from transactions where plaid_transaction_id = 'p-dinner';
    assert false, 'pending must not be splittable';
  exception when check_violation then null;
  end;
  begin
    update transactions set user_amount_cents = -1 where plaid_transaction_id = 'p-dinner';
    assert false, 'pending amount must not be editable';
  exception when check_violation then null;
  end;
end $$;

-- sync 2: Plaid removes the pending row (posted version not here yet)
select apply_plaid_sync('10000000-0000-0000-0000-000000000001', '[]'::jsonb, '["p-dinner"]'::jsonb, 'cursor-2');
do $$ begin
  assert (select removed_at from transactions where plaid_transaction_id = 'p-dinner') is not null, 'pending soft-deleted';
end $$;

-- sync 3: posted version arrives later with a tip; idempotent re-run of same payload
select apply_plaid_sync('10000000-0000-0000-0000-000000000001', $j$[
  {"plaid_transaction_id":"x-dinner","plaid_account_id":"acc-chk","pending_transaction_id":"p-dinner","pending":false,"amount_cents":-14000,"txn_date":"2026-11-10","posted_date":"2026-11-12","name":"DINNER PLACE","auto_kind":"expense"}
]$j$::jsonb, '[]'::jsonb, 'cursor-3');
select apply_plaid_sync('10000000-0000-0000-0000-000000000001', $j$[
  {"plaid_transaction_id":"x-dinner","plaid_account_id":"acc-chk","pending_transaction_id":"p-dinner","pending":false,"amount_cents":-14000,"txn_date":"2026-11-10","posted_date":"2026-11-12","name":"DINNER PLACE","auto_kind":"expense"}
]$j$::jsonb, '[]'::jsonb, 'cursor-3');

do $$ begin
  assert (select count(*) from transactions where plaid_transaction_id = 'x-dinner') = 1, 'no duplicates';
  assert (select notes from transactions where plaid_transaction_id = 'x-dinner') = 'bday', 'notes carried over';
  assert (select user_name from transactions where plaid_transaction_id = 'x-dinner') = 'Birthday dinner', 'custom name carried over';
  assert (select user_kind from transactions where plaid_transaction_id = 'x-dinner') = 'expense', 'kind carried over';
  assert (select reviewed_at from transactions where plaid_transaction_id = 'x-dinner') is null, 'posted row lands in To review';
end $$;

-- now posted: split it and mark it done
insert into splits (user_id, transaction_id, person_id, amount_cents)
select user_id, id, '30000000-0000-0000-0000-000000000001', 8000 from transactions where plaid_transaction_id = 'x-dinner';
update transactions set reviewed_at = now(), user_amount_cents = -15000, user_date = '2026-11-09' where plaid_transaction_id = 'x-dinner';
-- a transfer leg reviewed before its other half shows up
select apply_plaid_sync('10000000-0000-0000-0000-000000000001', $j$[
  {"plaid_transaction_id":"t2-out","plaid_account_id":"acc-chk","pending":false,"amount_cents":-7000,"txn_date":"2026-11-20","posted_date":"2026-11-20","name":"MOVE","auto_kind":"expense"}
]$j$::jsonb, '[]'::jsonb, 'cursor-4');
update transactions set reviewed_at = now() where plaid_transaction_id = 't2-out';

-- sync 5: Plaid changes the reviewed dinner, removes it, and the transfer's other half arrives
select apply_plaid_sync('10000000-0000-0000-0000-000000000001', $j$[
  {"plaid_transaction_id":"x-dinner","plaid_account_id":"acc-chk","pending_transaction_id":"p-dinner","pending":false,"amount_cents":-99900,"txn_date":"2026-11-11","posted_date":"2026-11-12","name":"CHANGED","auto_kind":"income"},
  {"plaid_transaction_id":"t2-in","plaid_account_id":"acc-sav","pending":false,"amount_cents":7000,"txn_date":"2026-11-20","posted_date":"2026-11-20","name":"MOVE IN","auto_kind":"income"}
]$j$::jsonb, '["x-dinner"]'::jsonb, 'cursor-5');
do $$ begin
  assert (select amount_cents from transactions where plaid_transaction_id = 'x-dinner') = -14000, 'reviewed amount frozen';
  assert (select name from transactions where plaid_transaction_id = 'x-dinner') = 'DINNER PLACE', 'reviewed name frozen';
  assert (select display_name from v_transactions where plaid_transaction_id = 'x-dinner') = 'Birthday dinner', 'custom name survives sync';
  assert (select removed_at from transactions where plaid_transaction_id = 'x-dinner') is null, 'reviewed not removed by Plaid';
  assert (select auto_kind from transactions where plaid_transaction_id = 't2-out') = 'expense', 'reviewed row not re-kinded by transfer detection';
  assert (select cursor from plaid_items where id = '10000000-0000-0000-0000-000000000001') = 'cursor-5', 'cursor still advances';
end $$;

-- personal Plaid keys (written by the server as service role)
insert into plaid_credentials (user_id, plaid_env, client_id, secret_enc)
values ('00000000-0000-0000-0000-0000000000a1', 'sandbox', 'abcdef0123456789abcdef01', 'iv.ct.tag');

-- RLS + view as "me"
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
do $$ begin
  assert (select count(*) from v_transactions) = 5, 'view hides removed + pre-start rows';
  assert (select my_amount_cents from v_transactions where plaid_transaction_id = 'x-dinner') = -7000, 'my share uses corrected amount';
  assert (select bank_amount_cents from v_transactions where plaid_transaction_id = 'x-dinner') = -14000, 'bank amount kept';
  assert (select txn_date from v_transactions where plaid_transaction_id = 'x-dinner') = '2026-11-09', 'corrected date shown';
  begin
    perform access_token_enc from plaid_items;
    assert false, 'token column must not be readable';
  exception when insufficient_privilege then null;
  end;
  -- investments: browser reads holdings/securities, never writes them
  begin
    insert into securities (user_id, plaid_security_id) values ('00000000-0000-0000-0000-0000000000a1', 'x');
    assert false, 'browser must not write securities';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into holdings (user_id, account_id, plaid_security_id, quantity, value_cents)
    select user_id, id, 'x', 1, 1 from accounts limit 1;
    assert false, 'browser must not write holdings';
  exception when insufficient_privilege then null;
  end;
  update user_settings set seen_intro = 1;
  -- credit cards: browser reads card details but can't write them; can set autopay only
  begin
    insert into credit_card_details (account_id, user_id) select id, user_id from accounts limit 1;
    assert false, 'browser must not write card details';
  exception when insufficient_privilege then null;
  end;
  update accounts set autopay = 'statement' where id = (select id from accounts limit 1);
  assert (select count(*) from accounts where autopay = 'statement') = 1, 'autopay can be set';
  begin
    update accounts set autopay = 'fixed', autopay_fixed_cents = null where id = (select id from accounts limit 1);
    assert false, 'fixed autopay needs an amount';
  exception when check_violation then null;
  end;
  begin
    update accounts set current_balance_cents = 1 where id = (select id from accounts limit 1);
    assert false, 'balances stay sync-only';
  exception when insufficient_privilege then null;
  end;
  assert (select client_id from plaid_credentials) = 'abcdef0123456789abcdef01', 'I can see that my keys exist';
  begin
    perform secret_enc from plaid_credentials;
    assert false, 'Plaid secret must not be readable';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into plaid_credentials (user_id, plaid_env, client_id, secret_enc)
    values ('00000000-0000-0000-0000-0000000000a1', 'production', 'abcdef0123456789abcdef02', 'x');
    assert false, 'browser must not write Plaid keys';
  exception when insufficient_privilege then null;
  end;
  begin
    perform apply_plaid_sync('10000000-0000-0000-0000-000000000001', '[]', '[]', 'x');
    assert false, 'user must not call apply_plaid_sync';
  exception when insufficient_privilege then null;
  end;
end $$;

-- RLS as "other": sees nothing
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}', true);
do $$ begin
  assert (select count(*) from transactions) = 0, 'other user sees no transactions';
  assert (select count(*) from v_transactions) = 0, 'other user sees no view rows';
  assert (select count(*) from splits) = 0, 'other user sees no splits';
  assert (select count(*) from plaid_items) = 0, 'other user sees no items';
  assert (select count(*) from plaid_credentials) = 0, 'other user sees no Plaid keys';
end $$;

-- Request codes, as the signed-in owner
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
do $$
declare me uuid := auth.uid(); p uuid; other uuid; a uuid; b uuid; c uuid; c1 text; c2 text;
begin
  insert into people (user_id, name) values (me, 'Code Friend') returning id, request_code into p, c1;
  insert into people (user_id, name) values (me, 'Code Other') returning id into other;
  assert c1 ~ '^[2-9A-HJ-NP-Z]{6}$', 'code format';
  assert (select request_code from people where id = other) <> c1, 'each person has their own code';
  insert into splits (user_id, person_id, amount_cents) values (me, p, 100) returning id into a;
  insert into splits (user_id, person_id, amount_cents) values (me, p, 200) returning id into b;

  update splits set status = 'requested' where id = a;
  assert (select request_code from people where id = p) = c1, 'code kept while something is still open';
  update splits set status = 'requested' where id = b;
  select request_code into c2 from people where id = p;
  assert c2 <> c1, 'new code once everything is requested';
  assert (select count(*) from splits where person_id = p and request_code = c1) = 2, 'requests keep their code';

  update splits set status = 'open', requested_at = null where id = b;
  assert (select request_code from people where id = p) = c1, 'undo restores the code already sent';
  assert (select request_code from splits where id = b) is null, 'open split has no stamped code';
  update splits set status = 'requested' where id = b;

  select request_code into c2 from people where id = p;
  insert into splits (user_id, person_id, amount_cents) values (me, p, 300) returning id into c;
  update splits set status = 'open' where id = a;
  assert (select request_code from people where id = p) = c2, 'undo does not replace a newer batch code';
  update splits set status = 'requested' where id in (a, c);
  assert (select count(*) from splits where id in (a, c) and request_code = c2) = 2, 'requested together, same code';
  assert (select request_code from people where id = p) <> c2, 'new code after requesting all at once';
end $$;

reset role;
select 'ALL DB TESTS PASSED' as result;
rollback;
