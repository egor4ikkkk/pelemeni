BEGIN;
SET LOCAL ROLE service_role;
DO $test$
DECLARE
  player bigint := 9223372036854770124;
BEGIN
  PERFORM public.economy_create_profile(player);
  PERFORM public.economy_load_visit(player);
  PERFORM public.economy_start_batch(player,gen_random_uuid(),1);
  PERFORM set_config('pelmeni.server_economy_write','allowed',true);
  UPDATE public.player_state SET game_state = jsonb_set(game_state,'{activeBatches,0,endsAt}',
    to_jsonb(floor(extract(epoch FROM now())*1000)::bigint - 1000)) WHERE telegram_id = player;
  IF EXISTS (SELECT FROM public.reserve_cooking_alerts() WHERE recipient = player::text) THEN RAISE EXCEPTION 'No consent'; END IF;
  INSERT INTO public.cooking_alerts(telegram_id,enabled) VALUES (player,true);
  IF NOT EXISTS (SELECT FROM public.reserve_cooking_alerts() WHERE recipient = player::text) THEN RAISE EXCEPTION 'Not reserved'; END IF;
  IF EXISTS (SELECT FROM public.reserve_cooking_alerts() WHERE recipient = player::text) THEN RAISE EXCEPTION 'Duplicate'; END IF;
  PERFORM 1 FROM public.kitchen_daily_metrics;
END
$test$;
ROLLBACK;
