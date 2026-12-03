-- Create a canonical server-managed profile only when a verified Telegram user
-- has no player_state row. This migration never reads localStorage or accepts
-- a client-supplied game state. Existing profiles remain untouched.

CREATE OR REPLACE FUNCTION public.economy_create_profile(p_telegram_id bigint)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_today date := (clock_timestamp() AT TIME ZONE 'UTC')::date;
  v_state jsonb;
BEGIN
  IF current_user <> 'service_role' THEN
    RAISE EXCEPTION 'Economy RPC is restricted to the trusted server role' USING ERRCODE = '42501';
  END IF;
  IF p_telegram_id IS NULL OR p_telegram_id <= 0 THEN
    RAISE EXCEPTION 'Invalid Telegram profile id' USING ERRCODE = '22023';
  END IF;

  -- Never overwrite an existing legacy profile or an orphaned control record.
  IF EXISTS (SELECT 1 FROM public.player_state WHERE telegram_id = p_telegram_id)
     OR EXISTS (SELECT 1 FROM public.player_economy_control WHERE telegram_id = p_telegram_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'profile_exists', 'protocolVersion', 1);
  END IF;

  v_state := jsonb_build_object(
    'balance', 0, 'score', 0, 'points', 0, 'pointsRetired', true,
    'batches', 0, 'startedAt', NULL, 'endsAt', NULL, 'batchDurationMs', NULL,
    'activeBatches', '[]'::jsonb, 'upgrades', '[]'::jsonb, 'equipped', '[]'::jsonb,
    'upgradeLevels', jsonb_build_object('good-stove', 0, 'large-pot', 0, 'grandma-recipe', 0),
    'taskDay', v_today::text, 'taskBatches', 0, 'lifetimeDumplings', 0,
    'levelClaims', '[]'::jsonb, 'taskClaimedOn', NULL, 'taskBalanceRewardVersion', 1,
    'referralCode', NULL, 'dailyDate', v_today::text,
    'dailyTasks', jsonb_build_object(
      'login', jsonb_build_object('progress', 0, 'claimed', false),
      'cook', jsonb_build_object('progress', 0, 'claimed', false),
      'upgrade', jsonb_build_object('progress', 0, 'claimed', false),
      'collect', jsonb_build_object('progress', 0, 'claimed', false),
      'collect-dumplings', jsonb_build_object('progress', 0, 'claimed', false),
      'collect-two', jsonb_build_object('progress', 0, 'claimed', false),
      'two-pots', jsonb_build_object('progress', 0, 'claimed', false)),
    'dailyTaskVariant', public._pelmeni_daily_task_variant(v_today),
    'loginRewardDate', NULL, 'firstLoginNoReward', false,
    'streakCurrent', 0, 'streakBest', 0, 'streakLastVisitDate', NULL,
    'streakRunStartedDate', NULL, 'streakRewardClaims', '[]'::jsonb,
    'taskPotsUsed', '[]'::jsonb, 'potCollections', jsonb_build_object('1', 0, '2', 0),
    'achievements', '[]'::jsonb, 'achievementClaims', '[]'::jsonb,
    'joinedAt', NULL, 'lastBatchReward', NULL, 'lastBatchAt', NULL, 'schemaVersion', 6);

  BEGIN
    INSERT INTO public.player_state(telegram_id, game_state, updated_at)
    VALUES (p_telegram_id, v_state, clock_timestamp());
  EXCEPTION WHEN unique_violation THEN
    -- A legacy save or another first visit won the race. Leave its data alone.
    RETURN jsonb_build_object('ok', false, 'error', 'profile_exists', 'protocolVersion', 1);
  END;

  INSERT INTO public.player_economy_control(telegram_id, revision, server_mode, state_schema_version)
  VALUES (p_telegram_id, 0, true, 6);

  RETURN jsonb_build_object('ok', true, 'status', 'created', 'state', v_state,
    'revision', 0, 'protocolVersion', 1, 'gameStateSchemaVersion', 6);
END
$fn$;

REVOKE ALL ON FUNCTION public.economy_create_profile(bigint) FROM PUBLIC;
DO $grants$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.economy_create_profile(bigint) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.economy_create_profile(bigint) FROM authenticated;
  END IF;
  GRANT EXECUTE ON FUNCTION public.economy_create_profile(bigint) TO service_role;
END
$grants$;
