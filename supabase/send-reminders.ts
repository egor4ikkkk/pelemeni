const endpoint = Deno.env.get('SUPABASE_URL');
const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const bot = Deno.env.get('TELEGRAM_BOT_TOKEN');
if (!endpoint || !secret || !bot) throw new Error('Missing reminder worker configuration');
const queue = await fetch(`${endpoint}/rest/v1/rpc/reserve_cooking_alerts`, {
  method: 'POST',
  headers: { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
  body: '{}', signal: AbortSignal.timeout(10000)
});
if (!queue.ok) throw new Error(`Reminder queue unavailable: ${queue.status}`);
let failures = 0;
for (const { recipient } of await queue.json()) {
  try {
    const result = await fetch(`https://api.telegram.org/bot${bot}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5000),
      body: JSON.stringify({ chat_id: recipient, text: '🥟 Your dumplings are ready to collect! Turn off reminders in Profile → Settings.' })
    });
    if (!result.ok) failures++;
  } catch { failures++; }
}
if (failures) throw new Error(`${failures} reminder deliveries failed`);
export {};
