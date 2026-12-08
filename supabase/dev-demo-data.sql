-- LOCAL ONLY demo data for UI testing. Never run against the hosted project.
-- Usage: docker exec -i supabase_db_personal-finance psql -U postgres < supabase/dev-demo-data.sql
do $$
declare u uuid := (select id from auth.users where email = 'dev@local.test');
declare cat_food uuid; cat_groc uuid; cat_rent uuid; cat_shop uuid; cat_inc uuid; cat_tr uuid; cat_trans uuid; cat_ent uuid;
begin
  if u is null then raise exception 'create dev@local.test first'; end if;
  insert into plaid_items (id, user_id, plaid_item_id, institution_id, institution_name, access_token_enc, last_synced_at)
  values ('d0000000-0000-0000-0000-000000000001', u, 'demo-item', 'ins_demo', 'Bank of America', 'not-a-real-token', now())
  on conflict do nothing;
  insert into accounts (user_id, item_id, plaid_account_id, name, mask, type, subtype, current_balance_cents, available_balance_cents) values
    (u, 'd0000000-0000-0000-0000-000000000001', 'demo-chk', 'Adv Plus Banking', '1234', 'depository', 'checking', 845210, 845210),
    (u, 'd0000000-0000-0000-0000-000000000001', 'demo-cc', 'Customized Cash Rewards', '7868', 'credit', 'credit card', 61245, null)
  on conflict do nothing;
  select id into cat_food from categories where user_id = u and plaid_key = 'FOOD_AND_DRINK';
  select id into cat_groc from categories where user_id = u and plaid_key = 'GROCERIES';
  select id into cat_rent from categories where user_id = u and plaid_key = 'RENT_AND_UTILITIES';
  select id into cat_shop from categories where user_id = u and plaid_key = 'GENERAL_MERCHANDISE';
  select id into cat_inc from categories where user_id = u and plaid_key = 'INCOME';
  select id into cat_tr from categories where user_id = u and plaid_key = 'TRANSFER';
  select id into cat_trans from categories where user_id = u and plaid_key = 'TRANSPORTATION';
  select id into cat_ent from categories where user_id = u and plaid_key = 'ENTERTAINMENT';

  perform apply_plaid_sync('d0000000-0000-0000-0000-000000000001', jsonb_build_array(
    jsonb_build_object('plaid_transaction_id','d1','plaid_account_id','demo-chk','pending',false,'amount_cents',420000,'txn_date','2026-11-01','posted_date','2026-11-01','name','ACME CORP DES:PAYROLL','merchant_name','Acme Corp','auto_kind','income','auto_category_id',cat_inc),
    jsonb_build_object('plaid_transaction_id','d2','plaid_account_id','demo-chk','pending',false,'amount_cents',420000,'txn_date','2026-11-15','posted_date','2026-11-15','name','ACME CORP DES:PAYROLL','merchant_name','Acme Corp','auto_kind','income','auto_category_id',cat_inc),
    jsonb_build_object('plaid_transaction_id','d3','plaid_account_id','demo-chk','pending',false,'amount_cents',-240000,'txn_date','2026-11-01','posted_date','2026-11-01','name','ZELLE TO LANDLORD LLC','merchant_name',null,'original_description','Zelle payment to LANDLORD LLC Conf# 8x2','auto_kind','expense','auto_category_id',cat_rent),
    jsonb_build_object('plaid_transaction_id','d4','plaid_account_id','demo-cc','pending',false,'amount_cents',-345,'txn_date','2026-11-03','posted_date','2026-11-04','name','SQ *STBK 1234 SEATTLE','merchant_name','Starbucks','original_description','SQ *STBK 1234 SEATTLE WA','auto_kind','expense','auto_category_id',cat_food,'logo_url','https://plaid-merchant-logos.plaid.com/starbucks_956.png'),
    jsonb_build_object('plaid_transaction_id','d5','plaid_account_id','demo-cc','pending',false,'amount_cents',-8723,'txn_date','2026-11-05','posted_date','2026-11-06','name','TRADER JOE S #123','merchant_name','Trader Joe''s','auto_kind','expense','auto_category_id',cat_groc),
    jsonb_build_object('plaid_transaction_id','d6','plaid_account_id','demo-cc','pending',false,'amount_cents',-12000,'txn_date','2026-11-08','posted_date','2026-11-09','name','KOJI SUSHI BAR','merchant_name','Koji Sushi','auto_kind','expense','auto_category_id',cat_food),
    jsonb_build_object('plaid_transaction_id','d7','plaid_account_id','demo-chk','pending',false,'amount_cents',8000,'txn_date','2026-11-10','posted_date','2026-11-10','name','Zelle payment from ALEX KIM','auto_kind','excluded','auto_category_id',cat_tr),
    jsonb_build_object('plaid_transaction_id','d8','plaid_account_id','demo-chk','pending',false,'amount_cents',-50000,'txn_date','2026-11-12','posted_date','2026-11-12','name','ROBINHOOD DES:FUNDS','auto_kind','excluded'),
    jsonb_build_object('plaid_transaction_id','d9','plaid_account_id','demo-chk','pending',false,'amount_cents',-61245,'txn_date','2026-11-20','posted_date','2026-11-20','name','BANK OF AMERICA CREDIT CARD Bill Payment','auto_kind','transfer','auto_category_id',cat_tr),
    jsonb_build_object('plaid_transaction_id','d10','plaid_account_id','demo-cc','pending',false,'amount_cents',61245,'txn_date','2026-11-20','posted_date','2026-11-20','name','PAYMENT - THANK YOU','auto_kind','transfer','auto_category_id',cat_tr),
    jsonb_build_object('plaid_transaction_id','d11','plaid_account_id','demo-cc','pending',false,'amount_cents',-2350,'txn_date','2026-11-22','posted_date','2026-11-23','name','UBER *TRIP','merchant_name','Uber','auto_kind','expense','auto_category_id',cat_trans),
    jsonb_build_object('plaid_transaction_id','d12','plaid_account_id','demo-cc','pending',false,'amount_cents',-4599,'txn_date','2026-11-25','posted_date','2026-11-26','name','AMZN Mktp US*2K4','merchant_name','Amazon','auto_kind','expense','auto_category_id',cat_shop),
    jsonb_build_object('plaid_transaction_id','d13','plaid_account_id','demo-chk','pending',false,'amount_cents',420000,'txn_date','2026-12-01','posted_date','2026-12-01','name','ACME CORP DES:PAYROLL','merchant_name','Acme Corp','auto_kind','income','auto_category_id',cat_inc),
    jsonb_build_object('plaid_transaction_id','d14','plaid_account_id','demo-chk','pending',false,'amount_cents',-240000,'txn_date','2026-12-01','posted_date','2026-12-01','name','ZELLE TO LANDLORD LLC','auto_kind','expense','auto_category_id',cat_rent),
    jsonb_build_object('plaid_transaction_id','d15','plaid_account_id','demo-cc','pending',true,'amount_cents',-6420,'txn_date','2026-12-05','posted_date','2026-12-05','name','AMC 1234 ONLINE','merchant_name','AMC Theatres','auto_kind','expense','auto_category_id',cat_ent),
    jsonb_build_object('plaid_transaction_id','d16','plaid_account_id','demo-cc','pending',false,'amount_cents',-512,'txn_date','2026-12-04','posted_date','2026-12-05','name','SQ *STBK 1234 SEATTLE','merchant_name','Starbucks','auto_kind','expense','auto_category_id',cat_food),
    jsonb_build_object('plaid_transaction_id','d17','plaid_account_id','demo-chk','pending',false,'amount_cents',-9900,'txn_date','2026-10-15','posted_date','2026-10-15','name','OLD OCTOBER THING (hidden)','auto_kind','expense')
  ), '[]'::jsonb, 'demo-cursor');
end $$;
select count(*) as demo_rows from transactions;
