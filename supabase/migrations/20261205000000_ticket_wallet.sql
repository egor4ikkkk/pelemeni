-- Separate, server-owned ticket wallet. Tickets do not alter the schema-6 game state.
CREATE TABLE public.player_daily_ticket_claims (
  telegram_id bigint NOT NULL REFERENCES public.player_state(telegram_id) ON DELETE RESTRICT,
  claim_date date NOT NULL,
  tickets integer NOT NULL CHECK (tickets > 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (telegram_id, claim_date)
);
ALTER TABLE public.player_daily_ticket_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.player_daily_ticket_claims FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.player_daily_ticket_claims TO service_role;

CREATE OR REPLACE FUNCTION public.economy_get_ticket_balance(p_telegram_id bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
  SELECT jsonb_build_object('balance', COALESCE(sum(tickets), 0)::integer)
  FROM public.player_daily_ticket_claims WHERE telegram_id = p_telegram_id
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
    v_award := 1 + floor(v_streak::numeric / 10)::integer;
    INSERT INTO public.player_daily_ticket_claims(telegram_id, claim_date, tickets)
    VALUES (p_telegram_id, v_date, v_award)
    ON CONFLICT (telegram_id, claim_date) DO NOTHING;
    SELECT tickets INTO v_award FROM public.player_daily_ticket_claims
      WHERE telegram_id = p_telegram_id AND claim_date = v_date;
    SELECT COALESCE(sum(tickets), 0)::integer INTO v_balance
      FROM public.player_daily_ticket_claims WHERE telegram_id = p_telegram_id;
    v_response := jsonb_set(v_response, '{operation,result,tickets}', to_jsonb(v_award), true);
    v_response := jsonb_set(v_response, '{ticket_balance}', to_jsonb(v_balance), true);
  END IF;
  RETURN v_response;
END
$fn$;

REVOKE ALL ON FUNCTION public.economy_get_ticket_balance(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.economy_claim_streak_with_tickets(bigint, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.economy_get_ticket_balance(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.economy_claim_streak_with_tickets(bigint, uuid) TO service_role;

-- Free testing arcade sessions: the server enforces the full play duration and
-- applies the dumpling reward to the canonical game state.
CREATE TABLE public.player_arcade_sessions (
  session_id uuid PRIMARY KEY,
  telegram_id bigint NOT NULL REFERENCES public.player_state(telegram_id) ON DELETE RESTRICT,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  claimed_at timestamptz,
  reward integer CHECK (reward IS NULL OR reward BETWEEN 0 AND 80)
);
ALTER TABLE public.player_arcade_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.player_arcade_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.player_arcade_sessions TO service_role;

CREATE OR REPLACE FUNCTION public.economy_start_arcade(p_telegram_id bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
DECLARE v_session uuid := gen_random_uuid();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.player_economy_control
    WHERE telegram_id = p_telegram_id AND server_mode AND state_schema_version = 6) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'profile_not_enabled');
  END IF;
  INSERT INTO public.player_arcade_sessions(session_id, telegram_id) VALUES (v_session, p_telegram_id);
  RETURN jsonb_build_object('ok', true, 'session_id', v_session);
END
$fn$;

CREATE OR REPLACE FUNCTION public.economy_finish_arcade(p_telegram_id bigint, p_session_id uuid, p_score integer)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
DECLARE v_state jsonb; v_game_state jsonb; v_revision bigint; v_claimed integer;
BEGIN
  IF p_score IS NULL OR p_score < 0 OR p_score > 80 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_score');
  END IF;
  SELECT game_state INTO v_game_state FROM public.player_state WHERE telegram_id = p_telegram_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'profile_not_found'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.player_economy_control
      WHERE telegram_id = p_telegram_id AND server_mode AND state_schema_version = 6) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'profile_not_enabled');
  END IF;
  UPDATE public.player_arcade_sessions SET claimed_at = clock_timestamp(), reward = p_score
    WHERE session_id = p_session_id AND telegram_id = p_telegram_id AND claimed_at IS NULL
      AND started_at <= clock_timestamp() - interval '30 seconds';
  GET DIAGNOSTICS v_claimed = ROW_COUNT;
  IF v_claimed <> 1 THEN
    SELECT reward INTO v_claimed FROM public.player_arcade_sessions
      WHERE session_id = p_session_id AND telegram_id = p_telegram_id AND claimed_at IS NOT NULL;
    IF v_claimed IS NULL OR v_claimed <> p_score THEN
      RETURN jsonb_build_object('ok', false, 'error', 'session_unavailable');
    END IF;
    SELECT game_state INTO v_game_state FROM public.player_state WHERE telegram_id = p_telegram_id;
    SELECT revision INTO v_revision FROM public.player_economy_control WHERE telegram_id = p_telegram_id;
    RETURN jsonb_build_object('ok', true, 'reward', v_claimed, 'state', v_game_state, 'revision', v_revision, 'replayed', true);
  END IF;
  v_state := v_game_state;
  v_state := jsonb_set(v_state, '{balance}', to_jsonb(COALESCE((v_state->>'balance')::integer,0) + p_score), true);
  v_state := jsonb_set(v_state, '{score}', to_jsonb(COALESCE((v_state->>'score')::integer,0) + p_score), true);
  v_state := jsonb_set(v_state, '{lifetimeDumplings}', to_jsonb(COALESCE((v_state->>'lifetimeDumplings')::integer,0) + p_score), true);
  v_state := public._pelmeni_refresh_achievements(v_state);
  UPDATE public.player_state SET game_state = v_state, updated_at = clock_timestamp() WHERE telegram_id = p_telegram_id;
  UPDATE public.player_economy_control SET revision = revision + 1, updated_at = clock_timestamp()
    WHERE telegram_id = p_telegram_id RETURNING revision INTO v_revision;
  RETURN jsonb_build_object('ok', true, 'reward', p_score, 'state', v_state, 'revision', v_revision);
END
$fn$;

REVOKE ALL ON FUNCTION public.economy_start_arcade(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.economy_finish_arcade(bigint, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.economy_start_arcade(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.economy_finish_arcade(bigint, uuid, integer) TO service_role;

NOTIFY pgrst, 'reload schema';
