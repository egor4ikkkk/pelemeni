BEGIN;
SET LOCAL ROLE service_role;
DO $test$
DECLARE
  player bigint := 9223372036854770188;
  receipt uuid := gen_random_uuid();
  batch text;
  result jsonb;
  award integer;
  current_ms bigint := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
BEGIN
  PERFORM public.economy_create_profile(player);
  PERFORM public.economy_load_visit(player);
  PERFORM set_config('pelmeni.server_economy_write', 'allowed', true);
  UPDATE public.player_state SET game_state = jsonb_set(game_state, '{upgradeLevels,good-stove}', '10')
    || '{"upgrades":["blue-tile","wooden-spoon"],"equipped":["blue-tile","wooden-spoon"]}'::jsonb WHERE telegram_id = player;
  PERFORM set_config('pelmeni.server_economy_write', '', true);
  result := public.economy_start_batch(player, gen_random_uuid(), 1);
  batch := result #>> '{operation,result,batchId}';
  IF result #>> '{operation,result,durationMs}' IS DISTINCT FROM '21600000' THEN
    RAISE EXCEPTION 'Wrong full kitchen duration: %', result;
  END IF;
  PERFORM set_config('pelmeni.server_economy_write', 'allowed', true);
  UPDATE public.player_state SET game_state = jsonb_set(jsonb_set(game_state,
    '{activeBatches,0,startedAt}', to_jsonb(current_ms - 21600001)), '{activeBatches,0,endsAt}', to_jsonb(current_ms - 1))
    || jsonb_build_object('startedAt', current_ms - 21600001, 'endsAt', current_ms - 1) WHERE telegram_id = player;
  PERFORM set_config('pelmeni.server_economy_write', '', true);
  result := public.economy_collect_batch_with_ticket_chance(player, receipt, batch);
  award := (result #>> '{operation,result,dumplings}')::integer;
  IF award IS NULL OR award NOT BETWEEN 15 AND 20 THEN
    RAISE EXCEPTION 'Wrong spoon payout: %', result;
  END IF;
  result := public._pelmeni_daily_task_policy('{"dailyTaskVariant":"classic","dailyTasks":{"collect-two":{"progress":2}}}', 'upgrade');
  IF result->>'progress' IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'Two collections did not unlock purchase alternative: %', result;
  END IF;
END
$test$;
ROLLBACK;
