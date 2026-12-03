-- Synthetic new-account server initialization regression.
-- Run only on the disposable local/test database; the transaction rolls back.
BEGIN;
SET LOCAL ROLE service_role;

DO $test$
DECLARE
  v_id bigint := 9223372036854770191;
  v_result jsonb;
  v_again jsonb;
  v_visit jsonb;
  v_state jsonb;
  v_revision bigint;
BEGIN
  IF has_function_privilege('anon', 'public.economy_create_profile(bigint)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.economy_create_profile(bigint)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Untrusted application role can create a server profile';
  END IF;
  IF EXISTS (SELECT 1 FROM public.player_state WHERE telegram_id = v_id)
     OR EXISTS (SELECT 1 FROM public.player_economy_control WHERE telegram_id = v_id) THEN
    RAISE EXCEPTION 'New-profile fixture ID already exists';
  END IF;

  v_result := public.economy_create_profile(v_id);
  IF v_result ->> 'ok' IS DISTINCT FROM 'true'
     OR v_result ->> 'status' IS DISTINCT FROM 'created'
     OR v_result #>> '{state,balance}' IS DISTINCT FROM '0'
     OR v_result #>> '{state,schemaVersion}' IS DISTINCT FROM '6'
     OR jsonb_typeof(v_result #> '{state,dailyTasks}') IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'New profile did not receive the expected canonical state: %', v_result;
  END IF;
  IF public._pelmeni_state_shape_is_valid(v_result -> 'state') IS DISTINCT FROM TRUE
     OR public._pelmeni_is_first_visit(v_result -> 'state') IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'New profile state is not canonical/fresh';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.player_economy_control
    WHERE telegram_id = v_id AND server_mode AND state_schema_version = 6 AND revision = 0
  ) THEN
    RAISE EXCEPTION 'New profile was not enabled atomically';
  END IF;

  v_again := public.economy_create_profile(v_id);
  IF v_again ->> 'error' IS DISTINCT FROM 'profile_exists' THEN
    RAISE EXCEPTION 'Repeated creation did not fail closed: %', v_again;
  END IF;

  v_visit := public.economy_load_visit(v_id);
  IF v_visit ->> 'ok' IS DISTINCT FROM 'true'
     OR v_visit #>> '{state,balance}' IS DISTINCT FROM '0'
     OR v_visit #> '{state,achievements}' IS DISTINCT FROM '["first-visit"]'::jsonb THEN
    RAISE EXCEPTION 'First visit did not initialize without a payout: %', v_visit;
  END IF;
  v_state := v_visit -> 'state';
  v_revision := (v_visit ->> 'revision')::bigint;
  v_visit := public.economy_load_visit(v_id);
  IF v_visit -> 'state' IS DISTINCT FROM v_state
     OR (v_visit ->> 'revision')::bigint IS DISTINCT FROM v_revision THEN
    RAISE EXCEPTION 'Repeated first-day visit unexpectedly changed state or revision';
  END IF;

  RAISE NOTICE 'PASS: canonical new account, server mode, no automatic currency award, and idempotent visits';
END
$test$;

ROLLBACK;
