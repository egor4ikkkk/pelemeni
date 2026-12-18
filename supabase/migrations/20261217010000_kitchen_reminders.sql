CREATE TABLE public.cooking_alerts (
  telegram_id bigint PRIMARY KEY REFERENCES public.player_state(telegram_id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  last_sent bigint NOT NULL DEFAULT 0
);
ALTER TABLE public.cooking_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cooking_alerts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.cooking_alerts TO service_role;

CREATE FUNCTION public.reserve_cooking_alerts() RETURNS TABLE(recipient text)
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = pg_catalog, public AS $fn$
  WITH due AS (
    SELECT alerts.telegram_id, ready.latest FROM public.cooking_alerts alerts
    JOIN public.player_economy_control control USING (telegram_id)
    JOIN public.player_state player USING (telegram_id)
    CROSS JOIN LATERAL (
      SELECT max((batch->>'endsAt')::bigint) AS latest
      FROM jsonb_array_elements(player.game_state->'activeBatches') batch
      WHERE (batch->>'endsAt')::bigint BETWEEN extract(epoch FROM now() - interval '30 minutes')*1000 AND extract(epoch FROM now())*1000
    ) ready
    WHERE alerts.enabled AND control.server_mode AND ready.latest > alerts.last_sent
    ORDER BY ready.latest LIMIT 20 FOR UPDATE OF alerts SKIP LOCKED
  )
  UPDATE public.cooking_alerts alerts SET last_sent = due.latest FROM due
    WHERE alerts.telegram_id = due.telegram_id AND alerts.enabled AND due.latest > alerts.last_sent
    RETURNING alerts.telegram_id::text
$fn$;
REVOKE ALL ON FUNCTION public.reserve_cooking_alerts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_cooking_alerts() TO service_role;

CREATE VIEW public.kitchen_daily_metrics WITH (security_invoker = true) AS
  WITH events AS (
    SELECT (created_at AT TIME ZONE 'UTC')::date AS day, telegram_id, action AS source,
      coalesce((outcome->>'dumplings')::bigint,0) AS earned, coalesce((outcome->>'cost')::bigint,0) AS spent
    FROM public.player_economy_requests WHERE outcome->>'status' = 'applied'
    UNION ALL
    SELECT (claimed_at AT TIME ZONE 'UTC')::date, telegram_id, 'arcade', reward, 0
    FROM public.player_arcade_sessions WHERE claimed_at IS NOT NULL
  ) SELECT day, source, count(DISTINCT telegram_id) AS players, count(*) AS operations,
    sum(earned) AS earned, sum(spent) AS spent, round(avg(earned),2) AS mean_reward
  FROM events GROUP BY day, source;
REVOKE ALL ON public.kitchen_daily_metrics FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.kitchen_daily_metrics TO service_role;
NOTIFY pgrst, 'reload schema';
