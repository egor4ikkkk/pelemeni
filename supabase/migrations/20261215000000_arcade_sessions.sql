CREATE INDEX player_arcade_latest ON public.player_arcade_sessions (telegram_id, started_at DESC, session_id DESC);

CREATE OR REPLACE FUNCTION public.economy_start_arcade(p_telegram_id bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
DECLARE v_session uuid;
BEGIN
  PERFORM 1 FROM public.player_state WHERE telegram_id = p_telegram_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'profile_not_found'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.player_economy_control
    WHERE telegram_id = p_telegram_id AND server_mode AND state_schema_version = 6) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'profile_not_enabled');
  END IF;
  SELECT session_id INTO v_session FROM public.player_arcade_sessions
    WHERE telegram_id = p_telegram_id AND claimed_at IS NULL
      AND started_at > clock_timestamp() - interval '9 minutes'
      AND session_id = (SELECT latest.session_id FROM public.player_arcade_sessions latest
        WHERE latest.telegram_id = p_telegram_id ORDER BY latest.started_at DESC, latest.session_id DESC LIMIT 1)
    ORDER BY started_at DESC, session_id DESC LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', true, 'session_id', v_session);
  END IF;
  v_session := gen_random_uuid();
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
  IF EXISTS (SELECT 1 FROM public.player_arcade_sessions
      WHERE telegram_id = p_telegram_id AND session_id = p_session_id AND claimed_at IS NULL
        AND started_at > clock_timestamp() - interval '30 seconds') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'round_in_progress');
  END IF;
  UPDATE public.player_arcade_sessions SET claimed_at = clock_timestamp(), reward = p_score
    WHERE session_id = p_session_id AND telegram_id = p_telegram_id AND claimed_at IS NULL
      AND started_at > clock_timestamp() - interval '10 minutes'
      AND session_id = (SELECT latest.session_id FROM public.player_arcade_sessions latest
        WHERE latest.telegram_id = p_telegram_id ORDER BY latest.started_at DESC, latest.session_id DESC LIMIT 1);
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
  PERFORM pg_catalog.set_config('pelmeni.server_economy_write', 'allowed', true);
  UPDATE public.player_state SET game_state = v_state, updated_at = clock_timestamp() WHERE telegram_id = p_telegram_id;
  PERFORM pg_catalog.set_config('pelmeni.server_economy_write', '', true);
  UPDATE public.player_economy_control SET revision = revision + 1, updated_at = clock_timestamp()
    WHERE telegram_id = p_telegram_id RETURNING revision INTO v_revision;
  RETURN jsonb_build_object('ok', true, 'reward', p_score, 'state', v_state, 'revision', v_revision);
END
$fn$;
