DO $migration$
DECLARE
  definition text;
  updated text;
  signature regprocedure;
BEGIN
  FOREACH signature IN ARRAY ARRAY['public._pelmeni_state_shape_is_valid(jsonb)'::regprocedure,
    'public._pelmeni_apply_economy_command(bigint,uuid,text,jsonb)'::regprocedure] LOOP
    definition := pg_get_functiondef(signature);
    updated := replace(definition, '^([2-9]|10)$', '^([2-9]|1[0-9]|20)$');
    IF definition = updated THEN RAISE EXCEPTION 'Unexpected level policy: %', signature; END IF;
    IF signature = 'public._pelmeni_apply_economy_command(bigint,uuid,text,jsonb)'::regprocedure THEN
      definition := updated;
      updated := replace(definition, '5500,7500,10000]', '5500,7500,10000,13000,16500,20500,25000,30000,36000,43000,51000,60000,70000]');
      IF definition = updated THEN RAISE EXCEPTION 'Unexpected level thresholds'; END IF;
    END IF;
    EXECUTE updated;
  END LOOP;
END
$migration$;

CREATE TABLE public.club_rewards (
  telegram_id bigint NOT NULL REFERENCES public.player_state(telegram_id),
  goal_id text NOT NULL,
  period date NOT NULL,
  reward integer NOT NULL CHECK (reward > 0),
  PRIMARY KEY (telegram_id, goal_id, period)
);
ALTER TABLE public.club_rewards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.club_rewards FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.club_rewards TO service_role;
CREATE INDEX club_batches ON public.player_economy_requests (created_at, telegram_id)
  WHERE action = 'collect_batch' AND outcome->>'status' = 'applied';
CREATE INDEX club_rounds ON public.player_arcade_sessions (telegram_id, claimed_at) WHERE claimed_at IS NOT NULL;

CREATE FUNCTION public.club_goals(p_telegram_id bigint)
RETURNS TABLE(goal_id text, period date, progress bigint, target integer, reward integer)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public AS $fn$
  WITH periods AS (
    SELECT (now() AT TIME ZONE 'UTC')::date AS today, date_trunc('week', now() AT TIME ZONE 'UTC')::date AS monday
  ), rounds AS (
    SELECT count(*) AS weekly, count(*) FILTER (WHERE claimed_at >= today::timestamp AT TIME ZONE 'UTC') AS daily
    FROM public.player_arcade_sessions CROSS JOIN periods
    WHERE telegram_id = p_telegram_id AND claimed_at >= monday::timestamp AT TIME ZONE 'UTC'
  ), invites AS (
    SELECT count(*) AS completed FROM public.referrals WHERE inviter_user_id = p_telegram_id AND status = 'rewarded'
  ), goals AS (
    SELECT 'daily-arcade'::text AS code, today AS since, daily AS amount, 1 AS needed, 5 AS prize FROM periods, rounds
    UNION ALL SELECT 'weekly-arcade', monday, weekly, 15, 30 FROM periods, rounds
    UNION ALL SELECT 'weekly-kitchen', monday, (SELECT count(*) FROM public.player_economy_requests
      WHERE telegram_id = p_telegram_id AND action = 'collect_batch' AND outcome->>'status' = 'applied'
      AND created_at >= monday::timestamp AT TIME ZONE 'UTC'), 10, 50 FROM periods
    UNION ALL SELECT 'invite-' || step, date '1970-01-01', completed, step, prize
      FROM invites CROSS JOIN (VALUES (1,25),(3,75),(5,150),(10,300)) AS milestones(step,prize)
  ), available AS (
    SELECT * FROM goals WHERE NOT EXISTS (SELECT 1 FROM public.club_rewards
      WHERE telegram_id = p_telegram_id AND goal_id = code AND period = since)
  )
  SELECT * FROM available WHERE code NOT LIKE 'invite-%' OR needed = (SELECT min(needed) FROM available WHERE code LIKE 'invite-%')
  ORDER BY code
$fn$;

CREATE FUNCTION public.economy_claim_club(p_telegram_id bigint, p_request_id uuid, p_goal text, p_period date)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = pg_catalog, public AS $fn$
DECLARE
  snapshot jsonb;
  version bigint;
  args jsonb := jsonb_build_object('goal', p_goal, 'period', p_period);
  receipt public.player_economy_requests%ROWTYPE;
  prize integer;
  result jsonb;
BEGIN
  SELECT game_state INTO snapshot FROM public.player_state WHERE telegram_id = p_telegram_id FOR UPDATE;
  SELECT revision INTO version FROM public.player_economy_control WHERE telegram_id = p_telegram_id
    AND server_mode AND state_schema_version = 6 FOR UPDATE;
  IF NOT FOUND OR NOT public._pelmeni_state_shape_is_valid(snapshot) THEN
    RETURN jsonb_build_object('ok',false,'error','profile_not_enabled');
  END IF;
  SELECT * INTO receipt FROM public.player_economy_requests WHERE telegram_id = p_telegram_id AND request_id = p_request_id;
  IF FOUND THEN
    IF receipt.action <> 'claim_club' OR receipt.request_args <> args THEN
      RETURN jsonb_build_object('ok',false,'error','idempotency_conflict');
    END IF;
    RETURN jsonb_build_object('ok',receipt.outcome->>'status' = 'applied','state',snapshot,'revision',version,
      'operation',jsonb_build_object('requestId',p_request_id,'status',receipt.outcome->>'status','result',receipt.outcome));
  END IF;
  SELECT reward INTO prize FROM public.club_goals(p_telegram_id)
    WHERE goal_id = p_goal AND period = p_period AND progress >= target;
  IF prize IS NULL THEN
    result := jsonb_build_object('status','rejected','error','goal_unavailable');
  ELSE
    INSERT INTO public.club_rewards VALUES (p_telegram_id,p_goal,p_period,prize);
    snapshot := public._pelmeni_refresh_achievements(public._pelmeni_add_dumplings(snapshot,prize,true));
    PERFORM set_config('pelmeni.server_economy_write','allowed',true);
    UPDATE public.player_state SET game_state = snapshot, updated_at = now() WHERE telegram_id = p_telegram_id;
    PERFORM set_config('pelmeni.server_economy_write','',true);
    UPDATE public.player_economy_control SET revision = revision + 1, updated_at = now()
      WHERE telegram_id = p_telegram_id RETURNING revision INTO version;
    result := jsonb_build_object('status','applied','dumplings',prize);
  END IF;
  RETURN public._pelmeni_finish_request(p_telegram_id,p_request_id,'claim_club',args,version,snapshot,result);
END
$fn$;

CREATE FUNCTION public.club_ranking(p_telegram_id bigint, p_weekly boolean)
RETURNS TABLE(standing bigint, batches bigint, mine boolean)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public AS $fn$
  WITH totals AS (
    SELECT telegram_id, count(*) AS collected FROM public.player_economy_requests
    WHERE action = 'collect_batch' AND outcome->>'status' = 'applied'
      AND (NOT p_weekly OR created_at >= date_trunc('week',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
    GROUP BY telegram_id
  ), ranked AS (
    SELECT row_number() OVER (ORDER BY collected DESC, telegram_id) AS place, collected, telegram_id = p_telegram_id AS own FROM totals
  ) SELECT * FROM ranked WHERE place <= 100 OR own ORDER BY place
$fn$;
REVOKE ALL ON FUNCTION public.club_goals(bigint), public.economy_claim_club(bigint,uuid,text,date), public.club_ranking(bigint,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.club_goals(bigint), public.economy_claim_club(bigint,uuid,text,date), public.club_ranking(bigint,boolean) TO service_role;
NOTIFY pgrst, 'reload schema';
