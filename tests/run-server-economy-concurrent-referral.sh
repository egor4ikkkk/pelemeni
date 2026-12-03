#!/bin/sh
set -eu

ROOT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
SQL_FILE="$ROOT_DIR/tests/server-economy-concurrent-referral.sql"

exec python3 - "$SQL_FILE" <<'PY'
import pathlib
import subprocess
import sys
import time

sql_file = pathlib.Path(sys.argv[1]).resolve()
container, database, user = "supabase_db_supabase-local-test", "postgres", "postgres"
base = ["docker", "exec", "-i", "--env", "PGPASSWORD=", container, "psql", "-X", "-q",
        "-h", "/var/run/postgresql", "-p", "5432", "-U", user, "-d", database,
        "-w", "-v", "ON_ERROR_STOP=1"]
setup_done = False
children = []

def run_psql(args, sql="", timeout=10):
    return subprocess.run(base + args, input=sql, text=True, capture_output=True,
                          timeout=timeout, check=True)

def observe(query):
    return run_psql(["-A", "-t", "-c", query], timeout=5).stdout.strip()

def start_worker(name, request_id):
    statement = f"""\\set ON_ERROR_STOP on
SET ROLE service_role;
SET application_name = '{name}';
SET statement_timeout = '20000ms';
SET lock_timeout = '15000ms';
BEGIN;
-- Synchronize both workers before their RPC calls without acquiring any
-- profile locks in the test harness. The RPC must provide serialization.
SELECT pg_sleep(2);
SELECT public.economy_collect_batch_with_referral(
  9223372036854769722, '{request_id}', 'b1100000-0000-4110-8110-000000000001');
COMMIT;
"""
    proc = subprocess.Popen(base, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                             stderr=subprocess.STDOUT, text=True)
    children.append((name, proc))
    proc.stdin.write(statement)
    proc.stdin.close()
    proc.stdin = None
    return proc

try:
    health = subprocess.run(["docker", "inspect", "--format", "{{.State.Running}}|{{.State.Health.Status}}", container],
                            text=True, capture_output=True, timeout=5, check=True).stdout.strip()
    if health != "true|healthy":
        raise RuntimeError(f"Refusing unexpected local database container state: {health}")
    target = observe("SELECT current_database() || '|' || current_setting('server_version_num')")
    name, version = target.split("|")
    if name != database or not 170000 <= int(version) < 180000:
        raise RuntimeError(f"Refusing unexpected local PostgreSQL target: {target}")
    run_psql(["-v", "phase=setup", "-f", "-"], sql_file.read_text(), timeout=10)
    setup_done = True

    req_a = "b2100000-0000-4210-8210-000000000002"
    req_b = "b2200000-0000-4220-8220-000000000003"
    a = start_worker("pelmeni_referral_test_a", req_a)
    a_query = "SELECT 1 FROM pg_stat_activity WHERE application_name='pelmeni_referral_test_a' AND query ILIKE '%pg_sleep(2)%'"
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline and not observe(a_query):
        time.sleep(0.1)
    if not observe(a_query):
        raise TimeoutError("Session A did not reach its controlled lock hold")

    b = start_worker("pelmeni_referral_test_b", req_b)
    overlap_query = "SELECT 1 FROM pg_stat_activity WHERE application_name='pelmeni_referral_test_b' AND query ILIKE '%pg_sleep(2)%'"
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline and not observe(overlap_query):
        time.sleep(0.1)
    if not observe(overlap_query):
        raise TimeoutError("Session B did not overlap the controlled pre-Collect window")

    for name, proc in children:
        output = proc.communicate(timeout=25)[0]
        if proc.returncode != 0:
            raise RuntimeError(f"{name} failed:\n{output}")
    children.clear()
    run_psql(["-v", "phase=verify", "-f", "-"], sql_file.read_text(), timeout=10)
    print("PASS: simultaneous independent Collect sessions serialized; one ordinary reward and one referral 50/50 payout; competing Collect rejected without a second payout.")
finally:
    for name, proc in children:
        try:
            proc.terminate()
            proc.wait(timeout=2)
        except Exception:
            pass
    if setup_done:
        cleanup = """BEGIN;
SET LOCAL session_replication_role = replica;
DO $guard$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.referral_codes WHERE user_id=9223372036854769721 AND referral_code='PC-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')
     OR NOT EXISTS (SELECT 1 FROM public.referrals WHERE inviter_user_id=9223372036854769721 AND invited_user_id=9223372036854769722) THEN
    RAISE EXCEPTION 'Synthetic cleanup marker mismatch';
  END IF;
END
$guard$;
DELETE FROM public.referral_reward_ledger WHERE referral_id IN (SELECT id FROM public.referrals WHERE invited_user_id=9223372036854769722);
DELETE FROM public.referrals WHERE inviter_user_id=9223372036854769721 AND invited_user_id=9223372036854769722;
DELETE FROM public.referral_codes WHERE user_id=9223372036854769721 AND referral_code='PC-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
DELETE FROM public.player_economy_requests WHERE telegram_id IN (9223372036854769721,9223372036854769722);
DELETE FROM public.player_economy_control WHERE telegram_id IN (9223372036854769721,9223372036854769722);
DELETE FROM public.player_state WHERE telegram_id IN (9223372036854769721,9223372036854769722);
COMMIT;"""
        run_psql(["-f", "-"], cleanup, timeout=10)
PY
