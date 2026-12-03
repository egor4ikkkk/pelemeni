-- Referral system for server-managed profiles. Additive only: existing
-- player_state rows and legacy referralCode values are not rewritten.

CREATE TABLE public.referral_codes (
  user_id bigint PRIMARY KEY REFERENCES public.player_state(telegram_id) ON DELETE RESTRICT,
  referral_code text NOT NULL UNIQUE
    CHECK (referral_code ~ '^PC-[0-9A-F]{32}$'),
  CONSTRAINT referral_codes_owner_code_unique UNIQUE (user_id, referral_code),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE public.referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inviter_user_id bigint NOT NULL REFERENCES public.player_state(telegram_id) ON DELETE RESTRICT,
  invited_user_id bigint NOT NULL UNIQUE REFERENCES public.player_state(telegram_id) ON DELETE RESTRICT,
  referral_code text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'rewarded', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  qualified_at timestamptz,
  rewarded_at timestamptz,
  qualifying_batch_id text,
  CONSTRAINT referrals_no_self CHECK (inviter_user_id <> invited_user_id),
  CONSTRAINT referrals_inviter_code_fk FOREIGN KEY (inviter_user_id, referral_code)
    REFERENCES public.referral_codes(user_id, referral_code) ON DELETE RESTRICT,
  CONSTRAINT referrals_id_inviter_unique UNIQUE (id, inviter_user_id),
  CONSTRAINT referrals_id_invited_unique UNIQUE (id, invited_user_id),
  CONSTRAINT referrals_reward_shape CHECK (
    (status = 'pending' AND qualified_at IS NULL AND rewarded_at IS NULL AND qualifying_batch_id IS NULL)
    OR (status = 'rewarded' AND qualified_at IS NOT NULL AND rewarded_at IS NOT NULL AND qualifying_batch_id IS NOT NULL)
    OR status = 'rejected'
  )
);

CREATE INDEX referrals_inviter_recent_idx
  ON public.referrals(inviter_user_id, created_at DESC)
  WHERE status IN ('pending', 'rewarded');

CREATE TABLE public.referral_reward_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_id uuid NOT NULL,
  beneficiary_user_id bigint NOT NULL REFERENCES public.player_state(telegram_id) ON DELETE RESTRICT,
  inviter_user_id bigint NOT NULL,
  invited_user_id bigint NOT NULL,
  reward_type text NOT NULL CHECK (reward_type IN ('inviter', 'invited')),
  amount integer NOT NULL DEFAULT 50 CHECK (amount = 50),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT referral_ledger_inviter_fk FOREIGN KEY (referral_id, inviter_user_id)
    REFERENCES public.referrals(id, inviter_user_id) ON DELETE RESTRICT,
  CONSTRAINT referral_ledger_invited_fk FOREIGN KEY (referral_id, invited_user_id)
    REFERENCES public.referrals(id, invited_user_id) ON DELETE RESTRICT,
  CONSTRAINT referral_ledger_beneficiary_matches_type CHECK (
    (reward_type = 'inviter' AND beneficiary_user_id = inviter_user_id)
    OR (reward_type = 'invited' AND beneficiary_user_id = invited_user_id)
  ),
  UNIQUE (referral_id, reward_type)
);

CREATE INDEX referral_reward_ledger_beneficiary_idx
  ON public.referral_reward_ledger(beneficiary_user_id, reward_type);

ALTER TABLE public.referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_reward_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.referral_codes, public.referrals, public.referral_reward_ledger FROM PUBLIC;

DO $referral_table_grants$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.referral_codes, public.referrals, public.referral_reward_ledger FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.referral_codes, public.referrals, public.referral_reward_ledger FROM authenticated;
  END IF;
  GRANT SELECT, INSERT ON public.referral_codes TO service_role;
  GRANT SELECT, INSERT, UPDATE ON public.referrals TO service_role;
  GRANT SELECT, INSERT ON public.referral_reward_ledger TO service_role;
  GRANT UPDATE ON public.player_economy_requests TO service_role;
END
$referral_table_grants$;

CREATE OR REPLACE FUNCTION public._pelmeni_guard_referral_update()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  IF TG_TABLE_NAME = 'referral_reward_ledger' THEN
    RAISE EXCEPTION 'Referral reward ledger is immutable' USING ERRCODE = '55000';
  END IF;
  IF OLD.inviter_user_id IS DISTINCT FROM NEW.inviter_user_id
     OR OLD.invited_user_id IS DISTINCT FROM NEW.invited_user_id
     OR OLD.referral_code IS DISTINCT FROM NEW.referral_code
     OR OLD.id IS DISTINCT FROM NEW.id
     OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'Referral ownership is immutable' USING ERRCODE = '55000';
  END IF;
  IF OLD.status <> 'pending' OR NEW.status NOT IN ('rewarded', 'rejected') THEN
    RAISE EXCEPTION 'Invalid referral status transition' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$fn$;

CREATE TRIGGER referral_reward_ledger_immutable
BEFORE UPDATE OR DELETE ON public.referral_reward_ledger
FOR EACH ROW EXECUTE FUNCTION public._pelmeni_guard_referral_update();

CREATE TRIGGER referrals_transition_guard
BEFORE UPDATE ON public.referrals
FOR EACH ROW EXECUTE FUNCTION public._pelmeni_guard_referral_update();

CREATE OR REPLACE FUNCTION public.economy_initialize_referred_profile(
  p_telegram_id bigint,
  p_referral_code text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_inviter_id bigint;
  v_inviter_active boolean;
  v_created jsonb;
  v_referral_status text := 'none';
BEGIN
  IF current_user <> 'service_role' THEN
    RAISE EXCEPTION 'Profile initialization is restricted to the trusted server role' USING ERRCODE = '42501';
  END IF;
  IF p_telegram_id IS NULL OR p_telegram_id <= 0 THEN
    RAISE EXCEPTION 'Invalid Telegram profile id' USING ERRCODE = '22023';
  END IF;

  -- A referral code is only meaningful during first profile creation. Old
  -- accounts are never attached retroactively, even if opened through a link.
  IF p_referral_code IS NOT NULL THEN
    IF p_referral_code !~ '^PC-[0-9A-F]{32}$' THEN
      v_referral_status := 'invalid_code';
    ELSE
      SELECT user_id INTO v_inviter_id
      FROM public.referral_codes WHERE referral_code = p_referral_code;
      IF NOT FOUND THEN
        v_referral_status := 'invalid_code';
      ELSIF v_inviter_id = p_telegram_id THEN
        v_inviter_id := NULL;
        v_referral_status := 'self_referral';
      ELSE
        SELECT server_mode INTO v_inviter_active
        FROM public.player_economy_control WHERE telegram_id = v_inviter_id;
        IF v_inviter_active IS DISTINCT FROM true THEN
          v_inviter_id := NULL;
          v_referral_status := 'inviter_not_eligible';
        ELSE
          v_referral_status := 'pending';
        END IF;
      END IF;
    END IF;
  END IF;

  v_created := public.economy_create_profile(p_telegram_id);
  IF v_created ->> 'error' = 'profile_exists' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'profile_exists',
      'referralStatus', CASE WHEN v_referral_status = 'self_referral'
        THEN 'self_referral' ELSE 'not_registered' END);
  END IF;
  IF v_created ->> 'ok' IS DISTINCT FROM 'true' THEN
    RETURN v_created;
  END IF;

  IF v_referral_status = 'pending' AND v_inviter_id IS NOT NULL THEN
    INSERT INTO public.referrals(inviter_user_id, invited_user_id, referral_code)
    VALUES (v_inviter_id, p_telegram_id, p_referral_code);
  END IF;

  RETURN v_created || jsonb_build_object('referralStatus', v_referral_status);
END
$fn$;

CREATE OR REPLACE FUNCTION public.economy_referral_info(
  p_telegram_id bigint,
  p_create_code boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_server_mode boolean;
  v_code text;
  v_total bigint;
  v_pending bigint;
  v_rewarded bigint;
  v_rewards bigint;
  v_invited_status text;
  v_invites jsonb;
  v_attempt integer;
BEGIN
  IF current_user <> 'service_role' THEN
    RAISE EXCEPTION 'Referral info is restricted to the trusted server role' USING ERRCODE = '42501';
  END IF;
  IF p_telegram_id IS NULL OR p_telegram_id <= 0 THEN
    RAISE EXCEPTION 'Invalid Telegram profile id' USING ERRCODE = '22023';
  END IF;
  SELECT server_mode INTO v_server_mode
  FROM public.player_economy_control WHERE telegram_id = p_telegram_id;
  IF v_server_mode IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('ok', false, 'error', 'profile_not_enabled');
  END IF;

  SELECT referral_code INTO v_code FROM public.referral_codes WHERE user_id = p_telegram_id;
  IF v_code IS NULL AND p_create_code THEN
    FOR v_attempt IN 1..5 LOOP
      INSERT INTO public.referral_codes(user_id, referral_code)
      VALUES (p_telegram_id, 'PC-' || upper(replace(gen_random_uuid()::text, '-', '')))
      ON CONFLICT DO NOTHING;
      SELECT referral_code INTO v_code FROM public.referral_codes WHERE user_id = p_telegram_id;
      EXIT WHEN v_code IS NOT NULL;
    END LOOP;
    IF v_code IS NULL THEN
      RAISE EXCEPTION 'Could not allocate a unique referral code after bounded retries'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  SELECT count(*) FILTER (WHERE status IN ('pending', 'rewarded')),
         count(*) FILTER (WHERE status = 'pending'),
         count(*) FILTER (WHERE status = 'rewarded')
    INTO v_total, v_pending, v_rewarded
  FROM public.referrals WHERE inviter_user_id = p_telegram_id;

  SELECT COALESCE(sum(amount), 0) INTO v_rewards
  FROM public.referral_reward_ledger
  WHERE beneficiary_user_id = p_telegram_id AND reward_type = 'inviter';

  SELECT status INTO v_invited_status
  FROM public.referrals WHERE invited_user_id = p_telegram_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('status', status, 'created_at', created_at)
                            ORDER BY created_at DESC), '[]'::jsonb)
    INTO v_invites
  FROM (
    SELECT status, created_at FROM public.referrals
    WHERE inviter_user_id = p_telegram_id AND status IN ('pending', 'rewarded')
    ORDER BY created_at DESC LIMIT 20
  ) recent;

  RETURN jsonb_build_object('ok', true, 'referral_code', v_code,
    'total_invited', v_total, 'pending_invited', v_pending,
    'rewarded_invited', v_rewarded, 'total_referral_rewards', v_rewards,
    'invited_status', v_invited_status, 'invites', v_invites);
END
$fn$;

CREATE OR REPLACE FUNCTION public.economy_collect_batch_with_referral(
  p_telegram_id bigint,
  p_request_id uuid,
  p_batch_id text
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_inviter_id bigint;
  v_locked_id bigint;
  v_response jsonb;
  v_referral public.referrals%ROWTYPE;
  v_inviter_state jsonb;
  v_invited_state jsonb;
  v_inviter_revision bigint;
  v_invited_revision bigint;
  v_inviter_mode boolean;
  v_invited_mode boolean;
  v_now timestamptz;
  v_result jsonb;
BEGIN
  IF current_user <> 'service_role' THEN
    RAISE EXCEPTION 'Collect is restricted to the trusted server role' USING ERRCODE = '42501';
  END IF;

  -- Acquire both profiles in one stable order before the existing Collect RPC
  -- takes its locks. Competing referrals therefore share an order and do not
  -- introduce cross-player lock inversions.
  SELECT inviter_user_id INTO v_inviter_id
  FROM public.referrals
  WHERE invited_user_id = p_telegram_id AND status = 'pending';
  IF FOUND THEN
    FOR v_locked_id IN
      SELECT telegram_id FROM public.player_state
      WHERE telegram_id IN (p_telegram_id, v_inviter_id)
      ORDER BY telegram_id FOR UPDATE
    LOOP NULL; END LOOP;
    FOR v_locked_id IN
      SELECT telegram_id FROM public.player_economy_control
      WHERE telegram_id IN (p_telegram_id, v_inviter_id)
      ORDER BY telegram_id FOR UPDATE
    LOOP NULL; END LOOP;
  END IF;

  v_response := public.economy_collect_batch(p_telegram_id, p_request_id, p_batch_id);
  IF v_response -> 'operation' ->> 'status' IS DISTINCT FROM 'applied' THEN
    RETURN v_response;
  END IF;

  SELECT * INTO v_referral FROM public.referrals
  WHERE invited_user_id = p_telegram_id FOR UPDATE;
  IF NOT FOUND OR v_referral.status <> 'pending' THEN
    RETURN v_response;
  END IF;
  IF v_referral.inviter_user_id IS DISTINCT FROM v_inviter_id THEN
    RAISE EXCEPTION 'Referral changed during Collect' USING ERRCODE = '40001';
  END IF;

  SELECT game_state INTO v_inviter_state
  FROM public.player_state WHERE telegram_id = v_referral.inviter_user_id;
  SELECT revision, server_mode INTO v_inviter_revision, v_inviter_mode
  FROM public.player_economy_control WHERE telegram_id = v_referral.inviter_user_id;
  IF v_inviter_state IS NULL OR v_inviter_mode IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Inviter server profile is unavailable' USING ERRCODE = '55000';
  END IF;

  v_invited_state := public._pelmeni_add_dumplings(v_response -> 'state', 50, true);
  v_invited_state := public._pelmeni_refresh_achievements(v_invited_state);
  v_inviter_state := public._pelmeni_add_dumplings(v_inviter_state, 50, true);
  v_inviter_state := public._pelmeni_refresh_achievements(v_inviter_state);
  v_now := clock_timestamp();

  PERFORM pg_catalog.set_config('pelmeni.server_economy_write', 'allowed', true);
  UPDATE public.player_state SET game_state = v_invited_state, updated_at = v_now
  WHERE telegram_id = p_telegram_id;
  UPDATE public.player_economy_control SET revision = revision + 1, updated_at = v_now
  WHERE telegram_id = p_telegram_id RETURNING revision, server_mode INTO v_invited_revision, v_invited_mode;
  IF v_invited_mode IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Invited server profile is unavailable' USING ERRCODE = '55000';
  END IF;

  UPDATE public.player_state SET game_state = v_inviter_state, updated_at = v_now
  WHERE telegram_id = v_referral.inviter_user_id;
  UPDATE public.player_economy_control SET revision = revision + 1, updated_at = v_now
  WHERE telegram_id = v_referral.inviter_user_id RETURNING revision, server_mode INTO v_inviter_revision, v_inviter_mode;
  IF v_inviter_mode IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Inviter server profile changed during Collect' USING ERRCODE = '55000';
  END IF;

  UPDATE public.referrals SET status = 'rewarded', qualified_at = v_now,
    rewarded_at = v_now, qualifying_batch_id = p_batch_id
  WHERE id = v_referral.id AND status = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referral qualification was already processed' USING ERRCODE = '40001';
  END IF;
  INSERT INTO public.referral_reward_ledger(
    referral_id, beneficiary_user_id, inviter_user_id, invited_user_id, reward_type, amount
  )
  VALUES (v_referral.id, v_referral.inviter_user_id, v_referral.inviter_user_id,
          v_referral.invited_user_id, 'inviter', 50),
         (v_referral.id, v_referral.invited_user_id, v_referral.inviter_user_id,
          v_referral.invited_user_id, 'invited', 50);

  v_result := (v_response -> 'operation' -> 'result') || jsonb_build_object(
    'referral', jsonb_build_object('status', 'rewarded', 'inviterReward', 50, 'invitedReward', 50));
  UPDATE public.player_economy_requests
  SET outcome = v_result
  WHERE telegram_id = p_telegram_id AND request_id = p_request_id
    AND action = 'collect_batch';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Collect idempotency receipt is missing' USING ERRCODE = '55000';
  END IF;

  v_response := jsonb_set(v_response, '{operation,result}', v_result, true);
  v_response := jsonb_set(v_response, '{state}', v_invited_state, true);
  v_response := jsonb_set(v_response, '{revision}', to_jsonb(v_invited_revision), true);
  RETURN v_response;
END
$fn$;

REVOKE ALL ON FUNCTION public._pelmeni_guard_referral_update() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.economy_initialize_referred_profile(bigint,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.economy_referral_info(bigint,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.economy_collect_batch_with_referral(bigint,uuid,text) FROM PUBLIC;

DO $referral_function_grants$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.economy_initialize_referred_profile(bigint,text) FROM anon;
    REVOKE ALL ON FUNCTION public.economy_referral_info(bigint,boolean) FROM anon;
    REVOKE ALL ON FUNCTION public.economy_collect_batch_with_referral(bigint,uuid,text) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.economy_initialize_referred_profile(bigint,text) FROM authenticated;
    REVOKE ALL ON FUNCTION public.economy_referral_info(bigint,boolean) FROM authenticated;
    REVOKE ALL ON FUNCTION public.economy_collect_batch_with_referral(bigint,uuid,text) FROM authenticated;
  END IF;
  GRANT EXECUTE ON FUNCTION public.economy_initialize_referred_profile(bigint,text) TO service_role;
  GRANT EXECUTE ON FUNCTION public.economy_referral_info(bigint,boolean) TO service_role;
  GRANT EXECUTE ON FUNCTION public.economy_collect_batch_with_referral(bigint,uuid,text) TO service_role;
END
$referral_function_grants$;
