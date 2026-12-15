CREATE TABLE public.player_task_ticket_awards (
  telegram_id bigint NOT NULL REFERENCES public.player_state(telegram_id) ON DELETE RESTRICT,
  claim_date date NOT NULL,
  tickets integer NOT NULL CHECK (tickets = 1),
  PRIMARY KEY (telegram_id, claim_date)
);
ALTER TABLE public.player_task_ticket_awards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.player_task_ticket_awards FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.player_task_ticket_awards TO service_role;

CREATE INDEX player_batch_receipts_by_date ON public.player_economy_requests (telegram_id, created_at DESC)
  WHERE action = 'collect_batch' AND outcome ->> 'status' = 'applied' AND outcome ? 'tickets';

CREATE OR REPLACE FUNCTION public.economy_get_ticket_balance(p_telegram_id bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
  SELECT jsonb_build_object('balance', COALESCE(sum(wallet.tickets), 0)::integer)
  FROM (
    SELECT tickets FROM public.player_daily_ticket_claims WHERE telegram_id = p_telegram_id
    UNION ALL
    SELECT tickets FROM public.player_batch_ticket_awards WHERE telegram_id = p_telegram_id
    UNION ALL
    SELECT tickets FROM public.player_task_ticket_awards WHERE telegram_id = p_telegram_id
  ) AS wallet
$fn$;

CREATE OR REPLACE FUNCTION public.economy_claim_streak_with_tickets(p_telegram_id bigint, p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_response jsonb;
  v_date date;
  v_streak integer;
  v_award integer;
  v_balance integer;
BEGIN
  v_response := public.economy_claim_streak(p_telegram_id, p_request_id);
  IF v_response #>> '{operation,status}' = 'applied' THEN
    v_date := (v_response #>> '{operation,result,claimDate}')::date;
    v_streak := COALESCE((v_response #>> '{state,streakCurrent}')::integer, 1);
    v_award := LEAST(5, 1 + floor(v_streak::numeric / 10)::integer);
    INSERT INTO public.player_daily_ticket_claims(telegram_id, claim_date, tickets)
    VALUES (p_telegram_id, v_date, v_award)
    ON CONFLICT (telegram_id, claim_date) DO NOTHING;
    SELECT tickets INTO v_award FROM public.player_daily_ticket_claims
      WHERE telegram_id = p_telegram_id AND claim_date = v_date;
    v_balance := (public.economy_get_ticket_balance(p_telegram_id) ->> 'balance')::integer;
    v_response := jsonb_set(v_response, '{operation,result,tickets}', to_jsonb(v_award), true);
    v_response := jsonb_set(v_response, '{ticket_balance}', to_jsonb(v_balance), true);
  END IF;
  RETURN v_response;
END
$fn$;

CREATE OR REPLACE FUNCTION public.economy_collect_batch_with_ticket_chance(
  p_telegram_id bigint,
  p_request_id uuid,
  p_batch_id text
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_response jsonb;
  v_result jsonb;
  v_award integer;
  v_balance integer;
BEGIN
  IF current_user <> 'service_role' THEN
    RAISE EXCEPTION 'Collect is restricted to the trusted server role' USING ERRCODE = '42501';
  END IF;

  v_response := public.economy_collect_batch_with_referral(p_telegram_id, p_request_id, p_batch_id);
  IF v_response #>> '{operation,status}' IS DISTINCT FROM 'applied' THEN
    RETURN v_response;
  END IF;

  v_result := v_response #> '{operation,result}';
  IF v_result ? 'tickets' THEN
    v_award := (v_result ->> 'tickets')::integer;
    IF v_award NOT IN (0, 1) THEN
      RAISE EXCEPTION 'Invalid saved batch ticket reward' USING ERRCODE = '55000';
    END IF;
    IF v_award = 1 AND NOT EXISTS (
      SELECT 1 FROM public.player_batch_ticket_awards
      WHERE telegram_id = p_telegram_id AND batch_id = p_batch_id
    ) THEN
      RAISE EXCEPTION 'Batch ticket receipt does not match its wallet award' USING ERRCODE = '55000';
    END IF;
  ELSE
    v_award := CASE WHEN random() < 0.1 OR (
      SELECT count(*) = 9 AND bool_and(recent.tickets = '0') FROM (
        SELECT outcome ->> 'tickets' AS tickets FROM public.player_economy_requests
        WHERE telegram_id = p_telegram_id AND action = 'collect_batch'
          AND outcome ->> 'status' = 'applied' AND outcome ? 'tickets'
        ORDER BY created_at DESC LIMIT 9
      ) AS recent
    ) THEN 1 ELSE 0 END;
    IF v_award = 1 THEN
      INSERT INTO public.player_batch_ticket_awards(telegram_id, batch_id, tickets)
      VALUES (p_telegram_id, p_batch_id, 1)
      ON CONFLICT (telegram_id, batch_id) DO NOTHING;
    END IF;
    v_result := v_result || jsonb_build_object('tickets', v_award);
    UPDATE public.player_economy_requests
      SET outcome = v_result
      WHERE telegram_id = p_telegram_id AND request_id = p_request_id
        AND action = 'collect_batch';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Collect idempotency receipt is missing' USING ERRCODE = '55000';
    END IF;
  END IF;

  v_balance := (public.economy_get_ticket_balance(p_telegram_id) ->> 'balance')::integer;
  v_response := jsonb_set(v_response, '{operation,result}', v_result, true);
  v_response := jsonb_set(v_response, '{ticket_balance}', to_jsonb(v_balance), true);
  RETURN v_response;
END
$fn$;

REVOKE ALL ON FUNCTION public.economy_get_ticket_balance(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.economy_claim_streak_with_tickets(bigint, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.economy_collect_batch_with_ticket_chance(bigint, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.economy_get_ticket_balance(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.economy_claim_streak_with_tickets(bigint, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.economy_collect_batch_with_ticket_chance(bigint, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.economy_claim_task(p_telegram_id bigint, p_request_id uuid, p_task_id text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_response jsonb;
  v_tasks jsonb;
  v_award integer := 0;
  v_retry boolean;
BEGIN
  PERFORM 1 FROM public.player_state WHERE telegram_id = p_telegram_id FOR UPDATE;
  SELECT EXISTS (SELECT 1 FROM public.player_economy_requests
    WHERE telegram_id = p_telegram_id AND request_id = p_request_id) INTO v_retry;
  v_response := public._pelmeni_apply_economy_command(p_telegram_id, p_request_id, 'claim_task', jsonb_build_object('taskId', p_task_id));
  IF v_response #>> '{operation,status}' IS DISTINCT FROM 'applied' THEN
    RETURN v_response;
  END IF;
  IF NOT v_retry THEN
    v_tasks := v_response #> '{state,dailyTasks}';
    IF v_tasks @> '{"cook":{"claimed":true},"collect":{"claimed":true},"collect-dumplings":{"claimed":true},"upgrade":{"claimed":true}}'::jsonb
      AND (v_tasks @> '{"two-pots":{"claimed":true}}'::jsonb OR (
        NOT ((v_response #> '{state,equipped}') ? 'second-pot')
        AND COALESCE((v_tasks #>> '{two-pots,progress}')::integer, 0) = 0
      )) THEN
      INSERT INTO public.player_task_ticket_awards(telegram_id, claim_date, tickets)
      VALUES (p_telegram_id, (v_response #>> '{state,dailyDate}')::date, 1)
      ON CONFLICT DO NOTHING;
      GET DIAGNOSTICS v_award = ROW_COUNT;
    END IF;
    v_response := jsonb_set(v_response, '{operation,result,tickets}', to_jsonb(v_award));
    UPDATE public.player_economy_requests SET outcome = v_response #> '{operation,result}'
      WHERE telegram_id = p_telegram_id AND request_id = p_request_id AND action = 'claim_task';
  END IF;
  RETURN jsonb_set(v_response, '{ticket_balance}', public.economy_get_ticket_balance(p_telegram_id) -> 'balance');
END
$fn$;

NOTIFY pgrst, 'reload schema';
