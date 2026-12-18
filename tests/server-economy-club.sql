BEGIN;
SET LOCAL ROLE service_role;
DO $test$
DECLARE
  player bigint := 9223372036854770123;
  request uuid := gen_random_uuid();
  today date := (now() AT TIME ZONE 'UTC')::date;
  result jsonb;
  round_id uuid;
BEGIN
  PERFORM public.economy_create_profile(player);
  PERFORM public.economy_load_visit(player);
  IF (SELECT count(*) FROM public.club_goals(player)) <> 4 THEN RAISE EXCEPTION 'Goal chain'; END IF;
  IF public.economy_claim_club(player,gen_random_uuid(),'invite-1','1970-01-01')->>'ok' <> 'false' THEN RAISE EXCEPTION 'Premature invite'; END IF;
  round_id := (public.economy_start_arcade(player)->>'session_id')::uuid;
  UPDATE public.player_arcade_sessions SET started_at = now() - interval '35 seconds' WHERE session_id = round_id;
  PERFORM public.economy_finish_arcade(player,round_id,10);
  result := public.economy_claim_club(player,request,'daily-arcade',today);
  IF result #>> '{state,balance}' IS DISTINCT FROM '15' OR
    public.economy_claim_club(player,request,'daily-arcade',today)->'revision' IS DISTINCT FROM result->'revision' OR
    public.economy_claim_club(player,gen_random_uuid(),'daily-arcade',today)->>'ok' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'Club claim mismatch';
  END IF;
  IF EXISTS (SELECT FROM public.club_ranking(player,true) WHERE mine) THEN RAISE EXCEPTION 'Arcade counted as a batch'; END IF;
  PERFORM set_config('pelmeni.server_economy_write','allowed',true);
  UPDATE public.player_state SET game_state = jsonb_set(game_state,'{score}','70000') WHERE telegram_id = player;
  IF public.economy_claim_level(player,gen_random_uuid(),20)->>'ok' IS DISTINCT FROM 'true' OR
    public.economy_claim_level(player,gen_random_uuid(),21)->>'ok' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Level cap'; END IF;
END
$test$;
ROLLBACK;
