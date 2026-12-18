-- Synthetic referral flow regression. Apply local migrations first; this test
-- uses fixed synthetic IDs and rolls back every fixture.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE service_role;

DO $test$
DECLARE
  c_inviter constant bigint := 9223372036854769701;
  c_invited constant bigint := 9223372036854769702;
  c_existing constant bigint := 9223372036854769703;
  c_start_request constant uuid := 'a1100000-0000-4110-8110-000000000001';
  c_collect_request constant uuid := 'a1200000-0000-4120-8120-000000000002';
  v_code text;
  v_created jsonb;
  v_visit jsonb;
  v_info jsonb;
  v_start jsonb;
  v_collect jsonb;
  v_retry jsonb;
  v_again jsonb;
  v_state jsonb;
  v_inviter_balance bigint;
  v_invited_balance bigint;
  v_before_revision bigint;
  v_after_revision bigint;
  v_batch_id text;
  v_now_ms bigint;
  v_ledger_count integer;
  v_self_result jsonb;
BEGIN
  IF current_user <> 'service_role' THEN RAISE EXCEPTION 'Run under service_role'; END IF;
  IF EXISTS (SELECT 1 FROM public.player_state WHERE telegram_id IN (c_inviter,c_invited,c_existing))
     OR EXISTS (SELECT 1 FROM public.referrals WHERE invited_user_id IN (c_inviter,c_invited,c_existing)) THEN
    RAISE EXCEPTION 'Synthetic referral fixture ID already exists';
  END IF;
  IF has_function_privilege('anon', 'public.economy_referral_info(bigint,boolean)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.economy_referral_info(bigint,boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.economy_collect_batch_with_referral(bigint,uuid,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.economy_collect_batch_with_referral(bigint,uuid,text)', 'EXECUTE')
     OR has_table_privilege('anon', 'public.referral_reward_ledger', 'SELECT')
     OR has_table_privilege('authenticated', 'public.referral_reward_ledger', 'INSERT') THEN
    RAISE EXCEPTION 'Untrusted role has referral API or ledger privileges';
  END IF;

  v_created := public.economy_create_profile(c_inviter);
  IF v_created ->> 'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Could not create inviter fixture: %', v_created; END IF;
  v_info := public.economy_referral_info(c_inviter, true);
  v_code := v_info ->> 'referral_code';
  IF v_info ->> 'ok' IS DISTINCT FROM 'true' OR v_code !~ '^PC-[0-9A-F]{32}$' THEN
    RAISE EXCEPTION 'Referral code was not created in the expected server format: %', v_info;
  END IF;

  -- A self-code attempt against the code owner's ID must remain harmless and
  -- must not insert a self-referral or trip referrals_no_self.
  v_self_result := public.economy_initialize_referred_profile(c_inviter, v_code);
  IF v_self_result ->> 'error' IS DISTINCT FROM 'profile_exists'
     OR v_self_result ->> 'referralStatus' IS DISTINCT FROM 'self_referral'
     OR EXISTS (SELECT 1 FROM public.referrals WHERE invited_user_id = c_inviter) THEN
    RAISE EXCEPTION 'Self-referral attempt damaged or linked the existing profile: %', v_self_result;
  END IF;

  v_created := public.economy_initialize_referred_profile(c_invited, v_code);
  IF v_created ->> 'ok' IS DISTINCT FROM 'true' OR v_created ->> 'referralStatus' IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'New referred profile was not atomically registered: %', v_created;
  END IF;
  v_info := public.economy_referral_info(c_invited, false);
  IF v_info ->> 'invited_status' IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'Invitee status is not exposed without personal inviter details: %', v_info;
  END IF;
  v_visit := public.economy_load_visit(c_invited);
  IF v_visit ->> 'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Could not initialize invitee daily state: %', v_visit; END IF;
  v_start := public.economy_start_batch(c_invited, c_start_request, 1);
  IF v_start #>> '{operation,status}' IS DISTINCT FROM 'applied' THEN RAISE EXCEPTION 'Server start_batch failed: %', v_start; END IF;
  v_batch_id := v_start #>> '{operation,result,batchId}';
  IF v_batch_id IS NULL THEN RAISE EXCEPTION 'start_batch did not issue a server batch ID'; END IF;

  -- Fast-forward only this synthetic fixture's server-created timer so the
  -- test does not wait 12 hours. Production code never accepts this mutation.
  SELECT game_state INTO v_state FROM public.player_state WHERE telegram_id = c_invited;
  v_now_ms := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
  v_state := jsonb_set(v_state, '{activeBatches,0,startedAt}', to_jsonb(v_now_ms - 43200001), true);
  v_state := jsonb_set(v_state, '{activeBatches,0,endsAt}', to_jsonb(v_now_ms - 1), true);
  v_state := jsonb_set(v_state, '{startedAt}', to_jsonb(v_now_ms - 43200001), true);
  v_state := jsonb_set(v_state, '{endsAt}', to_jsonb(v_now_ms - 1), true);
  PERFORM pg_catalog.set_config('pelmeni.server_economy_write', 'allowed', true);
  UPDATE public.player_state SET game_state = v_state WHERE telegram_id = c_invited;
  PERFORM pg_catalog.set_config('pelmeni.server_economy_write', '', true);

  SELECT revision INTO v_before_revision FROM public.player_economy_control WHERE telegram_id = c_invited;
  v_collect := public.economy_collect_batch_with_referral(c_invited, c_collect_request, v_batch_id);
  IF v_collect #>> '{operation,status}' IS DISTINCT FROM 'applied'
     OR v_collect #>> '{operation,result,referral,status}' IS DISTINCT FROM 'rewarded'
     OR v_collect #>> '{operation,result,referral,inviterReward}' IS DISTINCT FROM '50'
     OR v_collect #>> '{operation,result,referral,invitedReward}' IS DISTINCT FROM '50' THEN
    RAISE EXCEPTION 'Collect did not atomically include both referral rewards: %', v_collect;
  END IF;

  SELECT (game_state ->> 'balance')::bigint INTO v_inviter_balance
  FROM public.player_state WHERE telegram_id = c_inviter;
  SELECT (game_state ->> 'balance')::bigint INTO v_invited_balance
  FROM public.player_state WHERE telegram_id = c_invited;
  IF v_inviter_balance <> 50 OR v_invited_balance < 60 OR v_invited_balance > 65 THEN
    RAISE EXCEPTION 'Unexpected balances after payout (inviter %, invitee %)', v_inviter_balance, v_invited_balance;
  END IF;
  IF v_collect #>> '{state,balance}' IS DISTINCT FROM v_invited_balance::text THEN
    RAISE EXCEPTION 'Collect response does not contain the referral-adjusted invitee balance';
  END IF;
  SELECT revision INTO v_after_revision FROM public.player_economy_control WHERE telegram_id = c_invited;
  IF v_after_revision <> v_before_revision + 2 THEN
    RAISE EXCEPTION 'Invitee revision must cover Collect plus referral reward (before %, after %)', v_before_revision, v_after_revision;
  END IF;
  IF (SELECT revision FROM public.player_economy_control WHERE telegram_id = c_inviter) <> 1 THEN
    RAISE EXCEPTION 'Inviter revision was not advanced once';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.referrals WHERE invited_user_id = c_invited
                 AND inviter_user_id = c_inviter AND status = 'rewarded'
                 AND qualifying_batch_id = v_batch_id) THEN
    RAISE EXCEPTION 'Referral qualification was not durably recorded';
  END IF;
  SELECT count(*) INTO v_ledger_count FROM public.referral_reward_ledger
  WHERE referral_id = (SELECT id FROM public.referrals WHERE invited_user_id = c_invited);
  IF v_ledger_count <> 2 OR EXISTS (
    SELECT 1 FROM public.referral_reward_ledger
    WHERE referral_id = (SELECT id FROM public.referrals WHERE invited_user_id = c_invited)
      AND amount <> 50
  ) THEN RAISE EXCEPTION 'Expected exactly two 50-dumpling ledger entries'; END IF;

  v_info := public.economy_referral_info(c_inviter, false);
  IF (v_info ->> 'total_invited')::integer <> 1
     OR (v_info ->> 'pending_invited')::integer <> 0
     OR (v_info ->> 'rewarded_invited')::integer <> 1
     OR (v_info ->> 'total_referral_rewards')::integer <> 50
     OR v_info ? 'telegram_id' OR v_info -> 'invites' -> 0 ? 'user_id' THEN
    RAISE EXCEPTION 'Inviter aggregates are incorrect or include the invitee payout: %', v_info;
  END IF;
  v_info := public.economy_referral_info(c_invited, false);
  IF (v_info ->> 'total_referral_rewards')::integer <> 0
     OR v_info ->> 'invited_status' IS DISTINCT FROM 'rewarded' THEN
    RAISE EXCEPTION 'Invited reward was incorrectly counted as inviter earnings: %', v_info;
  END IF;

  v_retry := public.economy_collect_batch_with_referral(c_invited, c_collect_request, v_batch_id);
  IF v_retry #>> '{operation,result,referral,status}' IS DISTINCT FROM 'rewarded'
     OR v_retry #>> '{state,balance}' IS DISTINCT FROM v_invited_balance::text THEN
    RAISE EXCEPTION 'Idempotent retry did not replay the same completed referral outcome';
  END IF;
  IF (SELECT count(*) FROM public.referral_reward_ledger) <> 2
     OR (SELECT (game_state ->> 'balance')::bigint FROM public.player_state WHERE telegram_id = c_inviter) <> 50 THEN
    RAISE EXCEPTION 'Idempotent retry issued a duplicate payout';
  END IF;

  v_again := public.economy_create_profile(c_existing);
  IF v_again ->> 'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Could not create old-profile fixture'; END IF;
  v_info := public.economy_referral_info(c_existing, false);
  IF v_info ->> 'ok' IS DISTINCT FROM 'true' OR v_info ->> 'referral_code' IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.referral_codes WHERE user_id = c_existing) THEN
    RAISE EXCEPTION 'Read-only referral statistics created a code while code creation was disabled';
  END IF;
  v_again := public.economy_initialize_referred_profile(c_existing, v_code);
  IF v_again ->> 'error' IS DISTINCT FROM 'profile_exists'
     OR EXISTS (SELECT 1 FROM public.referrals WHERE invited_user_id = c_existing) THEN
    RAISE EXCEPTION 'Existing account received a retroactive referral';
  END IF;

  -- A legacy-style whole-state write with an old balance cannot overwrite the
  -- server balance after referral payout.
  PERFORM pg_catalog.set_config('pelmeni.server_economy_write', '', true);
  IF current_setting('pelmeni.server_economy_write', true) IS DISTINCT FROM '' THEN
    RAISE EXCEPTION 'Test fixture did not clear the local economy write marker: %',
      current_setting('pelmeni.server_economy_write', true);
  END IF;
  v_state := (SELECT game_state FROM public.player_state WHERE telegram_id = c_invited);
  v_state := jsonb_set(v_state, '{balance}', '1'::jsonb, true);
  BEGIN
    INSERT INTO public.player_state(telegram_id, game_state, updated_at)
    VALUES (c_invited, v_state, clock_timestamp())
    ON CONFLICT (telegram_id) DO UPDATE SET game_state = EXCLUDED.game_state, updated_at = EXCLUDED.updated_at;
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;
  IF (SELECT (game_state ->> 'balance')::bigint FROM public.player_state WHERE telegram_id = c_invited) <> v_invited_balance THEN
    RAISE EXCEPTION 'Stale whole-state save was not rejected or changed balance from % to %', v_invited_balance,
      (SELECT game_state ->> 'balance' FROM public.player_state WHERE telegram_id = c_invited);
  END IF;

  IF NOT EXISTS (SELECT FROM public.club_ranking(c_invited,true) WHERE mine AND batches = 1)
    OR NOT EXISTS (SELECT FROM public.club_ranking(c_invited,false) WHERE mine AND batches = 1) THEN
    RAISE EXCEPTION 'Missing or duplicated batch in ranking';
  END IF;
  IF public.economy_claim_club(c_inviter,gen_random_uuid(),'invite-1','1970-01-01')->>'ok' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'First invitation bonus missing';
  END IF;
  IF NOT EXISTS (SELECT FROM public.club_goals(c_inviter) WHERE goal_id = 'invite-3' AND progress = 1)
    OR EXISTS (SELECT FROM public.club_goals(c_inviter) WHERE goal_id LIKE 'invite-%' AND goal_id <> 'invite-3') THEN
    RAISE EXCEPTION 'Invitation chain did not advance';
  END IF;
  RAISE NOTICE 'PASS: first-time referral, server Collect, 50/50 atomic rewards, inviter-only aggregation, receipt replay, profile rebind rejection, and stale-save guard';
END
$test$;

ROLLBACK;
