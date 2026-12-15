CREATE OR REPLACE FUNCTION public._pelmeni_daily_task_policy(p_state jsonb, p_task_id text)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $fn$
DECLARE
  v_variant text := p_state ->> 'dailyTaskVariant';
  v_progress bigint;
  v_goal bigint;
  v_cook_text text;
  v_collect_text text;
  v_internal_text text;
  v_claimed boolean;
  v_reward bigint;
BEGIN
  v_goal := CASE
    WHEN p_task_id = 'cook' AND v_variant = 'batch-focus' THEN 2
    WHEN p_task_id = 'collect-dumplings' AND v_variant = 'kitchen-rhythm' THEN 2
    WHEN p_task_id = 'collect-dumplings' THEN 10
    WHEN p_task_id IN ('cook', 'collect', 'upgrade', 'two-pots') THEN 1
    ELSE NULL
  END;
  IF v_goal IS NULL OR COALESCE(v_variant NOT IN ('classic', 'batch-focus', 'kitchen-rhythm'), true) THEN
    RETURN NULL;
  END IF;

  IF p_task_id = 'collect' AND v_variant = 'kitchen-rhythm' THEN
    v_cook_text := COALESCE(p_state #>> '{dailyTasks,cook,progress}', '0');
    v_collect_text := COALESCE(p_state #>> '{dailyTasks,collect,progress}', '0');
    IF v_cook_text !~ '^(0|[1-9][0-9]*)$' OR length(v_cook_text) > 19
       OR v_collect_text !~ '^(0|[1-9][0-9]*)$' OR length(v_collect_text) > 19 THEN
      RETURN NULL;
    END IF;
    v_progress := LEAST(1000000, LEAST(v_cook_text::numeric, v_collect_text::numeric))::bigint;
  ELSIF p_task_id = 'collect-dumplings' AND v_variant = 'kitchen-rhythm' THEN
    v_internal_text := COALESCE(p_state #>> '{dailyTasks,collect-two,progress}', '0');
    IF v_internal_text !~ '^(0|[1-9][0-9]*)$' OR length(v_internal_text) > 19 THEN
      RETURN NULL;
    END IF;
    v_progress := LEAST(1000000, v_internal_text::numeric)::bigint;
  ELSE
    v_internal_text := COALESCE(p_state #>> ARRAY['dailyTasks', p_task_id, 'progress'], '0');
    IF v_internal_text !~ '^(0|[1-9][0-9]*)$' OR length(v_internal_text) > 19 THEN
      RETURN NULL;
    END IF;
    v_progress := LEAST(1000000, v_internal_text::numeric)::bigint;
  END IF;

  IF p_task_id = 'upgrade' THEN
    v_internal_text := COALESCE(p_state #>> '{dailyTasks,collect-two,progress}', '0');
    IF v_internal_text !~ '^(0|[1-9][0-9]*)$' OR length(v_internal_text) > 19 THEN
      RETURN NULL;
    END IF;
    IF v_internal_text::numeric >= 2 THEN
      v_progress := GREATEST(1, v_progress);
    END IF;
  END IF;
  v_claimed := COALESCE(
    p_state #> ARRAY['dailyTasks', p_task_id, 'claimed'] = 'true'::jsonb,
    false);
  v_reward := CASE p_task_id
    WHEN 'cook' THEN 10 WHEN 'collect' THEN 5 WHEN 'collect-dumplings' THEN 10
    WHEN 'upgrade' THEN 15 WHEN 'two-pots' THEN 5 ELSE NULL END;
  RETURN jsonb_build_object(
    'goal', v_goal,
    'progress', v_progress,
    'claimed', v_claimed,
    'reward', v_reward,
    'status', CASE WHEN v_claimed THEN 'task_already_claimed'
      WHEN v_progress < v_goal THEN 'task_not_complete' ELSE 'applied' END);
END
$fn$;

CREATE OR REPLACE FUNCTION public._pelmeni_apply_economy_command(
  p_telegram_id bigint,
  p_request_id uuid,
  p_action text,
  p_args jsonb
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_state jsonb;
  v_revision bigint;
  v_server_mode boolean;
  v_control_schema_version integer;
  v_old_action text;
  v_old_hash text;
  v_old_args jsonb;
  v_old_outcome jsonb;
  v_hash text;
  v_result jsonb;
  v_levels jsonb;
  v_equipped jsonb;
  v_owned jsonb;
  v_batches jsonb;
  v_batch jsonb;
  v_clean_batches jsonb;
  v_tasks jsonb;
  v_task jsonb;
  v_task_policy jsonb;
  v_task_id text;
  v_id text;
  v_base bigint;
  v_cost bigint;
  v_level integer;
  v_pot integer;
  v_duration_ms bigint;
  v_now_ms bigint;
  v_end_ms bigint;
  v_reward bigint;
  v_bonus bigint;
  v_threshold bigint;
  v_task_progress bigint;
  v_claims jsonb;
  v_pot_collections jsonb;
  v_primary jsonb;
  v_original_equipped jsonb;
  v_today date;
  v_expected_variant text;
  v_changed boolean := false;
BEGIN
  IF current_user <> 'service_role' THEN
    RAISE EXCEPTION 'Economy RPC is restricted to the trusted server role' USING ERRCODE = '42501';
  END IF;
  IF p_telegram_id IS NULL OR p_telegram_id <= 0 OR p_request_id IS NULL
     OR p_action IS NULL OR p_args IS NULL OR jsonb_typeof(p_args) <> 'object' THEN
    RAISE EXCEPTION 'Invalid economy RPC arguments' USING ERRCODE = '22023';
  END IF;

  SELECT game_state INTO v_state
  FROM public.player_state
  WHERE telegram_id = p_telegram_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'profile_not_found');
  END IF;
  IF v_state IS NULL OR jsonb_typeof(v_state) <> 'object' THEN
    RAISE EXCEPTION 'Canonical profile game_state is not a JSON object' USING ERRCODE = '22023';
  END IF;

  SELECT revision, server_mode, state_schema_version
    INTO v_revision, v_server_mode, v_control_schema_version
  FROM public.player_economy_control
  WHERE telegram_id = p_telegram_id
  FOR UPDATE;
  IF NOT FOUND OR NOT v_server_mode THEN
    RETURN jsonb_build_object('ok', false, 'error', 'profile_not_enabled');
  END IF;

  IF v_control_schema_version <> 6
     OR jsonb_typeof(v_state -> 'schemaVersion') IS DISTINCT FROM 'number'
     OR (v_state ->> 'schemaVersion') IS DISTINCT FROM v_control_schema_version::text THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unsupported_game_state_schema',
      'expectedGameStateSchemaVersion', 6, 'protocolVersion', 1);
  END IF;
  IF NOT public._pelmeni_state_shape_is_valid(v_state) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_game_state_shape',
      'protocolVersion', 1, 'gameStateSchemaVersion', 6);
  END IF;

  v_today := (clock_timestamp() AT TIME ZONE 'UTC')::date;
  v_expected_variant := public._pelmeni_daily_task_variant(v_today);

  v_hash := md5(jsonb_build_object('action', p_action, 'params', p_args)::text);
  SELECT action, request_hash, request_args, outcome
    INTO v_old_action, v_old_hash, v_old_args, v_old_outcome
  FROM public.player_economy_requests
  WHERE telegram_id = p_telegram_id AND request_id = p_request_id;
  IF FOUND THEN
    IF v_old_action <> p_action OR v_old_hash <> v_hash OR v_old_args <> p_args THEN
      RETURN jsonb_build_object('ok', false, 'error', 'idempotency_conflict', 'state', v_state, 'revision', v_revision,
        'protocolVersion', 1, 'gameStateSchemaVersion', v_state -> 'schemaVersion');
    END IF;
    RETURN jsonb_build_object(
      'ok', (v_old_outcome ->> 'status') = 'applied',
      'operation', jsonb_build_object('requestId', p_request_id, 'status', v_old_outcome ->> 'status', 'result', v_old_outcome),
      'state', v_state, 'revision', v_revision,
      'protocolVersion', 1, 'gameStateSchemaVersion', v_state -> 'schemaVersion'
    );
  END IF;

  IF (v_state ->> 'dailyDate') IS DISTINCT FROM v_today::text
     OR (v_state ->> 'taskDay') IS DISTINCT FROM v_today::text THEN
    RETURN jsonb_build_object('ok', false, 'error', 'daily_state_stale',
      'protocolVersion', 1, 'gameStateSchemaVersion', 6);
  END IF;
  IF (v_state ->> 'dailyTaskVariant') IS DISTINCT FROM v_expected_variant THEN
    RETURN jsonb_build_object('ok', false, 'error', 'daily_task_variant_stale',
      'protocolVersion', 1, 'gameStateSchemaVersion', 6);
  END IF;

  v_state := public._pelmeni_refresh_achievements(v_state);

  v_levels := COALESCE(v_state -> 'upgradeLevels', '{}'::jsonb);
  v_equipped := COALESCE(v_state -> 'equipped', '[]'::jsonb);
  v_owned := COALESCE(v_state -> 'upgrades', '[]'::jsonb);
  v_batches := COALESCE(v_state -> 'activeBatches', '[]'::jsonb);
  v_tasks := COALESCE(v_state -> 'dailyTasks', '{}'::jsonb);

  IF p_action = 'start_batch' THEN
    IF p_args ->> 'pot' IS NULL OR jsonb_typeof(p_args -> 'pot') <> 'number' OR (p_args ->> 'pot') !~ '^[12]$' THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'invalid_pot');
    ELSE
      v_pot := (p_args ->> 'pot')::integer;
      IF v_pot = 2 AND NOT (v_equipped ? 'second-pot') THEN
        v_result := jsonb_build_object('status', 'rejected', 'error', 'second_pot_not_equipped');
      ELSIF EXISTS (SELECT 1 FROM jsonb_array_elements(v_batches) AS x(value) WHERE (x.value ->> 'pot')::integer = v_pot) THEN
        v_result := jsonb_build_object('status', 'rejected', 'error', 'pot_already_cooking');
      ELSE
        v_level := LEAST(10, GREATEST(0, COALESCE((v_levels ->> 'good-stove')::integer, 0)));
        v_duration_ms := 43200000::bigint * (100 - LEAST(50, v_level * 4
          + CASE WHEN v_equipped ? 'blue-tile' THEN 5 ELSE 0 END
          + CASE WHEN v_equipped ? 'wooden-spoon' THEN 5 ELSE 0 END)) / 100;
        v_now_ms := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
        v_end_ms := v_now_ms + v_duration_ms;
        v_batch := jsonb_build_object('id', p_request_id::text, 'pot', v_pot,
          'startedAt', v_now_ms, 'endsAt', v_end_ms, 'durationMs', v_duration_ms);
        SELECT COALESCE(jsonb_agg(x.value ORDER BY (x.value ->> 'pot')::integer), '[]'::jsonb)
          INTO v_batches
        FROM jsonb_array_elements(v_batches || jsonb_build_array(v_batch)) AS x(value);
        v_state := jsonb_set(v_state, '{activeBatches}', v_batches, true);
        v_primary := NULL;
        SELECT x.value INTO v_primary FROM jsonb_array_elements(v_batches) AS x(value)
          ORDER BY CASE WHEN (x.value ->> 'pot')::integer = 1 THEN 0 ELSE 1 END LIMIT 1;
        v_state := jsonb_set(v_state, '{startedAt}', COALESCE(v_primary -> 'startedAt', 'null'::jsonb), true);
        v_state := jsonb_set(v_state, '{endsAt}', COALESCE(v_primary -> 'endsAt', 'null'::jsonb), true);
        v_state := jsonb_set(v_state, '{batchDurationMs}', COALESCE(v_primary -> 'durationMs', 'null'::jsonb), true);
        v_tasks := public._pelmeni_task_progress(v_tasks, 'cook', 1);
        v_state := jsonb_set(v_state, '{dailyTasks}', v_tasks, true);
        IF v_equipped ? 'second-pot' THEN
          v_state := jsonb_set(v_state, '{taskPotsUsed}',
            (SELECT COALESCE(jsonb_agg(to_jsonb(pot) ORDER BY pot), '[]'::jsonb)
             FROM (SELECT DISTINCT value::integer AS pot
                   FROM jsonb_array_elements_text(COALESCE(v_state -> 'taskPotsUsed', '[]'::jsonb))
                   UNION SELECT v_pot) pots), true);
          IF (v_state -> 'taskPotsUsed') @> '[1]'::jsonb AND (v_state -> 'taskPotsUsed') @> '[2]'::jsonb THEN
            v_tasks := public._pelmeni_task_progress(v_tasks, 'two-pots', 1);
            v_state := jsonb_set(v_state, '{dailyTasks}', v_tasks, true);
          END IF;
        END IF;
        v_result := jsonb_build_object('status', 'applied', 'batchId', p_request_id, 'pot', v_pot,
          'startedAt', v_now_ms, 'endsAt', v_end_ms, 'durationMs', v_duration_ms);
        v_changed := true;
      END IF;
    END IF;

  ELSIF p_action = 'collect_batch' THEN
    v_id := p_args ->> 'batchId';
    SELECT x.value INTO v_batch FROM jsonb_array_elements(v_batches) AS x(value) WHERE x.value ->> 'id' = v_id LIMIT 1;
    IF v_id IS NULL OR v_batch IS NULL THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'batch_not_found');
    ELSE
      v_now_ms := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
      IF v_now_ms < (v_batch ->> 'endsAt')::bigint THEN
        v_result := jsonb_build_object('status', 'rejected', 'error', 'batch_not_ready');
      ELSE
        v_pot := (v_batch ->> 'pot')::integer;
        v_base := 10 + floor(random() * 6)::bigint;
        v_level := LEAST(10, GREATEST(0, COALESCE((v_levels ->> 'grandma-recipe')::integer, 0)));
        v_bonus := CASE WHEN v_equipped ? 'herb-pot' THEN 2 ELSE 0 END
                 + CASE WHEN v_equipped ? 'wooden-spoon' THEN 5 ELSE 0 END;
        v_reward := round(v_base * (1 + v_level * 0.05))::bigint
                  + LEAST(10, GREATEST(0, COALESCE((v_levels ->> 'large-pot')::integer, 0))) + v_bonus;
        SELECT COALESCE(jsonb_agg(x.value ORDER BY (x.value ->> 'pot')::integer), '[]'::jsonb)
          INTO v_clean_batches
        FROM jsonb_array_elements(v_batches) AS x(value) WHERE x.value ->> 'id' <> v_id;
        v_state := public._pelmeni_add_dumplings(v_state, v_reward, true);
        v_state := jsonb_set(v_state, '{activeBatches}', v_clean_batches, true);
        v_state := jsonb_set(v_state, '{batches}', to_jsonb(COALESCE((v_state ->> 'batches')::bigint, 0) + 1), true);
        v_state := jsonb_set(v_state, '{taskBatches}', to_jsonb(COALESCE((v_state ->> 'taskBatches')::bigint, 0) + 1), true);
        v_tasks := public._pelmeni_task_progress(v_tasks, 'collect', 1);
        v_tasks := public._pelmeni_task_progress(v_tasks, 'collect-dumplings', v_reward);
        v_tasks := public._pelmeni_task_progress(v_tasks, 'collect-two', 1);
        v_state := jsonb_set(v_state, '{dailyTasks}', v_tasks, true);
        v_pot_collections := COALESCE(v_state -> 'potCollections', '{"1":0,"2":0}'::jsonb);
        v_state := jsonb_set(v_state, ARRAY['potCollections', v_pot::text],
          to_jsonb(LEAST(1000000, COALESCE((v_pot_collections ->> v_pot::text)::bigint, 0) + 1)), true);
        v_state := jsonb_set(v_state, '{lastBatchReward}', jsonb_build_object('dumplings', v_reward), true);
        v_state := jsonb_set(v_state, '{lastBatchAt}', to_jsonb(clock_timestamp()), true);
        v_primary := NULL;
        SELECT x.value INTO v_primary FROM jsonb_array_elements(v_clean_batches) AS x(value)
          ORDER BY CASE WHEN (x.value ->> 'pot')::integer = 1 THEN 0 ELSE 1 END LIMIT 1;
        v_state := jsonb_set(v_state, '{startedAt}', COALESCE(v_primary -> 'startedAt', 'null'::jsonb), true);
        v_state := jsonb_set(v_state, '{endsAt}', COALESCE(v_primary -> 'endsAt', 'null'::jsonb), true);
        v_state := jsonb_set(v_state, '{batchDurationMs}', COALESCE(v_primary -> 'durationMs', 'null'::jsonb), true);
        v_result := jsonb_build_object('status', 'applied', 'batchId', v_id, 'pot', v_pot, 'dumplings', v_reward);
        v_changed := true;
      END IF;
    END IF;

  ELSIF p_action = 'purchase_upgrade' THEN
    v_id := p_args ->> 'upgradeId';
    v_base := CASE v_id WHEN 'good-stove' THEN 15 WHEN 'large-pot' THEN 75 WHEN 'grandma-recipe' THEN 100 ELSE NULL END;
    IF v_base IS NULL THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'unknown_upgrade');
    ELSIF jsonb_typeof(v_levels) <> 'object' THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'invalid_upgrade_level');
    ELSE
      v_level := NULL;
      IF v_levels ? v_id THEN
        IF jsonb_typeof(v_levels -> v_id) = 'number' THEN
          IF (v_levels ->> v_id) ~ '^(0|[1-9][0-9]*)$' THEN
            IF (v_levels ->> v_id)::numeric <= 10 THEN
              v_level := (v_levels ->> v_id)::integer;
            END IF;
          END IF;
        END IF;
      ELSE
        v_level := 0;
      END IF;
      IF v_level IS NULL THEN
        v_result := jsonb_build_object('status', 'rejected', 'error', 'invalid_upgrade_level');
      ELSE
        IF v_level >= 10 THEN
          v_result := jsonb_build_object('status', 'rejected', 'error', 'upgrade_max_level');
        ELSE
          v_cost := CASE v_id
            WHEN 'good-stove' THEN (ARRAY[15,25,40,60,90,130,180,250,350,500]::bigint[])[v_level + 1]
            WHEN 'large-pot' THEN (ARRAY[75,125,200,300,450,650,900,1200,1550,2000]::bigint[])[v_level + 1]
            WHEN 'grandma-recipe' THEN (ARRAY[100,150,250,400,600,900,1250,1750,2300,3000]::bigint[])[v_level + 1]
          END;
          IF COALESCE((v_state ->> 'balance')::bigint, 0) < v_cost THEN
            v_result := jsonb_build_object('status', 'rejected', 'error', 'insufficient_balance', 'cost', v_cost);
          ELSE
            v_state := jsonb_set(v_state, '{balance}', to_jsonb((v_state ->> 'balance')::bigint - v_cost), true);
            v_state := jsonb_set(v_state, ARRAY['upgradeLevels', v_id], to_jsonb(v_level + 1), true);
            v_tasks := public._pelmeni_task_progress(v_tasks, 'upgrade', 1);
            v_state := jsonb_set(v_state, '{dailyTasks}', v_tasks, true);
            v_result := jsonb_build_object('status', 'applied', 'upgradeId', v_id, 'level', v_level + 1, 'cost', v_cost);
            v_changed := true;
          END IF;
        END IF;
      END IF;
    END IF;

  ELSIF p_action = 'purchase_decoration' THEN
    v_id := p_args ->> 'decorationId';
    v_cost := CASE v_id WHEN 'herb-pot' THEN 100 WHEN 'blue-tile' THEN 50 WHEN 'wooden-spoon' THEN 200 WHEN 'second-pot' THEN 1500 ELSE NULL END;
    IF v_cost IS NULL THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'unknown_decoration');
    ELSIF v_owned ? v_id THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'already_owned');
    ELSIF COALESCE((v_state ->> 'balance')::bigint, 0) < v_cost THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'insufficient_balance', 'cost', v_cost);
    ELSE
      v_state := jsonb_set(v_state, '{balance}', to_jsonb((v_state ->> 'balance')::bigint - v_cost), true);
      v_state := jsonb_set(v_state, '{upgrades}', v_owned || jsonb_build_array(v_id), true);
      v_state := jsonb_set(v_state, '{equipped}', v_equipped || jsonb_build_array(v_id), true);
      v_tasks := public._pelmeni_task_progress(v_tasks, 'upgrade', 1);
      v_state := jsonb_set(v_state, '{dailyTasks}', v_tasks, true);
      v_result := jsonb_build_object('status', 'applied', 'decorationId', v_id, 'cost', v_cost);
      v_changed := true;
    END IF;

  ELSIF p_action = 'set_decoration_equipped' THEN
    v_id := p_args ->> 'decorationId';
    IF COALESCE(v_id, '') NOT IN ('herb-pot', 'blue-tile', 'wooden-spoon', 'second-pot') THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'unknown_decoration');
    ELSIF p_args -> 'equipped' IS NULL OR jsonb_typeof(p_args -> 'equipped') <> 'boolean' THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'invalid_equipped_value');
    ELSIF NOT (v_owned ? v_id) THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'not_owned');
    ELSE
      v_original_equipped := v_equipped;
      IF (p_args ->> 'equipped')::boolean THEN
        IF NOT (v_equipped ? v_id) THEN v_equipped := v_equipped || jsonb_build_array(v_id); END IF;
      ELSE
        SELECT COALESCE(jsonb_agg(x.value ORDER BY x.ordinality), '[]'::jsonb) INTO v_equipped
        FROM jsonb_array_elements(v_equipped) WITH ORDINALITY AS x(value, ordinality)
        WHERE x.value #>> '{}' <> v_id;
      END IF;
      IF v_equipped IS DISTINCT FROM v_original_equipped THEN
        v_state := jsonb_set(v_state, '{equipped}', v_equipped, true);
        v_changed := true;
      END IF;
      v_result := jsonb_build_object('status', 'applied', 'decorationId', v_id, 'equipped', (p_args ->> 'equipped')::boolean);
    END IF;

  ELSIF p_action = 'claim_streak' THEN
    v_id := v_today::text || ':0:1';
    v_claims := COALESCE(v_state -> 'streakRewardClaims', '[]'::jsonb);
    IF (v_state ->> 'dailyDate') IS DISTINCT FROM v_today::text THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'daily_state_stale');
    ELSIF (v_state ->> 'streakLastVisitDate') IS DISTINCT FROM v_today::text THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'streak_not_visited_today');
    ELSIF v_claims @> jsonb_build_array(v_id) THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'streak_already_claimed');
    ELSE
      v_reward := LEAST(10, floor(COALESCE((v_state ->> 'streakCurrent')::numeric, 1) / 2)::bigint + 1);
      v_state := jsonb_set(v_state, '{streakRewardClaims}', v_claims || jsonb_build_array(v_id), true);
      v_state := jsonb_set(v_state, '{loginRewardDate}', to_jsonb(v_today::text), true);
      v_state := public._pelmeni_add_dumplings(v_state, v_reward, true);
      v_result := jsonb_build_object('status', 'applied', 'dumplings', v_reward, 'claimDate', v_today::text);
      v_changed := true;
    END IF;

  ELSIF p_action = 'claim_achievement' THEN
    v_id := p_args ->> 'achievementId';
    v_reward := CASE v_id
      WHEN 'first-visit' THEN 5 WHEN 'first-start' THEN 5 WHEN 'first-batch' THEN 10 WHEN 'first-upgrade' THEN 10
      WHEN 'dumpling-100' THEN 5 WHEN 'dumpling-500' THEN 10 WHEN 'dumpling-thousand' THEN 20
      WHEN 'dumpling-5000' THEN 50 WHEN 'dumpling-10000' THEN 100
      WHEN 'starts-ten' THEN 5 WHEN 'starts-fifty' THEN 15 WHEN 'five-batches' THEN 5
      WHEN 'ten-batches' THEN 10 WHEN 'twenty-five-batches' THEN 15 WHEN 'fifty-batches' THEN 25
      WHEN 'upgrade-five' THEN 10 WHEN 'upgrade-ten' THEN 20 WHEN 'second-pot' THEN 25
      WHEN 'three-decorations' THEN 15 WHEN 'master-kitchen' THEN 15 WHEN 'both-burners' THEN 15
      WHEN 'streak-three' THEN 10 WHEN 'streak-seven' THEN 20 WHEN 'streak-fourteen' THEN 40
      WHEN 'streak-thirty' THEN 100 ELSE NULL END;
    v_claims := COALESCE(v_state -> 'achievementClaims', '[]'::jsonb);
    IF v_reward IS NULL THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'unknown_achievement');
    ELSIF NOT (COALESCE(v_state -> 'achievements', '[]'::jsonb) @> jsonb_build_array(v_id)) THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'achievement_not_unlocked');
    ELSIF v_claims @> jsonb_build_array(v_id) THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'achievement_already_claimed');
    ELSE
      v_state := jsonb_set(v_state, '{achievementClaims}', v_claims || jsonb_build_array(v_id), true);
      v_state := public._pelmeni_add_dumplings(v_state, v_reward, false);
      v_result := jsonb_build_object('status', 'applied', 'achievementId', v_id, 'dumplings', v_reward);
      v_changed := true;
    END IF;

  ELSIF p_action = 'claim_task' THEN
    v_task_id := p_args ->> 'taskId';
    IF COALESCE(v_task_id, '') NOT IN ('cook', 'collect', 'collect-dumplings', 'upgrade', 'two-pots') THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'unknown_task');
    ELSIF (v_state ->> 'taskDay')::date IS DISTINCT FROM v_today THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'daily_state_stale');
    ELSE
      v_task := COALESCE(v_tasks -> v_task_id, '{"progress":0,"claimed":false}'::jsonb);
      v_task_policy := public._pelmeni_daily_task_policy(v_state, v_task_id);
      v_reward := (v_task_policy ->> 'reward')::bigint;
      v_threshold := COALESCE((v_task_policy ->> 'goal')::bigint, 9223372036854775807);
      v_task_progress := COALESCE((v_task_policy ->> 'progress')::bigint, 0);
      IF v_task_policy IS NULL THEN
        v_result := jsonb_build_object('status', 'rejected', 'error', 'invalid_daily_task_state');
      ELSIF v_task_policy ->> 'status' = 'task_already_claimed' THEN
        v_result := jsonb_build_object('status', 'rejected', 'error', 'task_already_claimed');
      ELSIF v_task_policy ->> 'status' = 'task_not_complete' THEN
        v_result := jsonb_build_object('status', 'rejected', 'error', 'task_not_complete',
          'progress', v_task_progress, 'goal', v_threshold);
      ELSE
        v_tasks := jsonb_set(v_tasks, ARRAY[v_task_id],
          jsonb_build_object('progress', COALESCE((v_task ->> 'progress')::bigint, 0), 'claimed', true), true);
        v_state := jsonb_set(v_state, '{dailyTasks}', v_tasks, true);
        v_state := public._pelmeni_add_dumplings(v_state, v_reward, true);
        IF v_task_id = 'cook' THEN
          v_state := jsonb_set(v_state, '{taskClaimedOn}', to_jsonb(v_today::text), true);
          v_state := jsonb_set(v_state, '{taskBalanceRewardVersion}', '1'::jsonb, true);
        END IF;
        v_result := jsonb_build_object('status', 'applied', 'taskId', v_task_id, 'dumplings', v_reward);
        v_changed := true;
      END IF;
    END IF;

  ELSIF p_action = 'claim_level' THEN
    IF p_args ->> 'level' IS NULL OR jsonb_typeof(p_args -> 'level') <> 'number' OR (p_args ->> 'level') !~ '^([2-9]|10)$' THEN
      v_result := jsonb_build_object('status', 'rejected', 'error', 'invalid_level');
    ELSE
      v_level := (p_args ->> 'level')::integer;
      v_threshold := (ARRAY[0,500,1000,1500,2000,3000,4000,5500,7500,10000])[v_level];
      v_claims := COALESCE(v_state -> 'levelClaims', '[]'::jsonb);
      IF v_claims @> jsonb_build_array(v_level) THEN
        v_result := jsonb_build_object('status', 'rejected', 'error', 'level_already_claimed');
      ELSIF COALESCE((v_state ->> 'score')::bigint, 0) < v_threshold THEN
        v_result := jsonb_build_object('status', 'rejected', 'error', 'level_threshold_not_met');
      ELSE
        v_reward := 10 + GREATEST(0, v_level - 2) * 5;
        v_state := jsonb_set(v_state, '{levelClaims}', v_claims || jsonb_build_array(v_level), true);
        v_state := public._pelmeni_add_dumplings(v_state, v_reward, false);
        v_result := jsonb_build_object('status', 'applied', 'level', v_level, 'dumplings', v_reward);
        v_changed := true;
      END IF;
    END IF;
  ELSE
    RAISE EXCEPTION 'Unknown economy operation: %', p_action USING ERRCODE = '22023';
  END IF;

  IF v_changed THEN
    v_state := public._pelmeni_refresh_achievements(v_state);
    v_revision := v_revision + 1;
    PERFORM pg_catalog.set_config('pelmeni.server_economy_write', 'allowed', true);
    UPDATE public.player_state
       SET game_state = v_state, updated_at = clock_timestamp()
     WHERE telegram_id = p_telegram_id;
    UPDATE public.player_economy_control
       SET revision = v_revision, updated_at = clock_timestamp()
     WHERE telegram_id = p_telegram_id;
  END IF;

  RETURN public._pelmeni_finish_request(p_telegram_id, p_request_id, p_action, p_args, v_revision, v_state, v_result);
END
$fn$;
