import { withSupabase } from "jsr:@supabase/server@^1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

const MAX_INIT_DATA_LENGTH = 16_384;
const MAX_STATE_BYTES = 128 * 1024;
const MAX_REQUEST_BODY_BYTES = 160 * 1024;
const MAX_AUTH_AGE_SECONDS = 3600;
const FUTURE_CLOCK_TOLERANCE_SECONDS = 60;
const encoder = new TextEncoder();

function response(data: unknown, status = 200) {
  return Response.json(data, { status, headers: corsHeaders });
}

async function hmac(key: Uint8Array, message: string): Promise<Uint8Array> {
  const rawKey = new Uint8Array(key.byteLength);
  rawKey.set(key);
  const cryptoKey = await crypto.subtle.importKey("raw", rawKey, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(message)));
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function safeEqualHex(a: string, b: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(a) || !/^[0-9a-f]{64}$/i.test(b)) return false;
  const left = encoder.encode(a.toLowerCase());
  const right = encoder.encode(b.toLowerCase());
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
  return difference === 0;
}

async function verifyTelegram(initData: string, token: string) {
  if (!initData || initData.length > MAX_INIT_DATA_LENGTH) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  const authDateText = params.get("auth_date");
  const userText = params.get("user");
  if (!hash || !authDateText || !userText) return null;
  for (const key of ["hash", "auth_date", "user"]) if (params.getAll(key).length !== 1) return null;
  if (params.getAll("start_param").length > 1) return null;
  const authDate = Number(authDateText);
  if (!Number.isSafeInteger(authDate) || authDate <= 0) return null;
  const now = Math.floor(Date.now() / 1000);
  if (now - authDate > MAX_AUTH_AGE_SECONDS || authDate - now > FUTURE_CLOCK_TOLERANCE_SECONDS) return null;
  params.delete("hash");
  const checkString = [...params.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, value]) => `${key}=${value}`).join("\n");
  const secretKey = await hmac(encoder.encode("WebAppData"), token);
  if (!safeEqualHex(hex(await hmac(secretKey, checkString)), hash)) return null;
  try {
    const user = JSON.parse(userText);
    if (!user || typeof user !== "object" || !Number.isSafeInteger(user.id) || user.id <= 0) return null;
    const startParam = params.get("start_param");
    if (startParam !== null && !/^[A-Za-z0-9_-]{1,64}$/.test(startParam)) return null;
    return { user, startParam };
  } catch { return null; }
}

function inviteUrl(code: string): string | null {
  const base = Deno.env.get("TELEGRAM_MINI_APP_LINK_BASE");
  if (!base) return null;
  try {
    const url = new URL(base);
    if (url.protocol !== "https:" || url.hostname !== "t.me" ||
        !/^\/[A-Za-z0-9_]+(?:\/[A-Za-z0-9_-]+)?$/.test(url.pathname)) return null;
    url.searchParams.set("startapp", code);
    return url.toString();
  } catch {
    return null;
  }
}

function referralLinksEnabled(): boolean {
  return Deno.env.get("REFERRAL_LINKS_ENABLED") === "true";
}

async function readJsonBody(req: Request): Promise<unknown> {
  const declaredLength = req.headers.get("content-length");
  if (declaredLength !== null && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > MAX_REQUEST_BODY_BYTES)) {
    throw new RangeError("request_body_too_large");
  }
  if (!req.body) throw new SyntaxError("empty_request_body");
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_REQUEST_BODY_BYTES) {
      await reader.cancel();
      throw new RangeError("request_body_too_large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes));
}

console.info("quick-function started");

export default {
  fetch: withSupabase({ auth: ["publishable", "secret"] }, async (req, ctx) => {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
    if (req.method !== "POST") return response({ error: "POST required" }, 405);
    try {
      const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
      if (!token) {
        console.error("TELEGRAM_BOT_TOKEN is not configured");
        return response({ error: "Server not configured" }, 500);
      }
      let body: unknown;
      try { body = await readJsonBody(req); }
      catch (error) {
        if (error instanceof RangeError) return response({ error: "Request body too large" }, 413);
        return response({ error: "Invalid JSON body" }, 400);
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) return response({ error: "Invalid request body" }, 400);
      const requestBody = body as Record<string, unknown>;
      if (typeof requestBody.initData !== "string") return response({ error: "Missing Telegram initData" }, 400);
      const telegramAuth = await verifyTelegram(requestBody.initData, token);
      if (!telegramAuth) return response({ error: "Invalid or expired Telegram data" }, 401);
      const telegramId = telegramAuth.user.id;
      const db = ctx.supabaseAdmin;

      if (requestBody.action === "cooking_alerts") {
        const available = Deno.env.get("COOKING_ALERTS_ENABLED") === "true";
        if (!available && requestBody.enabled !== false) return response({ available: false });
        const table = db.from("cooking_alerts");
        const { data, error } = typeof requestBody.enabled === "boolean"
          ? await table.upsert({ telegram_id: telegramId, enabled: requestBody.enabled }).select("enabled").single()
          : await table.select("enabled").eq("telegram_id", telegramId).maybeSingle();
        if (error) return response({ error: "Settings unavailable" }, 503);
        return response({ available, enabled: data?.enabled === true });
      }
      if (requestBody.action === "club_goals" || requestBody.action === "club_ranking") {
        const ranking = requestBody.action === "club_ranking";
        const { data, error } = await db.rpc(requestBody.action, ranking
          ? { p_telegram_id: telegramId, p_weekly: requestBody.weekly !== false }
          : { p_telegram_id: telegramId });
        if (error) return response({ error: "Club unavailable" }, 503);
        return response({ rows: data ?? [] });
      }

      if (requestBody.action === "economy") {
        const command = requestBody.command;
        const requestId = requestBody.requestId;
        if (typeof requestId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) return response({ error: "Invalid requestId" }, 400);
        const rpcArgs: Record<string, unknown> = { p_telegram_id: telegramId, p_request_id: requestId };
        let rpcName: string;
        switch (command) {
          case "claim_club":
            if (typeof requestBody.goal !== "string" || !/^(daily-arcade|weekly-arcade|weekly-kitchen|invite-(1|3|5|10))$/.test(requestBody.goal) ||
                typeof requestBody.period !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(requestBody.period)) {
              return response({ error: "Invalid goal" }, 400);
            }
            rpcName = "economy_claim_club"; rpcArgs.p_goal = requestBody.goal; rpcArgs.p_period = requestBody.period; break;
          case "start_batch":
            if (requestBody.pot !== 1 && requestBody.pot !== 2) return response({ error: "Invalid pot" }, 400);
            rpcName = "economy_start_batch"; rpcArgs.p_pot = requestBody.pot; break;
          case "collect_batch":
            if (typeof requestBody.batchId !== "string" || requestBody.batchId.length > 64) return response({ error: "Invalid batchId" }, 400);
            rpcName = "economy_collect_batch_with_ticket_chance"; rpcArgs.p_batch_id = requestBody.batchId; break;
          case "purchase_upgrade":
            if (typeof requestBody.upgradeId !== "string" || requestBody.upgradeId.length > 64) return response({ error: "Invalid upgradeId" }, 400);
            rpcName = "economy_purchase_upgrade"; rpcArgs.p_upgrade_id = requestBody.upgradeId; break;
          case "purchase_decoration":
            if (typeof requestBody.decorationId !== "string" || requestBody.decorationId.length > 64) return response({ error: "Invalid decorationId" }, 400);
            rpcName = "economy_purchase_decoration"; rpcArgs.p_decoration_id = requestBody.decorationId; break;
          case "set_decoration_equipped":
            if (typeof requestBody.decorationId !== "string" || typeof requestBody.equipped !== "boolean") return response({ error: "Invalid decoration request" }, 400);
            rpcName = "economy_set_decoration_equipped"; rpcArgs.p_decoration_id = requestBody.decorationId; rpcArgs.p_equipped = requestBody.equipped; break;
          case "claim_task":
            if (typeof requestBody.taskId !== "string" || requestBody.taskId.length > 64) return response({ error: "Invalid taskId" }, 400);
            rpcName = "economy_claim_task"; rpcArgs.p_task_id = requestBody.taskId; break;
          case "claim_streak": rpcName = "economy_claim_streak_with_tickets"; break;
          case "claim_achievement":
            if (typeof requestBody.achievementId !== "string" || requestBody.achievementId.length > 64) return response({ error: "Invalid achievementId" }, 400);
            rpcName = "economy_claim_achievement"; rpcArgs.p_achievement_id = requestBody.achievementId; break;
          case "claim_level":
            if (!Number.isSafeInteger(requestBody.level)) return response({ error: "Invalid level" }, 400);
            rpcName = "economy_claim_level"; rpcArgs.p_level = requestBody.level; break;
          default: return response({ error: "Unknown economy command" }, 400);
        }
        const { data, error } = await db.rpc(rpcName, rpcArgs);
        if (error) { console.error("Economy RPC failed:", error.code); return response({ error: "Economy command failed" }, 503); }
        if (!data || typeof data !== "object" || !data.state) return response(data ?? { error: "Economy unavailable" }, 409);
        return response(data);
      }

      if (requestBody.action === "get_referral_info") {
        const linksEnabled = referralLinksEnabled();
        const { data, error } = await db.rpc("economy_referral_info", {
          p_telegram_id: telegramId,
          p_create_code: linksEnabled,
        });
        if (error) { console.error("Referral info failed:", error.code); return response({ error: "Referral info unavailable" }, 503); }
        if (!data || data.ok !== true) return response(data ?? { error: "Referral info unavailable" }, 409);
        return response({ ...data, referral_code: linksEnabled ? data.referral_code : null,
          referral_enabled: linksEnabled,
          invite_url: linksEnabled && typeof data.referral_code === "string" ? inviteUrl(data.referral_code) : null });
      }

      if (requestBody.action === "start_arcade") {
        const { data, error } = await db.rpc("economy_start_arcade", { p_telegram_id: telegramId });
        if (error) { console.error("Arcade start failed:", error.code); return response({ error: "Arcade unavailable" }, 503); }
        return response(data ?? { ok: false, error: "Arcade unavailable" }, data?.ok ? 200 : 409);
      }

      if (requestBody.action === "finish_arcade") {
        if (typeof requestBody.sessionId !== "string" || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(requestBody.sessionId) ||
            typeof requestBody.score !== "number" || !Number.isSafeInteger(requestBody.score) || requestBody.score < 0 || requestBody.score > 80) {
          return response({ error: "Invalid arcade result" }, 400);
        }
        const { data, error } = await db.rpc("economy_finish_arcade", {
          p_telegram_id: telegramId, p_session_id: requestBody.sessionId, p_score: requestBody.score,
        });
        if (error) { console.error("Arcade finish failed:", error.code); return response({ error: "Arcade reward unavailable" }, 503); }
        return response(data ?? { ok: false, error: "Arcade reward unavailable" }, data?.ok ? 200 : 409);
      }

      if (requestBody.action === "load") {
        let referralStatus: string | null = null;
        let visit = await db.rpc("economy_load_visit", { p_telegram_id: telegramId });
        if (visit.error && visit.error.code !== "PGRST202" && visit.error.code !== "42883") {
          console.error("Economy load failed:", visit.error.code); return response({ error: "Database read failed" }, 500);
        }
        if (!visit.error && visit.data?.error === "profile_not_found") {
          if (requestBody.clientProtocolVersion !== 1) return response({ game_state: null });
          if (requestBody.hasLocalSave === true) return response({ error: "local_progress_review_required" }, 409);
          const { data: legacyProfile, error: legacyError } = await db.from("player_state")
            .select("telegram_id").eq("telegram_id", telegramId).maybeSingle();
          if (legacyError) {
            console.error("Legacy profile check failed:", legacyError.code);
            return response({ error: "Could not safely inspect existing progress" }, 503);
          }
          if (legacyProfile) return response({ error: "local_progress_review_required" }, 409);
          const startParam = telegramAuth.startParam;
          const referralCode = referralLinksEnabled() && startParam && /^PC-[0-9A-F]{32}$/.test(startParam) ? startParam : null;
          const created = referralCode
            ? await db.rpc("economy_initialize_referred_profile", { p_telegram_id: telegramId, p_referral_code: referralCode })
            : await db.rpc("economy_create_profile", { p_telegram_id: telegramId });
          if (created.error) { console.error("Economy profile creation failed:", created.error.code); return response({ error: "Could not initialize server profile" }, 503); }
          if (created.data?.ok !== true && created.data?.error !== "profile_exists") return response({ error: "Could not initialize server profile" }, 503);
          referralStatus = typeof created.data?.referralStatus === "string" ? created.data.referralStatus : null;
          visit = await db.rpc("economy_load_visit", { p_telegram_id: telegramId });
          if (visit.error) { console.error("Economy load after initialization failed:", visit.error.code); return response({ error: "Database read failed" }, 500); }
        }
        if (!visit.error && visit.data?.ok === true) {
          const tickets = await db.rpc("economy_get_ticket_balance", { p_telegram_id: telegramId });
          if (tickets.error) { console.error("Ticket balance read failed:", tickets.error.code); return response({ error: "Ticket balance unavailable" }, 503); }
          return response({ game_state: visit.data.state, server_mode: true, revision: visit.data.revision, referral_status: referralStatus, ticket_balance: tickets.data?.balance ?? 0 });
        }
        if (!visit.error && visit.data?.error !== "profile_not_enabled" && visit.data?.error !== "profile_not_found") return response(visit.data ?? { error: "Database read failed" }, 409);
        const { data, error } = await db.from("player_state").select("game_state").eq("telegram_id", telegramId).maybeSingle();
        if (error) { console.error("Database read failed:", error.code); return response({ error: "Database read failed" }, 500); }
        return response({ game_state: data?.game_state ?? null });
      }

      if (requestBody.action === "save") {
        const state = requestBody.state;
        if (!state || typeof state !== "object" || Array.isArray(state)) return response({ error: "Invalid state" }, 400);
        let serializedState: string;
        try { serializedState = JSON.stringify(state); } catch { return response({ error: "Invalid state" }, 400); }
        if (encoder.encode(serializedState).byteLength > MAX_STATE_BYTES) return response({ error: "State too large" }, 413);
        const { data: control, error: controlError } = await db.from("player_economy_control").select("server_mode").eq("telegram_id", telegramId).maybeSingle();
        if (!controlError && control?.server_mode === true) return response({ error: "Server-managed profiles accept economy commands only" }, 409);
        if (controlError && controlError.code !== "42P01" && controlError.code !== "PGRST205") { console.error("Economy mode check failed:", controlError.code); return response({ error: "Database write failed" }, 500); }
        const { error } = await db.from("player_state").upsert({ telegram_id: telegramId, game_state: JSON.parse(serializedState), updated_at: new Date().toISOString() });
        if (error) { console.error("Database write failed:", error.code); return response({ error: "Database write failed" }, 500); }
        return response({ ok: true });
      }
      return response({ error: "Unknown action" }, 400);
    } catch (error) {
      console.error("quick-function error:", error instanceof Error ? error.message : "Unknown error");
      return response({ error: "Internal server error" }, 500);
    }
  }),
};
