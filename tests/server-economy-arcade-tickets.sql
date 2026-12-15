BEGIN;
SET LOCAL ROLE service_role;
DO $test$
DECLARE
  player bigint := 9223372036854770187;
  round_id uuid;
  receipt uuid := gen_random_uuid();
  batch text;
  result jsonb;
  retry jsonb;
  award integer;
  current_ms bigint := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
BEGIN
  PERFORM public.economy_create_profile(player);
  PERFORM public.economy_load_visit(player);
  PERFORM set_config('pelmeni.server_economy_write', '', true);
  round_id := (public.economy_start_arcade(player)->>'session_id')::uuid;
  IF round_id IS NULL OR public.economy_start_arcade(player)->>'session_id' IS DISTINCT FROM round_id::text THEN
    RAISE EXCEPTION 'Duplicate round';
  END IF;
  IF public.economy_finish_arcade(player, round_id, 12)->>'error' IS DISTINCT FROM 'round_in_progress' THEN
    RAISE EXCEPTION 'Premature finish';
  END IF;
  UPDATE public.player_arcade_sessions SET started_at = now() - interval '35 seconds' WHERE session_id = round_id;
  result := public.economy_finish_arcade(player, round_id, 12);
  UPDATE public.player_arcade_sessions SET started_at = now() - interval '11 minutes' WHERE session_id = round_id;
  retry := public.economy_finish_arcade(player, round_id, 12);
  IF result->>'reward' IS DISTINCT FROM '12' OR result #>> '{state,balance}' IS DISTINCT FROM '12'
    OR retry->>'replayed' IS DISTINCT FROM 'true'
    OR result->'revision' IS DISTINCT FROM retry->'revision' OR result->'state' IS DISTINCT FROM retry->'state'
    OR public.economy_finish_arcade(player, round_id, 13)->>'ok' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'Incorrect reward replay: % %', result, retry;
  END IF;
  round_id := (public.economy_start_arcade(player)->>'session_id')::uuid;
  UPDATE public.player_arcade_sessions SET started_at = now() - interval '10 minutes' WHERE session_id = round_id;
  IF public.economy_finish_arcade(player, round_id, 1)->>'ok' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'Expired round accepted';
  END IF;
  IF public.economy_finish_arcade(player, round_id, 81)->>'error' IS DISTINCT FROM 'invalid_score' THEN
    RAISE EXCEPTION 'Invalid score accepted';
  END IF;
  result := public.economy_start_batch(player, gen_random_uuid(), 1);
  batch := result #>> '{operation,result,batchId}';
  PERFORM set_config('pelmeni.server_economy_write', 'allowed', true);
  UPDATE public.player_state SET game_state = jsonb_set(jsonb_set(game_state,
    '{activeBatches,0,startedAt}', to_jsonb(current_ms - 43200001)), '{activeBatches,0,endsAt}', to_jsonb(current_ms - 1))
    || jsonb_build_object('startedAt', current_ms - 43200001, 'endsAt', current_ms - 1) WHERE telegram_id = player;
  PERFORM set_config('pelmeni.server_economy_write', '', true);
  result := public.economy_collect_batch_with_ticket_chance(player, receipt, batch);
  retry := public.economy_collect_batch_with_ticket_chance(player, receipt, batch);
  award := (result #>> '{operation,result,tickets}')::integer;
  IF award IS NULL OR award NOT IN (0,1) OR result->>'ticket_balance' IS DISTINCT FROM award::text
    OR retry #>> '{operation,result,tickets}' IS DISTINCT FROM award::text
    OR retry->>'ticket_balance' IS DISTINCT FROM award::text OR retry->'revision' IS DISTINCT FROM result->'revision' THEN
    RAISE EXCEPTION 'Ticket replay mismatch: % %', result, retry;
  END IF;
END
$test$;
ROLLBACK;
