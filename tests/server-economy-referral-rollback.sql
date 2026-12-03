-- Transaction atomicity regression. Run only in the isolated local DB after
-- applying local migrations. The test-only trigger and all fixture rows roll
-- back with this transaction.
\set ON_ERROR_STOP on
BEGIN;

CREATE FUNCTION public._pelmeni_test_reject_invited_reward()
RETURNS trigger LANGUAGE plpgsql AS $test_fn$
BEGIN
  IF NEW.reward_type = 'invited' THEN
    RAISE EXCEPTION 'intentional referral rollback test failure' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$test_fn$;
CREATE TRIGGER _pelmeni_test_reject_invited_reward
BEFORE INSERT ON public.referral_reward_ledger
FOR EACH ROW EXECUTE FUNCTION public._pelmeni_test_reject_invited_reward();

SET LOCAL ROLE service_role;
DO $test$
DECLARE
  c_inviter constant bigint := 9223372036854769741;
  c_invited constant bigint := 9223372036854769742;
  c_code constant text := 'PC-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
  c_start_request constant uuid := 'c1100000-0000-4110-8110-000000000001';
  c_collect_request constant uuid := 'c2100000-0000-4210-8210-000000000002';
  v_result jsonb;
  v_info jsonb;
  v_state jsonb;
  v_batch text;
  v_now_ms bigint := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
  v_inviter_before bigint;
  v_invited_before bigint;
  v_inviter_after bigint;
  v_invited_after bigint;
  v_error_message text;
BEGIN
  IF current_user <> 'service_role' THEN RAISE EXCEPTION 'Run under service_role'; END IF;
  IF EXISTS (SELECT 1 FROM public.player_state WHERE telegram_id IN (c_inviter,c_invited))
     OR EXISTS (SELECT 1 FROM public.referral_codes WHERE referral_code = c_code) THEN
    RAISE EXCEPTION 'Rollback test fixture already exists';
  END IF;

  v_result := public.economy_create_profile(c_inviter);
  IF v_result ->> 'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Could not create inviter'; END IF;
  INSERT INTO public.referral_codes(user_id, referral_code) VALUES (c_inviter, c_code);
  v_result := public.economy_initialize_referred_profile(c_invited, c_code);
  IF v_result ->> 'ok' IS DISTINCT FROM 'true'
     OR v_result ->> 'referralStatus' IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'Could not create pending invitee: %', v_result;
  END IF;
  PERFORM public.economy_load_visit(c_invited);
  v_result := public.economy_start_batch(c_invited, c_start_request, 1);
  IF v_result #>> '{operation,status}' IS DISTINCT FROM 'applied' THEN
    RAISE EXCEPTION 'Could not start batch fixture: %', v_result;
  END IF;
  v_batch := v_result #>> '{operation,result,batchId}';

  SELECT game_state INTO v_state FROM public.player_state WHERE telegram_id = c_invited;
  v_state := jsonb_set(v_state, '{activeBatches,0,startedAt}', to_jsonb(v_now_ms - 43200001), true);
  v_state := jsonb_set(v_state, '{activeBatches,0,endsAt}', to_jsonb(v_now_ms - 1), true);
  v_state := jsonb_set(v_state, '{startedAt}', to_jsonb(v_now_ms - 43200001), true);
  v_state := jsonb_set(v_state, '{endsAt}', to_jsonb(v_now_ms - 1), true);
  PERFORM pg_catalog.set_config('pelmeni.server_economy_write', 'allowed', true);
  UPDATE public.player_state SET game_state = v_state WHERE telegram_id = c_invited;
  PERFORM pg_catalog.set_config('pelmeni.server_economy_write', '', true);

  SELECT (game_state ->> 'balance')::bigint INTO v_inviter_before
  FROM public.player_state WHERE telegram_id = c_inviter;
  SELECT (game_state ->> 'balance')::bigint INTO v_invited_before
  FROM public.player_state WHERE telegram_id = c_invited;

  -- Catch the intentional ledger constraint error in a PL/pgSQL subtransaction.
  -- Everything performed inside this block, including ordinary Collect, must
  -- roll back while leaving this outer test transaction alive.
  BEGIN
    PERFORM public.economy_collect_batch_with_referral(c_invited, c_collect_request, v_batch);
    RAISE EXCEPTION 'Expected injected failure did not happen' USING ERRCODE = 'P0001';
  EXCEPTION WHEN SQLSTATE '23514' THEN
    GET STACKED DIAGNOSTICS v_error_message = MESSAGE_TEXT;
    IF v_error_message <> 'intentional referral rollback test failure' THEN RAISE; END IF;
  END;

  SELECT (game_state ->> 'balance')::bigint INTO v_inviter_after
  FROM public.player_state WHERE telegram_id = c_inviter;
  SELECT (game_state ->> 'balance')::bigint INTO v_invited_after
  FROM public.player_state WHERE telegram_id = c_invited;
  IF v_inviter_after <> v_inviter_before OR v_invited_after <> v_invited_before THEN
    RAISE EXCEPTION 'Injected failure left a partial balance update: inviter %->%, invitee %->%',
      v_inviter_before, v_inviter_after, v_invited_before, v_invited_after;
  END IF;
  IF (SELECT status FROM public.referrals WHERE invited_user_id = c_invited) <> 'pending'
     OR EXISTS (SELECT 1 FROM public.referral_reward_ledger
                WHERE referral_id = (SELECT id FROM public.referrals WHERE invited_user_id = c_invited))
     OR EXISTS (SELECT 1 FROM public.player_economy_requests
                WHERE telegram_id = c_invited AND request_id = c_collect_request) THEN
    RAISE EXCEPTION 'Injected failure left referral, ledger, or idempotency state behind';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.player_state,
      LATERAL jsonb_array_elements(game_state->'activeBatches') AS batches(item)
    WHERE telegram_id = c_invited AND item->>'id' = v_batch
  ) THEN
    RAISE EXCEPTION 'Failed Collect consumed the ready batch';
  END IF;

  RAISE NOTICE 'PASS: injected referral-ledger failure rolled back Collect and left the same request ID retryable';
END
$test$;

RESET ROLE;
DROP TRIGGER _pelmeni_test_reject_invited_reward ON public.referral_reward_ledger;
DROP FUNCTION public._pelmeni_test_reject_invited_reward();
SET LOCAL ROLE service_role;

DO $retry$
DECLARE
  c_invited constant bigint := 9223372036854769742;
  c_collect_request constant uuid := 'c2100000-0000-4210-8210-000000000002';
  v_batch text;
  v_result jsonb;
BEGIN
  SELECT item->>'id' INTO v_batch FROM jsonb_array_elements(
    (SELECT game_state->'activeBatches' FROM public.player_state WHERE telegram_id = c_invited)
  ) AS batches(item) LIMIT 1;
  v_result := public.economy_collect_batch_with_referral(c_invited, c_collect_request, v_batch);
  IF v_result #>> '{operation,status}' IS DISTINCT FROM 'applied'
     OR v_result #>> '{operation,result,referral,status}' IS DISTINCT FROM 'rewarded'
     OR v_result #>> '{operation,result,referral,inviterReward}' IS DISTINCT FROM '50'
     OR v_result #>> '{operation,result,referral,invitedReward}' IS DISTINCT FROM '50' THEN
    RAISE EXCEPTION 'Same request ID did not succeed after removing injected failure: %', v_result;
  END IF;
  IF (SELECT count(*) FROM public.referral_reward_ledger
      WHERE referral_id = (SELECT id FROM public.referrals WHERE invited_user_id = c_invited)) <> 2
     OR (SELECT status FROM public.referrals WHERE invited_user_id = c_invited) <> 'rewarded' THEN
    RAISE EXCEPTION 'Retry did not produce exactly one complete referral payout';
  END IF;
  RAISE NOTICE 'PASS: retry with the same request ID completed an atomic 50/50 payout';
END
$retry$;

ROLLBACK;
