BEGIN;
SET LOCAL ROLE service_role;
DO $test$
DECLARE
  player bigint := 9223372036854770186;
  receipt uuid := gen_random_uuid();
  result jsonb;
BEGIN
  PERFORM public.economy_create_profile(player);
  PERFORM public.economy_load_visit(player);
  PERFORM set_config('pelmeni.server_economy_write', 'allowed', true);
  UPDATE public.player_state SET game_state = jsonb_set(game_state, '{dailyTasks}',
    (game_state -> 'dailyTasks') || '{"cook":{"progress":2,"claimed":false},
      "collect":{"progress":2,"claimed":true},"collect-dumplings":{"progress":40,"claimed":true},
      "upgrade":{"progress":1,"claimed":true}}'::jsonb) WHERE telegram_id = player;
  result := public.economy_claim_task(player, receipt, 'cook');
  IF result #>> '{operation,result,tickets}' IS DISTINCT FROM '1'
    OR result ->> 'ticket_balance' IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'Missing daily bonus: %', result -> 'operation';
  END IF;
  IF public.economy_claim_task(player, receipt, 'cook') IS DISTINCT FROM result
    OR public.economy_get_ticket_balance(player) ->> 'balance' IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'Incorrect daily bonus replay';
  END IF;
END
$test$;
ROLLBACK;
