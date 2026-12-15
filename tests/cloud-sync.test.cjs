const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync(require.resolve('../app.js'), 'utf8');

function client(overrides = {}) {
  const context = vm.createContext({
    AbortController, CLOUD_URL: 'test', SUPABASE_PUBLISHABLE_KEY: 'test', SESSION_EXPIRED: 'expired',
    stateRevision: -1, ticketRevision: -1, normalizeState: snapshot => snapshot,
    setTicketBalance(amount) { context.tickets = amount; },
    saveLocalState() {}, render() {}, setSyncStatus() {}, ...overrides
  });
  vm.runInContext(source.slice(source.indexOf('async function postToCloud'), source.indexOf('async function runEconomyCommand')), context);
  return context;
}

test('late snapshots never roll back progress or the ticket wallet', () => {
  const sync = client();
  const snapshot = balance => ({ balance, schemaVersion: 6, activeBatches: [] });
  sync.applyServerState({ server_mode: true, revision: 3, game_state: snapshot(30), ticket_balance: 1 }, true);
  sync.applyServerState({ revision: 5, state: snapshot(50) });
  sync.applyServerState({ revision: 4, state: snapshot(40), ticket_balance: 2 });
  sync.applyServerState({ revision: 2, state: snapshot(20), ticket_balance: 0 });
  assert.throws(() => sync.applyServerState({ revision: 6, state: {}, ticket_balance: 9 }), /Invalid server snapshot/);
  assert.equal(sync.state.balance, 50);
  assert.equal(sync.tickets, 2);
});

test('timeout remains active while reading the response body', async () => {
  let abort, cleared = false;
  const sync = client({
    setTimeout(callback, delay) { assert.equal(delay, 15000); abort = callback; return 1; },
    clearTimeout(timer) { cleared = timer === 1; },
    fetch: async (url, { signal }) => ({ text() { abort(); signal.throwIfAborted(); } })
  });
  await assert.rejects(sync.postToCloud({}), /timed out/);
  assert.equal(cleared, true);
});

test('Telegram authentication failure keeps its status even for a non-JSON response', async () => {
  const sync = client({ setTimeout, clearTimeout, fetch: async () => ({ ok: false, status: 401, text: async () => 'Denied' }) });
  await assert.rejects(sync.postToCloud({}), { status: 401, message: 'expired' });
});
