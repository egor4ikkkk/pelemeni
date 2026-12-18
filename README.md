# Pelmeni Clicker

A mobile-first Telegram Mini App prototype built with plain HTML, CSS, JavaScript, and inline SVG. It has no build step or third-party game libraries.

## Run locally on a Mac

Open `index.html` from Finder or run `open index.html`. Outside Telegram the game uses local browser storage. For multi-device cloud sync, open the HTTPS version inside the Telegram Mini App.

Run the JavaScript tests with `node --test tests/*.cjs`.

Telegram waits for a confirmed cloud load before allowing play. On a timeout, retry the load; on HTTP 401 reopen the Mini App. Pending commands reuse their request ID on reload. Completed arcade rounds retry with the original session ID and score when device storage is available.

Apply migrations in chronological order before publishing the matching `quick-function`, then the client. Arcade rewards are client-reported and do not count for the leaderboard; rankings use successful server batch receipts only. Run SQL tests on disposable databases only.

## Gameplay

- New batches take 12 hours minus 4% per stove level and 5% each for equipped blue tiles and spoon (6 hours minimum). Active batches keep their saved timestamps. The equipped spoon adds 5 dumplings at collection.
- Amount goals require 10 dumplings. Two collections also satisfy the daily purchase task, with one reward per day.
- One batch cooks at a time by default. Buying and equipping the Second Pot kitchen decoration unlocks a removable second burner and a second independent cooking slot; it costs 1,500 dumplings.
- Collecting a batch gives 10–15 dumplings. The kitchen shows the updated range after an equipped reward upgrade.
- The pot tap reward and Quick Shaping upgrade have been removed.
- Kitchen upgrades cost one and a half times less than before and retain their bounded levels.
- Daily task rewards are 5 dumplings for a later daily visit, 10 for starting a batch, and 15 for buying an upgrade. A brand-new account starts at zero and receives a welcome achievement instead of a first-visit reward.
- Player levels use cumulative score, up to level 20 at 70,000. Each level from 2 awards 10–100 dumplings. General shows the next target and preserves unclaimed rewards.
- Confirmed referrals unlock successive General goals at 1, 3, 5 and 10 friends. Optional daily Arcade and weekly challenges are separate from the daily ticket.
- Dumplings are an in-game value, not cryptocurrency. Legacy points convert only as part of an approved, one-time cloud-profile activation. Local-only saves are not imported automatically and stay available for review.

## Save format and synchronization

The existing fields `balance`, `score`, `points`, `batches`, `startedAt`, `endsAt`, `batchDurationMs`, `upgrades`, `equipped`, `taskDay`, `taskBatches`, `taskClaimedOn`, `taskBalanceRewardVersion`, and `referralCode` remain in the serialized save for compatibility. The retired `points` field is written as zero; `score` tracks cumulative earned dumplings for level progression and future rankings, but is not a spendable currency. Old spendable points convert to dumplings once, recorded by `pointsRetired`. Other fields include active batches, upgrade levels, daily task state, achievements, lifetime dumplings earned, level reward claims, and profile dates. Old saves receive defaults during load; an active old batch keeps its original timestamp and duration.

The client sends raw Telegram `initData` to the configured `quick-function` Edge Function and applies cloud state only after it loads. Legacy profiles still use whole-state sync until explicitly activated. Activated profiles load through `economy_load_visit` and send each purchase, batch, and reward claim as an idempotent server command; the browser no longer uploads their balances. A new account with no local save receives an empty server-managed profile. If there is local progress but no cloud profile, the server does not import it or create over it; the local save remains on-device for review. Before replacing a local cache with an active server profile, the client retains the first and latest local recovery snapshots separately. A public publishable Supabase key is used in the frontend; bot tokens and secret/service-role keys must only be held server-side.

Check the actual hosted migration history and function versions before deployment. Never infer production status from this checkout. Legacy profiles use whole-state sync; server profiles use validated economy commands.

## Supabase changes

Follow [SERVER_ECONOMY_DEPLOYMENT_RUNBOOK.md](SERVER_ECONOMY_DEPLOYMENT_RUNBOOK.md). The deployable function source is `supabase/functions/quick-function/index.ts`, matching the URL slug in `app.js`; `supabase/config.toml` disables the platform's legacy JWT gate because the function validates publishable keys and Telegram `initData` itself. Apply every ordered migration in `supabase/migrations` only after verifying the target project's schema, role setup, migration history, and backup. The ticket wallet and batch-ticket reward require `20261205000000_ticket_wallet.sql` and `20261210000000_batch_ticket_chance.sql`. `TELEGRAM_MINI_APP_LINK_BASE` must be configured to the owner-confirmed Main Mini App or direct Mini App base URL; do not invent a short name. Keep `REFERRAL_LINKS_ENABLED=false` until staging checks pass. New profiles are created server-side only for protocol-1 clients without a local save. Legacy profile activation remains per-account and hash-approved. Keep secrets in Supabase Function secrets, never in public files.

## Checks

Before any database push, run `node tests/check-project.js && supabase db push --remote --dry-run`. Stop on a missing or inconsistent CLI link. Verify the target and migration list before approving a production change. The link check is not a substitute for a backup.

The local UI smoke test uses `playwright-core` and `CHROME_BIN` pointing to a Chrome executable. Run `node tests/mobile.mjs`; external requests are blocked. The local high score and optional feedback settings are device-specific.

`kitchen_daily_metrics` summarizes successful operations by UTC day and source, not total outstanding balances. Ranking weeks start Monday UTC. The optional server-only worker `supabase/send-reminders.ts` requires `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `TELEGRAM_BOT_TOKEN` and a trusted scheduler. Run it using Deno with restricted environment and network permissions. Enable `COOKING_ALERTS_ENABLED=true` on quick-function only after configuring the scheduler. Stop the worker before disabling the setting. It reserves up to 20 opted-in recipients per invocation, only for active batches ready within 30 minutes. Reservations are at-most-once; failed sends are counted, not retried. Do not publish worker credentials in the client.

The built-in rule tests cover the 12-hour base time, reduced upgrade prices, twenty level thresholds and rewards, batch reward ranges, second-pot settings, and one-time task eligibility. Referral SQL scenarios use synthetic local profiles; manual checks are still needed inside Telegram for the configured deep link, sharing, Mini App layout, and actual Supabase cross-device sync. For the staging rollout matrix and recovery steps, use [SERVER_ECONOMY_DEPLOYMENT_RUNBOOK.md](SERVER_ECONOMY_DEPLOYMENT_RUNBOOK.md).
