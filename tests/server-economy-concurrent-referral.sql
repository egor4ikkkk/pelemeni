-- Phase fixture for the local-only concurrent referral Collect runner.
\set ON_ERROR_STOP on
SET ROLE service_role;
SELECT pg_catalog.set_config('pelmeni.concurrent_referral_phase', :'phase', false);

DO $test$
DECLARE
  c_phase text := current_setting('pelmeni.concurrent_referral_phase');
  c_inviter constant bigint := 9223372036854769721;
  c_invited constant bigint := 9223372036854769722;
  c_code constant text := 'PC-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  c_start_request constant uuid := 'b1100000-0000-4110-8110-000000000001';
  c_request_a constant uuid := 'b2100000-0000-4210-8210-000000000002';
  c_request_b constant uuid := 'b2200000-0000-4220-8220-000000000003';
  v_today date := (clock_timestamp() AT TIME ZONE 'UTC')::date;
  v_now_ms bigint := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
  v_state jsonb;
  v_result jsonb;
  v_batch text;
  v_inviter_balance bigint;
  v_invited_balance bigint;
  v_applied integer;
  v_rejected integer;
  v_status text;
  v_invited_ledger_count integer;
  v_invited_ledger_total integer;
BEGIN
  IF current_user <> 'service_role' THEN RAISE EXCEPTION 'Run only as service_role'; END IF;

  IF c_phase = 'setup' THEN
    IF EXISTS (SELECT 1 FROM public.player_state WHERE telegram_id IN (c_inviter,c_invited))
       OR EXISTS (SELECT 1 FROM public.referral_codes WHERE referral_code = c_code)
       OR EXISTS (SELECT 1 FROM public.referrals WHERE invited_user_id IN (c_inviter,c_invited)) THEN
      RAISE EXCEPTION 'Synthetic concurrency fixture IDs/code already exist';
    END IF;
    v_result := public.economy_create_profile(c_inviter);
    IF v_result ->> 'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Could not create inviter profile'; END IF;
    INSERT INTO public.referral_codes(user_id, referral_code) VALUES (c_inviter, c_code);
    v_result := public.economy_initialize_referred_profile(c_invited, c_code);
    IF v_result ->> 'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Could not create referred profile: %', v_result; END IF;
    v_result := public.economy_load_visit(c_invited);
    IF v_result ->> 'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Could not initialize invitee day'; END IF;
    v_result := public.economy_start_batch(c_invited, c_start_request, 1);
    IF v_result #>> '{operation,status}' IS DISTINCT FROM 'applied' THEN RAISE EXCEPTION 'Could not start fixture batch'; END IF;
    v_batch := v_result #>> '{operation,result,batchId}';
    SELECT game_state INTO v_state FROM public.player_state WHERE telegram_id = c_invited;
    v_state := jsonb_set(v_state, '{activeBatches,0,startedAt}', to_jsonb(v_now_ms - 43200001), true);
    v_state := jsonb_set(v_state, '{activeBatches,0,endsAt}', to_jsonb(v_now_ms - 1), true);
    v_state := jsonb_set(v_state, '{startedAt}', to_jsonb(v_now_ms - 43200001), true);
    v_state := jsonb_set(v_state, '{endsAt}', to_jsonb(v_now_ms - 1), true);
    PERFORM pg_catalog.set_config('pelmeni.server_economy_write', 'allowed', true);
    UPDATE public.player_state SET game_state = v_state WHERE telegram_id = c_invited;

  ELSIF c_phase = 'verify' THEN
    SELECT count(*) FILTER (WHERE outcome ->> 'status' = 'applied'),
           count(*) FILTER (WHERE outcome ->> 'status' = 'rejected')
      INTO v_applied, v_rejected
    FROM public.player_economy_requests
    WHERE telegram_id = c_invited AND request_id IN (c_request_a,c_request_b);
    IF v_applied <> 1 OR v_rejected <> 1 THEN
      RAISE EXCEPTION 'Expected one applied and one rejected concurrent Collect, got %/%', v_applied, v_rejected;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.player_economy_requests WHERE telegram_id = c_invited
      AND request_id IN (c_request_a,c_request_b) AND outcome -> 'referral' ->> 'status' = 'rewarded') THEN
      RAISE EXCEPTION 'Applied receipt does not contain the referral payout result';
    END IF;
    SELECT (game_state ->> 'balance')::bigint INTO v_inviter_balance
    FROM public.player_state WHERE telegram_id = c_inviter;
    SELECT (game_state ->> 'balance')::bigint INTO v_invited_balance
    FROM public.player_state WHERE telegram_id = c_invited;
    SELECT status INTO v_status FROM public.referrals WHERE invited_user_id = c_invited;
    SELECT count(*), COALESCE(sum(amount), 0) INTO v_invited_ledger_count, v_invited_ledger_total
    FROM public.referral_reward_ledger
    WHERE referral_id = (SELECT id FROM public.referrals WHERE invited_user_id = c_invited)
      AND reward_type = 'invited';
    IF v_inviter_balance <> 50 OR v_invited_balance < 60 OR v_invited_balance > 65
       OR v_status IS DISTINCT FROM 'rewarded'
       OR (SELECT count(*) FROM public.referral_reward_ledger
           WHERE referral_id = (SELECT id FROM public.referrals WHERE invited_user_id = c_invited)) <> 2
       OR v_invited_ledger_count <> 1 OR v_invited_ledger_total <> 50 THEN
      RAISE EXCEPTION 'Concurrent result is inconsistent: balances %, %, referral %, ledgers %',
        v_inviter_balance, v_invited_balance, v_status, (SELECT count(*) FROM public.referral_reward_ledger);
    END IF;

  ELSIF c_phase = 'cleanup' THEN
    IF NOT EXISTS (SELECT 1 FROM public.referral_codes WHERE user_id = c_inviter AND referral_code = c_code)
       OR NOT EXISTS (SELECT 1 FROM public.referrals WHERE inviter_user_id = c_inviter AND invited_user_id = c_invited) THEN
      RAISE EXCEPTION 'Cleanup refused: synthetic markers do not match';
    END IF;
    DELETE FROM public.referral_reward_ledger WHERE referral_id IN
      (SELECT id FROM public.referrals WHERE invited_user_id = c_invited);
    DELETE FROM public.referrals WHERE invited_user_id = c_invited;
    DELETE FROM public.referral_codes WHERE user_id = c_inviter AND referral_code = c_code;
    DELETE FROM public.player_economy_requests WHERE telegram_id IN (c_inviter,c_invited);
    DELETE FROM public.player_economy_control WHERE telegram_id IN (c_inviter,c_invited);
    DELETE FROM public.player_state WHERE telegram_id IN (c_inviter,c_invited);
  ELSE
    RAISE EXCEPTION 'Unknown phase: %', c_phase;
  END IF;
END
$test$;
