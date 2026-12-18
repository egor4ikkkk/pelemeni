import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
try {
  for (const [width, height] of [[320, 568], [390, 844], [430, 932], [1024, 844]]) {
    const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(4000);
    await page.route(/^https?:/, route => route.abort());
    await page.clock.install();
    await page.goto(new URL('../index.html', import.meta.url).href);
    for (const tab of ['kitchen', 'upgrades', 'leaders', 'profile', 'tasks', 'general', 'friends', 'games']) {
      await page.tap(`[data-tab=${tab}], [aria-controls=${tab}]`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, tab);
    }
    await page.tap('#arcadeOpenButton');
    await page.tap('#arcadeStartButton');
    const setHidden = hidden => page.evaluate(value => {
      Object.defineProperty(document, 'hidden', { configurable: true, value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    await setHidden(true);
    await page.clock.fastForward(35000);
    assert.equal(await page.isVisible('#arcadeResult'), false);
    await setHidden(false);
    await page.clock.fastForward(1000);
    assert.equal(await page.isVisible('#arcadeResult'), false);
    await page.clock.fastForward(31000);
    await page.waitForSelector('#arcadeResult:visible');
    await page.tap('#arcadeResultBackButton');
    await page.waitForSelector('#games:visible');
    await page.tap('#arcadeOpenButton');
    await page.waitForSelector('#arcadeStartButton:visible');
    assert.equal(await page.textContent('#arcadeTimer'), '00:30');
    await page.tap('#arcadeStartButton');
    await setHidden(true);
    await page.clock.fastForward(61000);
    await setHidden(false);
    assert.match(await page.textContent('#arcadeStatus'), /Pause expired/);
    await page.tap('#arcadeStartButton');
    page.once('dialog', dialog => dialog.accept());
    await page.tap('#arcadeBackButton');
    await page.clock.fastForward(5000);
    assert.equal(await page.textContent('#arcadeTimer'), '00:30');
    assert.equal(await page.isVisible('#games'), true);
    await page.tap('[data-tab=kitchen]');
    await page.tap('#cookButton');
    assert.match(await page.textContent('#cookHint'), /ready at/);
    await page.clock.fastForward(86400000);
    assert.equal(await page.textContent('#buttonText'), 'Collect dumplings');
    assert.deepEqual(errors, []);
    console.log(width, 'OK');
    await page.close();
  }
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    window.Telegram = { WebApp: { initData: 'local-test', initDataUnsafe: { user: { id: 123 } }, openTelegramLink(url) { window.shared = url; } } };
    Object.defineProperty(navigator, 'clipboard', { value: { writeText(text) { window.copied = text; } } });
  });
  const link = `https://t.me/plmncliker_bot?startapp=PC-${'A'.repeat(32)}`;
  const state = { schemaVersion: 6, balance: 50, activeBatches: [], dailyDate: new Date().toISOString().slice(0, 10) };
  let claimed = false;
  await page.route(/^https?:/, route => {
    if (!route.request().url().endsWith('/functions/v1/quick-function')) return route.abort();
    const request = route.request().postDataJSON();
    const reply = json => route.fulfill({ json, headers: { 'Access-Control-Allow-Origin': '*' } });
    if (request.action === 'load') return reply({ server_mode: true, game_state: state, revision: 1 });
    if (request.action === 'get_referral_info') return reply({ ok: true, invite_url: link, referral_enabled: true, total_invited: 1, rewarded_invited: 1, total_referral_rewards: 50, invites: [{ status: 'rewarded', created_at: '2026-12-01' }] });
    if (request.action === 'club_goals') return reply({ rows: [{ goal_id: claimed ? 'invite-3' : 'invite-1', period: '1970-01-01', progress: 1, target: claimed ? 3 : 1, reward: claimed ? 75 : 25 }] });
    if (request.command === 'claim_club' && request.goal === 'invite-1' && !claimed) {
      claimed = true;
      return reply({ ok: true, revision: 2, state: { ...state, balance: 75 }, operation: { status: 'applied', result: { dumplings: 25 } } });
    }
    return reply({ available: false });
  });
  await page.goto(new URL('../index.html', import.meta.url).href);
  await page.tap('[data-tab=tasks]');
  await page.tap('[aria-controls=friends]');
  await page.tap('#shareReferralLink');
  const shared = new URL(await page.evaluate(() => window.shared));
  assert.equal(shared.origin + shared.pathname, 'https://t.me/share/url');
  assert.equal(shared.searchParams.get('url'), link);
  await page.tap('#copyReferralLink');
  assert.equal(await page.evaluate(() => window.copied), link);
  assert.equal(await page.textContent('#referralEarned'), '50');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  await page.tap('#inviteClaim');
  await page.waitForFunction(() => document.querySelector('#inviteMeter').max === 3);
  assert.equal(await page.isVisible('#inviteClaim'), false);
  assert.deepEqual(errors, []);
  console.log('Friends OK');
} finally {
  await browser.close();
}
