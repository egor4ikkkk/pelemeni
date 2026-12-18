(() => {
  const CLOUD_URL = 'https://qcagyjlsqlihdcdbxgxc.supabase.co/functions/v1/quick-function';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_ejIIlpOGM6SViZ_ZcYYi-g_tDChykDP';
  const LEGACY_STORAGE_KEY = 'pelmeni-clicker-mini-v2';
  const legacyUpgradeIds = ['herb-pot', 'blue-tile', 'wooden-spoon', 'second-pot'];
  const telegramWebApp = window.Telegram?.WebApp;
  const telegramInitData = typeof telegramWebApp?.initData === 'string' ? telegramWebApp.initData : '';
  const telegramUser = telegramWebApp?.initDataUnsafe?.user || null;
  const telegramUserId = Number.isSafeInteger(telegramUser?.id) && telegramUser.id > 0 ? telegramUser.id : null;
  const STORAGE_KEY = telegramUserId ? `${LEGACY_STORAGE_KEY}:telegram:${telegramUserId}` : LEGACY_STORAGE_KEY;
  const PENDING_ECONOMY_KEY = `${STORAGE_KEY}:pending-economy`;
  const PENDING_ARCADE_KEY = `${STORAGE_KEY}:pending-arcade`;
  const SESSION_EXPIRED = 'Session expired. Reopen the game in Telegram.';
  const TICKET_STORAGE_KEY = `${STORAGE_KEY}:tickets`;
  const PRE_SERVER_RECOVERY_KEY = `${STORAGE_KEY}:pre-server-recovery`;
  const LATEST_LOCAL_RECOVERY_KEY = `${STORAGE_KEY}:latest-local-recovery`;
  const $ = id => document.getElementById(id);
  const safeInt = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
  const dumplingIconMarkup = className => `<svg class="${className}" viewBox="0 0 40 40" aria-hidden="true"><path d="M5 23C6 13 12 7 20 7s14 6 15 16c-3 7-9 10-15 10S8 30 5 23Z"/><path d="M6 22c4 2 7 3 14 3s11-1 14-3"/></svg>`;
  const ticketIconMarkup = className => `<svg class="${className}" viewBox="0 0 32 32" aria-hidden="true"><path d="M7 6h18v5a3 3 0 0 0 0 6v5H7v-5a3 3 0 0 0 0-6V6Z"/><path d="M16 9v2m0 3v2m0 3v1"/></svg>`;
  const nowDay = () => new Date().toISOString().slice(0, 10);
  if (new URLSearchParams(window.location.search).get('touch-debug') === '1') {
    const panel = document.createElement('pre');
    panel.id = 'touchDebugOverlay';
    panel.setAttribute('aria-label', 'Touch diagnostics');
    Object.assign(panel.style, {
      position: 'fixed', inset: 'auto 8px max(8px, env(safe-area-inset-bottom)) 8px',
      zIndex: '2147483647', maxHeight: '42vh', overflow: 'hidden', margin: '0',
      padding: '8px 10px', border: '1px solid #8bdcff', borderRadius: '8px',
      background: 'rgba(3, 15, 28, .94)', color: '#eff9ff',
      font: '11px/1.35 ui-monospace, SFMono-Regular, Menlo, monospace',
      whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', pointerEvents: 'none'
    });
    document.body.append(panel);

    let lastTouchReport = 'Touch debug enabled. Tap any app element.';
    const initialScale = Number(window.visualViewport?.scale) || 1;
    let lastScale = initialScale;
    let maxScale = initialScale;
    let maxScaleAt = new Date().toISOString();
    let scaleChangedAt = 'no change observed';
    const currentScale = () => window.visualViewport?.scale?.toFixed(3) ?? 'unavailable';
    const recordScale = () => {
      const scale = Number(window.visualViewport?.scale);
      if (!Number.isFinite(scale)) return;
      const now = new Date().toISOString();
      if (Math.abs(scale - lastScale) > 0.0005) scaleChangedAt = now;
      if (scale > maxScale) { maxScale = scale; maxScaleAt = now; }
      lastScale = scale;
    };
    const renderTouchReport = () => {
      recordScale();
      panel.textContent = `TOUCH DEBUG · scale now:${currentScale()} · max:${maxScale.toFixed(3)} @ ${maxScaleAt} · last change:${scaleChangedAt}\n${lastTouchReport}`;
    };
    const describeElement = element => {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      const classes = typeof element.getAttribute === 'function' ? element.getAttribute('class') || '' : '';
      const id = element.id ? `#${element.id}` : '';
      const classNames = classes.trim() ? `.${classes.trim().split(/\s+/).join('.')}` : '';
      const htmlElement = element.namespaceURI === 'http://www.w3.org/1999/xhtml';
      const replaced = htmlElement && /^(audio|canvas|embed|iframe|img|input|object|select|textarea|video)$/.test(element.localName);
      const inlineExcluded = htmlElement && style.display === 'inline' && !replaced;
      const applicable = inlineExcluded ? 'no: non-replaced inline' : 'eligible by element category';
      return `${element.localName || element.nodeName}${id}${classNames} | display:${style.display} | touch-action:${style.touchAction} | box:${rect.width.toFixed(1)}×${rect.height.toFixed(1)} CSS px | applies:${applicable}`;
    };
    document.addEventListener('pointerdown', event => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) {
        lastTouchReport = `target: ${event.target?.nodeName || 'unknown'} | pointer:${event.pointerType} | point:${event.clientX},${event.clientY}`;
        renderTouchReport();
        return;
      }
      const chain = [];
      for (let element = target; element; element = element.parentElement) {
        chain.push(describeElement(element));
        if (element === document.documentElement) break;
      }
      lastTouchReport = `target: ${describeElement(target)}\npointer:${event.pointerType} id:${event.pointerId} | client:${event.clientX.toFixed(1)},${event.clientY.toFixed(1)}\nancestors (target → html):\n${chain.join('\n')}`;
      renderTouchReport();
    }, true);
    window.visualViewport?.addEventListener('resize', renderTouchReport);
    renderTouchReport();
  }
  const DAILY_TASK_IDS = ['login', 'cook', 'upgrade', 'collect', 'collect-dumplings', 'collect-two', 'two-pots'];
  const ACHIEVEMENT_IDS = [
    'first-visit', 'first-start', 'first-batch', 'first-upgrade',
    'dumpling-100', 'dumpling-500', 'dumpling-thousand', 'dumpling-5000', 'dumpling-10000',
    'starts-ten', 'starts-fifty', 'five-batches', 'ten-batches', 'twenty-five-batches', 'fifty-batches',
    'upgrade-five', 'upgrade-ten', 'second-pot', 'three-decorations', 'master-kitchen', 'both-burners',
    'streak-three', 'streak-seven', 'streak-fourteen', 'streak-thirty', 'score-1000'
  ];
  const emptyDailyTasks = () => Object.fromEntries(DAILY_TASK_IDS.map(id => [id, { progress: 0, claimed: false }]));
  const freshState = () => ({
    balance: 0, score: 0, points: 0, pointsRetired: true, batches: 0, startedAt: null, endsAt: null, batchDurationMs: null,
    activeBatches: [], upgrades: [], equipped: [], upgradeLevels: {}, taskDay: nowDay(), taskBatches: 0,
    taskClaimedOn: null, taskBalanceRewardVersion: 1, referralCode: null, dailyDate: nowDay(),
    dailyTasks: emptyDailyTasks(), dailyTaskVariant: rules.dailyTaskVariantForDate(nowDay()), loginRewardDate: null, firstLoginNoReward: false, lifetimeDumplings: 0, levelClaims: [], achievements: [], achievementClaims: [],
    streakCurrent: 0, streakBest: 0, streakLastVisitDate: null, streakRunStartedDate: null, streakRewardClaims: [], taskPotsUsed: [], potCollections: { 1: 0, 2: 0 },
    joinedAt: null, lastBatchReward: null, lastBatchAt: null
  });
  const appShell = $('appShell');
  const rules = window.PelmeniRules;
  let state = loadLocalState();
  let toastTimer;
  let stateReady = false;
  let cloudSyncEnabled = false;
  let serverEconomyEnabled = false;
  let ticketBalance = 0;
  let batchProgress = 0;
  let taskBonusDay = null;
  try {
    batchProgress = safeInt(Number(localStorage.getItem(TICKET_STORAGE_KEY + ':progress')));
    taskBonusDay = localStorage.getItem(TICKET_STORAGE_KEY + ':tasks');
  } catch {}
  try { ticketBalance = safeInt(Number(localStorage.getItem(TICKET_STORAGE_KEY))); } catch { /* Optional local ticket cache. */ }
  function freshRound() {
    return { running: false, frame: 0, startedAt: 0, lastSpawn: 0, score: 0, frozenUntil: 0, freezeStartedAt: 0, pausedMs: 0, objects: [], effects: [], lastTime: 0, sessionId: null,
      caught: 0, bombs: 0, freezes: 0, combo: 0, bestCombo: 0, suspended: null };
  }
  let arcade = freshRound();
  let arcadeStarting = false;
  let bestScore = 0;
  let audioContext;
  try { bestScore = safeInt(Number(localStorage.getItem(`${STORAGE_KEY}:best`))); } catch {}
  let arcadeCanvasWidth = 0;
  let economyCommandInFlight = false;
  let stateRevision = -1;
  let ticketRevision = -1;
  let pendingEconomyRequest = null;
  let referralInfo = null;
  let referralLoading = false;
  let referralError = false;
  let clubGoals = [];
  let clubRequest = 0;
  let rankRequest = 0;
  try {
    const savedRequest = JSON.parse(localStorage.getItem(PENDING_ECONOMY_KEY) || 'null');
    if (savedRequest && typeof savedRequest.signature === 'string' &&
        typeof savedRequest.requestId === 'string' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(savedRequest.requestId)) {
      const signature = JSON.parse(savedRequest.signature);
      if (Array.isArray(signature) && signature.length === 2 && typeof signature[0] === 'string' &&
          signature[1] && typeof signature[1] === 'object' && !Array.isArray(signature[1]) &&
          JSON.stringify(signature) === savedRequest.signature) pendingEconomyRequest = savedRequest;
    }
  } catch { /* Ignore an unreadable pending-request cache. */ }
  let saveVersion = 0;
  let syncedVersion = 0;
  let saveTimer = null;
  let retryTimer = null;
  let retryDelay = 2000;
  let saveInFlight = false;
  const achievementAnimationKinds = new Map();

  function normalizeState(saved) {
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return freshState();
    const ownedLegacy = Array.isArray(saved.upgrades) ? saved.upgrades.filter(id => legacyUpgradeIds.includes(id)) : [];
    const legacySecondPotLevel = safeInt(saved.upgradeLevels?.['second-pot']) > 0;
    if (legacySecondPotLevel && !ownedLegacy.includes('second-pot')) ownedLegacy.push('second-pot');
    const secondPotEquipped = ownedLegacy.includes('second-pot') && (legacySecondPotLevel && !(saved.upgrades || []).includes('second-pot') || Array.isArray(saved.equipped) && saved.equipped.includes('second-pot'));
    const currentLevels = {};
    for (const item of rules.UPGRADE_DEFINITIONS) {
      const level = safeInt(saved.upgradeLevels?.[item.id]);
      currentLevels[item.id] = Math.min(item.maxLevel, level);
    }
    const restoreBatchTimes = batch => {
      const elapsedDuration = batch.endsAt - batch.startedAt;
      const hasSavedDuration = Object.prototype.hasOwnProperty.call(batch, 'durationMs');
      if (!hasSavedDuration) return { startedAt: batch.startedAt, endsAt: batch.endsAt, durationMs: elapsedDuration };
      if (Number.isSafeInteger(batch.durationMs) && batch.durationMs > 0) {
        return { startedAt: batch.startedAt, endsAt: batch.endsAt, durationMs: batch.durationMs };
      }
      // Keep the previous safe fallback only for malformed saved duration values.
      const fallbackDuration = safeInt(batch.durationMs) || elapsedDuration;
      const durationMs = fallbackDuration > rules.BASE_COOK_MS ? rules.BASE_COOK_MS : fallbackDuration;
      return { startedAt: batch.startedAt, endsAt: batch.startedAt + durationMs, durationMs };
    };
    let activeBatches = [];
    if (Array.isArray(saved.activeBatches)) {
      activeBatches = saved.activeBatches.filter(batch => batch && typeof batch.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(batch.id) && Number.isFinite(batch.startedAt) && Number.isFinite(batch.endsAt) && batch.endsAt > batch.startedAt)
        .slice(0, (secondPotEquipped || ownedLegacy.includes('second-pot')) ? 2 : 1)
        .map((batch, index) => {
          const pot = batch.pot === 1 || batch.pot === 2 ? batch.pot : index + 1;
          return { id: batch.id, pot, ...restoreBatchTimes(batch) };
        });
    } else if (Number.isFinite(saved.startedAt) && Number.isFinite(saved.endsAt) && saved.endsAt > saved.startedAt) {
      activeBatches = [{ id: 'legacy-batch', pot: 1, ...restoreBatchTimes({ startedAt: saved.startedAt, endsAt: saved.endsAt, ...(Object.prototype.hasOwnProperty.call(saved, 'batchDurationMs') ? { durationMs: saved.batchDurationMs } : {}) }) }];
    }
    const dailyTasks = emptyDailyTasks();
    for (const id of DAILY_TASK_IDS) {
      const oldTask = saved.dailyTasks?.[id];
      if (oldTask && typeof oldTask === 'object') dailyTasks[id] = { progress: Math.min(1_000_000, safeInt(oldTask.progress)), claimed: oldTask.claimed === true };
    }
    if (!saved.dailyTasks && safeInt(saved.taskBatches) > 0) dailyTasks.cook.progress = 1;
    if (!saved.dailyTasks && saved.taskClaimedOn === nowDay()) dailyTasks.cook.claimed = true;
    const streakRewardClaims = rules.normalizeStreakRewardClaims(saved.streakRewardClaims, saved.loginRewardDate, saved.firstLoginNoReward === true, nowDay());
    return {
      balance: safeInt(saved.balance) + (saved.taskClaimedOn === nowDay() && saved.taskBalanceRewardVersion !== 1 ? 5 : 0) + (saved.pointsRetired === true ? 0 : (saved.points === undefined ? safeInt(saved.score) : safeInt(saved.points))),
      lifetimeDumplings: Number.isSafeInteger(saved.lifetimeDumplings) && saved.lifetimeDumplings >= 0 ? saved.lifetimeDumplings : safeInt(saved.balance),
      levelClaims: Array.isArray(saved.levelClaims) ? [...new Set(saved.levelClaims.filter(level => Number.isSafeInteger(level) && level >= 2 && level <= rules.LEVEL_THRESHOLDS.length))] : [],
      score: Math.max(safeInt(saved.score), safeInt(saved.lifetimeDumplings), safeInt(saved.balance)), points: 0, pointsRetired: true,
      batches: safeInt(saved.batches), startedAt: activeBatches[0]?.startedAt ?? (Number.isFinite(saved.startedAt) ? saved.startedAt : null),
      endsAt: activeBatches[0]?.endsAt ?? (Number.isFinite(saved.endsAt) ? saved.endsAt : null),
      batchDurationMs: activeBatches[0]?.durationMs ?? (safeInt(saved.batchDurationMs) || null), activeBatches,
      upgrades: ownedLegacy, equipped: Array.isArray(saved.equipped) ? [...new Set([...saved.equipped.filter(id => ownedLegacy.includes(id)), ...(secondPotEquipped ? ['second-pot'] : [])])] : [...ownedLegacy],
      upgradeLevels: currentLevels, taskDay: typeof saved.taskDay === 'string' ? saved.taskDay : nowDay(),
      taskBatches: safeInt(saved.taskBatches), taskClaimedOn: typeof saved.taskClaimedOn === 'string' ? saved.taskClaimedOn : null,
      taskBalanceRewardVersion: 1,
      referralCode: typeof saved.referralCode === 'string' && /^PC-[A-Z0-9]{6}$/.test(saved.referralCode) ? saved.referralCode : null,
      dailyDate: rules.validUtcDay(saved.dailyDate) ? saved.dailyDate : (rules.validUtcDay(saved.taskDay) ? saved.taskDay : null),
      dailyTasks,
      dailyTaskVariant: ['classic', 'batch-focus', 'kitchen-rhythm'].includes(saved.dailyTaskVariant) ? saved.dailyTaskVariant
        : ((rules.validUtcDay(saved.dailyDate) ? saved.dailyDate : rules.validUtcDay(saved.taskDay) ? saved.taskDay : null) === nowDay() ? 'classic' : null),
      loginRewardDate: typeof saved.loginRewardDate === 'string' ? saved.loginRewardDate : null,
      streakCurrent: safeInt(saved.streakCurrent), streakBest: Math.max(safeInt(saved.streakBest), safeInt(saved.streakCurrent)),
      streakLastVisitDate: rules.validUtcDay(saved.streakLastVisitDate) ? saved.streakLastVisitDate : null,
      streakRunStartedDate: rules.validUtcDay(saved.streakRunStartedDate) ? saved.streakRunStartedDate : rules.inferStreakStartDate(safeInt(saved.streakCurrent), saved.streakLastVisitDate),
      streakRewardClaims,
      taskPotsUsed: Array.isArray(saved.taskPotsUsed) ? [...new Set(saved.taskPotsUsed.filter(pot => pot === 1 || pot === 2))] : [],
      potCollections: { 1: safeInt(saved.potCollections?.[1]), 2: safeInt(saved.potCollections?.[2]) },
      firstLoginNoReward: saved.firstLoginNoReward === true,
      achievements: Array.isArray(saved.achievements) ? [...new Set(saved.achievements.filter(id => ACHIEVEMENT_IDS.includes(id)))] : [],
      achievementClaims: Array.isArray(saved.achievementClaims) ? [...new Set(saved.achievementClaims.filter(id => ACHIEVEMENT_IDS.includes(id) && id !== 'score-1000' && Array.isArray(saved.achievements) && saved.achievements.includes(id)))] : [],
      joinedAt: typeof saved.joinedAt === 'string' && !Number.isNaN(Date.parse(saved.joinedAt)) ? saved.joinedAt : null,
      lastBatchReward: saved.lastBatchReward && Number.isSafeInteger(saved.lastBatchReward.dumplings) && saved.lastBatchReward.dumplings >= 0 ? { dumplings: saved.lastBatchReward.dumplings } : null,
      lastBatchAt: typeof saved.lastBatchAt === 'string' && !Number.isNaN(Date.parse(saved.lastBatchAt)) ? saved.lastBatchAt : null
    };
  }
  function loadLocalState() {
    try {
      let raw = localStorage.getItem(STORAGE_KEY);
      let saved = raw ? JSON.parse(raw) : null;
      if (!saved && telegramUserId && localStorage.getItem(`${LEGACY_STORAGE_KEY}:telegram-migrated`) !== '1') {
        const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
        if (legacy) {
          saved = JSON.parse(legacy);
          if (saved.taskClaimedOn === nowDay() && saved.taskBalanceRewardVersion !== 1) saved.balance = safeInt(saved.balance) + 5;
          saved.taskBalanceRewardVersion = 1;
          localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
          localStorage.setItem(`${LEGACY_STORAGE_KEY}:telegram-migrated`, '1');
        }
      }
      return normalizeState(saved);
    } catch (error) {
      console.error('[Pelmeni Clicker] Could not read local save; starting with a safe default.', error);
      return freshState();
    }
  }
  function revealInitializedApp() {
    $('loadingScreen').hidden = true;
    appShell.hidden = false;
    appShell.inert = false;
    appShell.setAttribute('aria-busy', 'false');
  }
  function serializeState() {
    return {
      balance: state.balance, score: state.score, points: 0, pointsRetired: true, batches: state.batches,
      startedAt: state.startedAt, endsAt: state.endsAt, batchDurationMs: state.batchDurationMs,
      activeBatches: state.activeBatches.map(batch => ({ ...batch })), upgrades: [...state.upgrades], equipped: [...state.equipped],
      upgradeLevels: { ...state.upgradeLevels }, taskDay: state.taskDay, taskBatches: state.taskBatches,
      lifetimeDumplings: state.lifetimeDumplings, levelClaims: [...state.levelClaims],
      taskClaimedOn: state.taskClaimedOn, taskBalanceRewardVersion: state.taskBalanceRewardVersion,
      referralCode: state.referralCode, dailyDate: state.dailyDate, dailyTasks: JSON.parse(JSON.stringify(state.dailyTasks)), dailyTaskVariant: state.dailyTaskVariant,
      loginRewardDate: state.loginRewardDate, firstLoginNoReward: state.firstLoginNoReward,
      streakCurrent: state.streakCurrent, streakBest: state.streakBest, streakLastVisitDate: state.streakLastVisitDate,
      streakRunStartedDate: state.streakRunStartedDate, streakRewardClaims: [...state.streakRewardClaims], taskPotsUsed: [...state.taskPotsUsed], potCollections: { ...state.potCollections },
      achievements: [...state.achievements], achievementClaims: [...state.achievementClaims], joinedAt: state.joinedAt, lastBatchReward: state.lastBatchReward,
      lastBatchAt: state.lastBatchAt, schemaVersion: 6
    };
  }
  function saveLocalState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeState())); }
    catch (error) { setSyncStatus('Local save failed', 'error'); console.error('[Pelmeni Clicker] Local save failed.', error); }
  }
  function saveState() {
    saveLocalState();
    if (!stateReady || !cloudSyncEnabled || serverEconomyEnabled) return;
    saveVersion++;
    scheduleCloudSave();
  }
  function scheduleCloudSave(delay = 650) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushCloudSave, delay);
  }
  async function postToCloud(payload) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    let response, responseText;
    try {
      response = await fetch(CLOUD_URL, {
        method: 'POST', headers: { apikey: SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload), signal: controller.signal
      });
      responseText = await response.text();
    } catch (error) {
      if (controller.signal.aborted) throw new Error('Request timed out. Try again.');
      throw error;
    } finally {
      clearTimeout(timeout);
    }
    let result = {};
    try { result = responseText ? JSON.parse(responseText) : {}; } catch { result = { message: responseText }; }
    if (!response.ok) {
      const error = new Error(response.status === 401 ? SESSION_EXPIRED : typeof result?.error === 'string' ? result.error : `HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Invalid server response');
    return result;
  }
  function applyServerState(result, initial = false) {
    const snapshot = result.server_mode === true ? result.game_state : result.state;
    const revision = result.revision;
    if (!Number.isSafeInteger(revision) || revision < 0 || snapshot?.schemaVersion !== 6 ||
        !Number.isSafeInteger(snapshot.balance) || snapshot.balance < 0 || !Array.isArray(snapshot.activeBatches)) {
      throw new Error('Invalid server snapshot');
    }
    if (revision >= ticketRevision && Number.isSafeInteger(result.ticket_balance) && result.ticket_balance >= 0) {
      setTicketBalance(result.ticket_balance);
      ticketRevision = revision;
    }
    if (revision < stateRevision) return;
    state = normalizeState(snapshot);
    stateRevision = revision;
    if (!initial) {
      saveLocalState();
      render();
      setSyncStatus('Synced', 'ok');
    }
  }
  async function runEconomyCommand(command, args = {}) {
    if (!serverEconomyEnabled || economyCommandInFlight) return null;
    const signature = JSON.stringify([command, args]);
    if (pendingEconomyRequest && pendingEconomyRequest.signature !== signature) {
      toast('A previous action is awaiting confirmation. Repeat it to safely retry.');
      return null;
    }
    if (!pendingEconomyRequest) {
      pendingEconomyRequest = { signature, requestId: crypto.randomUUID() };
      try { localStorage.setItem(PENDING_ECONOMY_KEY, JSON.stringify(pendingEconomyRequest)); } catch { /* The server receipt still protects in-session retries. */ }
    }
    economyCommandInFlight = true;
    try {
      const result = await postToCloud({
        ...args, action: 'economy', command, requestId: pendingEconomyRequest.requestId,
        initData: telegramInitData
      });
      applyServerState(result);
      pendingEconomyRequest = null;
      try { localStorage.removeItem(PENDING_ECONOMY_KEY); } catch { /* Ignore storage cleanup failures. */ }
      if (command === 'claim_club' || command === 'collect_batch') loadClubGoals();
      if (result.ok !== true) {
        toast('That action could not be completed. Please try again.');
        return result;
      }
      return result;
    } catch (error) {
      if ([400, 409, 422].includes(error.status)) {
        pendingEconomyRequest = null;
        try { localStorage.removeItem(PENDING_ECONOMY_KEY); } catch { /* Ignore storage cleanup failures. */ }
      }
      if (error.message === 'daily_state_stale' || error.message === 'daily_task_variant_stale') {
        try {
          const refreshed = await postToCloud({ action: 'load', initData: telegramInitData });
          if (refreshed.server_mode === true && refreshed.game_state && typeof refreshed.game_state === 'object') {
            applyServerState(refreshed);
            toast('Game day refreshed. Try that action again.');
            return null;
          }
        } catch (refreshError) {
          console.error('[Pelmeni Clicker] Could not refresh server state.', refreshError.message);
        }
      }
      setSyncStatus(error.status === 401 ? SESSION_EXPIRED : pendingEconomyRequest ? 'Awaiting confirmation' : 'Not synced', 'error');
      toast(error.status === 401 ? SESSION_EXPIRED : pendingEconomyRequest ? 'Retry the action or reopen the game to confirm.' : 'Action declined. Refresh and try again.');
      console.error('[Pelmeni Clicker] Economy command failed.', error.message);
      return null;
    } finally {
      economyCommandInFlight = false;
    }
  }
  async function flushCloudSave() {
    if (!cloudSyncEnabled || !stateReady || saveInFlight || syncedVersion >= saveVersion) return;
    saveInFlight = true;
    const versionBeingSent = saveVersion;
    try {
      await postToCloud({ action: 'save', initData: telegramInitData, state: serializeState() });
      syncedVersion = versionBeingSent;
      retryDelay = 2000;
      setSyncStatus('Synced', 'ok');
      console.info('[Pelmeni Clicker] Cloud sync saved.');
    } catch (error) {
      if (error.status === 401) {
        cloudSyncEnabled = false;
        setSyncStatus(SESSION_EXPIRED, 'error');
        return;
      }
      setSyncStatus('Saved on this device · sync retrying', 'error');
      console.error('[Pelmeni Clicker] Cloud sync error; progress remains saved locally.', error.message);
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => { retryTimer = null; scheduleCloudSave(0); }, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 30000);
    } finally {
      saveInFlight = false;
      if (syncedVersion < saveVersion && !retryTimer) scheduleCloudSave(0);
    }
  }
  async function initializeState() {
    if (!telegramInitData) {
      stateReady = true;
      applyDailyState();
      ensureAchievements();
      state.joinedAt ||= new Date().toISOString();
      saveLocalState();
      render();
      setSyncStatus('This device only', 'local');
      console.info('[Pelmeni Clicker] No Telegram initData; using this browser’s local save.');
      revealInitializedApp();
      return;
    }
    setSyncStatus('Loading cloud save…', 'loading');
    try {
      const cachedLocalSave = localStorage.getItem(STORAGE_KEY);
      const result = await postToCloud({ action: 'load', initData: telegramInitData, clientProtocolVersion: 1, hasLocalSave: cachedLocalSave !== null });
      if (!Object.prototype.hasOwnProperty.call(result, 'game_state')) throw new Error('Unexpected load response: expected a game_state field.');
      serverEconomyEnabled = result.server_mode === true;
      if (serverEconomyEnabled && cachedLocalSave !== null && localStorage.getItem(`${STORAGE_KEY}:server-managed`) !== '1') {
        try {
          if (localStorage.getItem(PRE_SERVER_RECOVERY_KEY) === null) {
            localStorage.setItem(PRE_SERVER_RECOVERY_KEY, cachedLocalSave);
            if (localStorage.getItem(PRE_SERVER_RECOVERY_KEY) !== cachedLocalSave) throw new Error('Initial recovery snapshot verification failed.');
          }
          if (localStorage.getItem(LATEST_LOCAL_RECOVERY_KEY) !== cachedLocalSave) {
            localStorage.setItem(LATEST_LOCAL_RECOVERY_KEY, cachedLocalSave);
            if (localStorage.getItem(LATEST_LOCAL_RECOVERY_KEY) !== cachedLocalSave) throw new Error('Latest recovery snapshot verification failed.');
          }
        } catch (error) {
          serverEconomyEnabled = false;
          console.error('[Pelmeni Clicker] Could not preserve the pre-server local save.', error);
          throw new Error('local_recovery_copy_failed');
        }
      }
      if (serverEconomyEnabled) {
        applyServerState(result, true);
        try { localStorage.setItem(`${STORAGE_KEY}:server-managed`, '1'); } catch {}
      } else if (result.game_state === null) {
        state = loadLocalState();
        cloudSyncEnabled = true;
        console.info('[Pelmeni Clicker] No cloud save found; local progress queued for upload.');
      } else if (typeof result.game_state === 'object' && !Array.isArray(result.game_state)) {
        state = normalizeState(result.game_state);
        cloudSyncEnabled = true;
        console.info('[Pelmeni Clicker] Cloud save loaded successfully.');
      } else {
        throw new Error('Unexpected load response: game_state must be an object or null.');
      }
      stateReady = true;
      if (!serverEconomyEnabled) {
        applyDailyState();
        ensureAchievements();
        state.joinedAt ||= new Date().toISOString();
      }
      saveLocalState();
      setSyncStatus('Synced', 'ok');
      if (!serverEconomyEnabled) {
        if (result.game_state === null) { saveVersion++; scheduleCloudSave(0); }
        if (JSON.stringify(result.game_state) !== JSON.stringify(serializeState())) { saveVersion++; scheduleCloudSave(0); }
      }
    } catch (error) {
      serverEconomyEnabled = false;
      stateReady = false;
      cloudSyncEnabled = false;
      const loading = $('loadingScreen');
      loading.classList.add('load-failed');
      loading.querySelector('strong').textContent = 'Progress not loaded';
      loading.querySelector('span').textContent = error.status === 401 ? SESSION_EXPIRED
        : error.message === 'local_progress_review_required' ? 'Your local save needs review. Contact support before continuing.'
        : error.message === 'local_recovery_copy_failed' ? 'Could not back up your progress. Check device storage.'
        : 'Check your connection and try again. Your save has not been replaced.';
      $('retryLoad').hidden = error.status === 401;
      $('retryLoad').onclick = () => location.reload();
      return;
    }
    render();
    revealInitializedApp();
    if (serverEconomyEnabled) {
      loadReferralInfo();
      loadClubGoals();
      restoreArcadeReward();
      if (pendingEconomyRequest) {
        const [command, args] = JSON.parse(pendingEconomyRequest.signature);
        runEconomyCommand(command, args);
      }
    }
  }
  function setSyncStatus(message, status) {
    const badge = $('syncStatus');
    if (!badge) return;
    badge.textContent = message;
    badge.dataset.status = status;
  }
  async function loadReferralInfo() {
    if (!telegramInitData || !serverEconomyEnabled || referralLoading) return;
    referralLoading = true; referralError = false; renderReferralCard();
    try {
      const result = await postToCloud({ action: 'get_referral_info', initData: telegramInitData });
      if (result.ok !== true) throw new Error('Referral info unavailable');
      referralInfo = result; referralError = false;
    } catch (error) {
      referralInfo = null; referralError = true;
      console.error('[Pelmeni Clicker] Referral info failed.', error.message);
    } finally {
      referralLoading = false; renderReferralCard(); window.PelmeniI18n.apply();
    }
  }
  function renderReferralCard() {
    const feedback = $('referralFeedback');
    const content = $('referralContent');
    const linkContent = $('referralLinkContent');
    renderProfileReferralStats();
    if (!feedback || !content) return;
    const link = referralInfo?.invite_url || '';
    const input = $('referralLink');
    const copy = $('copyReferralLink');
    const share = $('shareReferralLink');
    content.hidden = !referralInfo;
    if (linkContent) linkContent.hidden = !link;
    copy.disabled = !link; share.disabled = !link;
    input.value = link;
    if (!telegramInitData) feedback.textContent = 'Open the game in Telegram to get your invite link.';
    else if (!serverEconomyEnabled) feedback.textContent = 'Referral rewards require an activated server profile.';
    else if (referralLoading) feedback.textContent = 'Loading referral details…';
    else if (referralError) feedback.textContent = 'Referral service is temporarily unavailable. Try again later.';
    else if (referralInfo?.invited_status === 'pending') feedback.textContent = 'You joined through an invite. Complete your first batch to receive 50 dumplings.';
    else if (referralInfo?.invited_status === 'rewarded') feedback.textContent = 'Your first-batch invite reward has been completed.';
    else if (referralInfo?.referral_enabled === false) feedback.textContent = 'Invites are paused while the referral feature is being prepared.';
    else if (referralInfo && !link) feedback.textContent = 'The Telegram Mini App link is not configured yet.';
    else if (referralInfo) feedback.textContent = referralInfo.total_invited === 0 ? 'No invites yet. Share your link with a friend.' : 'Your invite link is ready.';
    else feedback.textContent = 'Referral details will appear here.';

    if (referralInfo) {
      $('referralTotal').textContent = Number(referralInfo.total_invited || 0).toLocaleString();
      $('referralPending').textContent = Number(referralInfo.pending_invited || 0).toLocaleString();
      $('referralRewarded').textContent = Number(referralInfo.rewarded_invited || 0).toLocaleString();
      $('referralEarned').textContent = Number(referralInfo.total_referral_rewards || 0).toLocaleString();
      const list = $('referralInvites');
      list.replaceChildren();
      for (const invite of Array.isArray(referralInfo.invites) ? referralInfo.invites : []) {
        const item = document.createElement('li');
        const status = document.createElement('span');
        const date = document.createElement('time');
        const joined = new Date(invite.created_at);
        date.textContent = Number.isFinite(joined.getTime()) ? joined.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'Invite';
        status.textContent = invite.status === 'rewarded' ? 'Completed · +50' : 'First batch pending';
        item.classList.toggle('completed', invite.status === 'rewarded');
        item.append(date, status);
        list.append(item);
      }
    }
  }
  function renderProfileReferralStats() {
    const count = $('profileInvitedFriends');
    if (!count) return;
    const note = $('profileInvitedFriendsNote');
    const total = Number(referralInfo?.total_invited);
    count.textContent = referralInfo && Number.isSafeInteger(total) && total >= 0 ? total.toLocaleString('en-US') : '—';
    if (!note) return;
    note.textContent = referralInfo
      ? `${Number(referralInfo.pending_invited || 0)} waiting · ${Number(referralInfo.rewarded_invited || 0)} completed`
      : !telegramInitData ? 'Available when opened in Telegram'
      : referralLoading ? 'Loading invite stats…'
      : referralError ? 'Invite stats unavailable'
      : serverEconomyEnabled ? 'Open Tasks to load invite stats' : 'Available with a server profile';
  }
  async function copyReferralLink() {
    const link = referralInfo?.invite_url;
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast('Invite link copied.');
    } catch (error) {
      const field = $('referralLink');
      field.hidden = false;
      field.focus(); field.select();
      toast('Select and copy your invite link.');
    }
  }
  async function shareReferralLink() {
    const link = referralInfo?.invite_url;
    if (!link) return;
    const text = 'Cook with me in Pelmeni Clicker! Collect your first batch and we’ll both get 50 bonus dumplings.';
    const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;
    try {
      if (typeof telegramWebApp?.openTelegramLink === 'function') telegramWebApp.openTelegramLink(shareUrl);
      else if (navigator.share) await navigator.share({ title: 'Pelmeni Clicker', text, url: link });
      else window.open(shareUrl, '_blank', 'noopener,noreferrer');
    } catch (error) {
      if (error.name !== 'AbortError') toast('Could not open the share dialog.');
    }
  }
  function toast(message) {
    const el = $('toast');
    const nav = document.querySelector('.bottom-nav');
    if (nav) el.style.bottom = `${Math.ceil(nav.getBoundingClientRect().height) + 12}px`;
    el.textContent = window.PelmeniI18n.translate(message); el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }
  function cookDurationMs() { return rules.cookDuration(state.upgradeLevels, state.equipped); }
  function capacity() { return state.equipped.includes('second-pot') ? 2 : 1; }
  function formatCookDurationLabel(ms) {
    const totalMinutes = Math.floor(ms / 60_000);
    const seconds = Math.floor(ms / 1000) % 60;
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    const label = hours ? `${hours} h${minutes ? ` ${minutes} min` : ''}` : `${minutes} min`;
    return seconds ? `${label} ${seconds} s` : label;
  }
  function batchForPot(pot) { return state.activeBatches.find(batch => batch.pot === pot) || null; }
  function firstReadyBatch() { return state.activeBatches.filter(batch => Date.now() >= batch.endsAt).sort((a, b) => a.endsAt - b.endsAt)[0] || null; }
  function formatTime(ms) {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return hours ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}` : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  function applyDailyState() {
    const today = nowDay();
    if (rules.validUtcDay(state.dailyDate) && today < state.dailyDate) return;
    const firstVisit = isFirstVisit();
    const previousStreakDate = state.streakLastVisitDate;
    const elapsedVisitDays = rules.validUtcDay(previousStreakDate) ? (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${previousStreakDate}T00:00:00Z`)) / 86_400_000 : null;
    const streak = rules.advanceStreak(state.streakCurrent, state.streakBest, previousStreakDate, today);
    state.streakCurrent = streak.current;
    state.streakBest = streak.best;
    state.streakLastVisitDate = streak.lastVisit;
    if (streak.changed && (!previousStreakDate || elapsedVisitDays > 1)) state.streakRunStartedDate = today;
    state.streakRunStartedDate ||= streak.lastVisit;
    if (state.dailyDate !== today) {
      state.dailyDate = today;
      state.dailyTasks = emptyDailyTasks();
      state.dailyTaskVariant = rules.dailyTaskVariantForDate(today);
      state.loginRewardDate = null;
      state.firstLoginNoReward = false;
      state.taskDay = today;
      state.taskBatches = 0;
      state.taskClaimedOn = null;
      state.taskPotsUsed = [];
    }
    if (state.loginRewardDate !== today) {
      if (firstVisit) { state.firstLoginNoReward = false; }
      state.dailyTasks.login = { progress: 1, claimed: true };
    } else {
      state.dailyTasks.login = { progress: 1, claimed: true };
    }
    if (firstVisit && !state.achievements.includes('first-visit')) {
      state.achievements.push('first-visit');
      achievementAnimationKinds.set('first-visit', 'unlocked');
    }
    // Keep the legacy login marker current so an older open client will not
    // auto-award its former login bonus. The visit marker means this is the
    // new manual-claim flow, not proof that the player has claimed today.
    state.streakRewardClaims = rules.recordStreakVisit(state.streakRewardClaims, today);
    state.loginRewardDate = today;
    if (state.dailyTasks.cook?.progress) state.taskBatches = Math.max(1, state.taskBatches);
  }
  const achievementDefinitions = [
    { id: 'first-visit', title: 'First day in the kitchen', description: 'Welcome to Pelmeni Clicker.', condition: 'Visit the kitchen for the first time.', progress: () => state.achievements.includes('first-visit') ? 1 : 0, goal: 1, reward: 5, achieved: () => state.achievements.includes('first-visit') },
    { id: 'first-start', title: 'First cooking', description: 'Your first pot is on the stove.', condition: 'Start 1 batch.', progress: () => startedBatchCount(), goal: 1, reward: 5, achieved: () => startedBatchCount() >= 1 },
    { id: 'first-batch', title: 'First batch', description: 'Collect your first pot of dumplings.', condition: 'Collect 1 batch.', progress: () => state.batches, goal: 1, reward: 10, achieved: () => state.batches >= 1 },
    { id: 'first-upgrade', title: 'First upgrade', description: 'Improve your kitchen for the first time.', condition: 'Buy 1 upgrade level or item.', progress: () => totalUpgradeCount(), goal: 1, reward: 10, achieved: () => totalUpgradeCount() >= 1 },

    { id: 'dumpling-100', title: 'Dumpling sampler', description: 'Your kitchen is getting busy.', condition: 'Earn 100 dumplings over time.', progress: () => state.lifetimeDumplings, goal: 100, reward: 5, achieved: () => state.lifetimeDumplings >= 100 },
    { id: 'dumpling-500', title: 'Dumpling enthusiast', description: 'A growing lifetime harvest.', condition: 'Earn 500 dumplings over time.', progress: () => state.lifetimeDumplings, goal: 500, reward: 10, achieved: () => state.lifetimeDumplings >= 500 },
    { id: 'dumpling-thousand', title: 'A thousand dumplings', description: 'A serious collection is taking shape.', condition: 'Earn 1,000 dumplings over time.', progress: () => state.lifetimeDumplings, goal: 1000, reward: 20, achieved: () => state.lifetimeDumplings >= 1000 },
    { id: 'dumpling-5000', title: 'Dumpling keeper', description: 'Thousands of dumplings have passed through your kitchen.', condition: 'Earn 5,000 dumplings over time.', progress: () => state.lifetimeDumplings, goal: 5000, reward: 50, achieved: () => state.lifetimeDumplings >= 5000 },
    { id: 'dumpling-10000', title: 'Pelmeni legend', description: 'A remarkable lifetime harvest.', condition: 'Earn 10,000 dumplings over time.', progress: () => state.lifetimeDumplings, goal: 10000, reward: 100, achieved: () => state.lifetimeDumplings >= 10000 },

    { id: 'starts-ten', title: 'Getting into the rhythm', description: 'Ten batches have gone on the stove.', condition: 'Start 10 batches.', progress: () => startedBatchCount(), goal: 10, reward: 5, achieved: () => startedBatchCount() >= 10 },
    { id: 'starts-fifty', title: 'Seasoned cook', description: 'Fifty batches have gone on the stove.', condition: 'Start 50 batches.', progress: () => startedBatchCount(), goal: 50, reward: 15, achieved: () => startedBatchCount() >= 50 },
    { id: 'five-batches', title: 'Five batches', description: 'Your cooking routine is underway.', condition: 'Collect 5 batches.', progress: () => state.batches, goal: 5, reward: 5, achieved: () => state.batches >= 5 },
    { id: 'ten-batches', title: 'Regular chef', description: 'Ten batches collected.', condition: 'Collect 10 batches.', progress: () => state.batches, goal: 10, reward: 10, achieved: () => state.batches >= 10 },
    { id: 'twenty-five-batches', title: 'Kitchen favorite', description: 'Twenty-five fresh batches collected.', condition: 'Collect 25 batches.', progress: () => state.batches, goal: 25, reward: 15, achieved: () => state.batches >= 25 },
    { id: 'fifty-batches', title: 'Batch master', description: 'Fifty batches collected.', condition: 'Collect 50 batches.', progress: () => state.batches, goal: 50, reward: 25, achieved: () => state.batches >= 50 },

    { id: 'upgrade-five', title: 'Kitchen in progress', description: 'Your kitchen has grown through steady improvements.', condition: 'Buy 5 upgrade levels or items.', progress: () => totalUpgradeCount(), goal: 5, reward: 10, achieved: () => totalUpgradeCount() >= 5 },
    { id: 'upgrade-ten', title: 'Kitchen specialist', description: 'Ten lasting kitchen improvements.', condition: 'Buy 10 upgrade levels or items.', progress: () => totalUpgradeCount(), goal: 10, reward: 20, achieved: () => totalUpgradeCount() >= 10 },
    { id: 'second-pot', title: 'Double the kitchen', description: 'You can cook in two pots at once.', condition: 'Own the Second Pot.', progress: () => state.upgrades.includes('second-pot') ? 1 : 0, goal: 1, reward: 25, achieved: () => state.upgrades.includes('second-pot') },
    { id: 'three-decorations', title: 'A personal touch', description: 'Your kitchen has its own style.', condition: 'Own all 3 kitchen decorations.', progress: () => ['herb-pot', 'blue-tile', 'wooden-spoon'].filter(id => state.upgrades.includes(id)).length, goal: 3, reward: 15, achieved: () => ['herb-pot', 'blue-tile', 'wooden-spoon'].every(id => state.upgrades.includes(id)) },
    { id: 'master-kitchen', title: 'Master kitchen', description: 'Reach kitchen level 6.', condition: 'Reach kitchen level 6.', progress: () => rules.kitchenLevel(state.upgradeLevels), goal: 6, reward: 15, achieved: () => rules.kitchenLevel(state.upgradeLevels) >= 6 },
    { id: 'both-burners', title: 'Two burners, one chef', description: 'Both pots have helped prepare a meal.', condition: 'Collect a batch from each pot.', progress: () => Math.min(state.potCollections[1], 1) + Math.min(state.potCollections[2], 1), goal: 2, reward: 15, achieved: () => state.potCollections[1] > 0 && state.potCollections[2] > 0 },

    { id: 'streak-three', title: 'Three-day rhythm', description: 'Three consecutive UTC visits.', condition: 'Reach a 3-day best streak.', progress: () => state.streakBest, goal: 3, reward: 10, achieved: () => state.streakBest >= 3 },
    { id: 'streak-seven', title: 'A week in the kitchen', description: 'A full week of consecutive UTC visits.', condition: 'Reach a 7-day best streak.', progress: () => state.streakBest, goal: 7, reward: 20, achieved: () => state.streakBest >= 7 },
    { id: 'streak-fourteen', title: 'Kitchen regular', description: 'Two weeks of consecutive UTC visits.', condition: 'Reach a 14-day best streak.', progress: () => state.streakBest, goal: 14, reward: 40, achieved: () => state.streakBest >= 14 },
    { id: 'streak-thirty', title: 'Thirty-day tradition', description: 'A month of consecutive UTC visits.', condition: 'Reach a 30-day best streak.', progress: () => state.streakBest, goal: 30, reward: 100, achieved: () => state.streakBest >= 30 }
  ];
  const achievementGroups = [
    { title: 'First steps', ids: ['first-visit', 'first-start', 'first-batch', 'first-upgrade'] },
    { title: 'Dumpling collector', ids: ['dumpling-100', 'dumpling-500', 'dumpling-thousand', 'dumpling-5000', 'dumpling-10000'] },
    { title: 'Cooking master', ids: ['starts-ten', 'starts-fifty', 'five-batches', 'ten-batches', 'twenty-five-batches', 'fifty-batches'] },
    { title: 'Kitchen growth', ids: ['upgrade-five', 'upgrade-ten', 'second-pot', 'three-decorations', 'master-kitchen', 'both-burners'] },
    { title: 'Consistency', ids: ['streak-three', 'streak-seven', 'streak-fourteen', 'streak-thirty'] }
  ];
  function totalUpgradeLevels() { return Object.values(state.upgradeLevels).reduce((sum, value) => sum + safeInt(value), 0); }
  function totalUpgradeCount() { return totalUpgradeLevels() + state.upgrades.length; }
  function startedBatchCount() { return state.batches + state.activeBatches.length; }
  function isFirstVisit() {
    const hasDailyActivity = Object.values(state.dailyTasks).some(task => task && (safeInt(task.progress) > 0 || task.claimed === true));
    return !state.joinedAt && state.balance === 0 && state.score === 0 && state.lifetimeDumplings === 0
      && state.batches === 0 && state.activeBatches.length === 0 && state.upgrades.length === 0 && totalUpgradeLevels() === 0
      && state.streakCurrent === 0 && state.streakBest === 0 && !state.streakLastVisitDate && !state.loginRewardDate
      && state.streakRewardClaims.length === 0 && state.taskBatches === 0 && !state.taskClaimedOn
      && state.taskPotsUsed.length === 0 && state.potCollections[1] === 0 && state.potCollections[2] === 0
      && state.levelClaims.length === 0 && state.achievements.length === 0 && !state.lastBatchAt && !state.referralCode
      && !hasDailyActivity;
  }
  function completedDailyTaskCount() { return rules.completedDailyTaskCount(dailyTaskSet(), state.dailyDate === nowDay()); }
  function ensureAchievements() {
    const unlocked = [];
    for (const definition of achievementDefinitions) if (definition.achieved() && !state.achievements.includes(definition.id)) { state.achievements.push(definition.id); unlocked.push(definition); }
    if (unlocked.length) { unlocked.forEach(item => achievementAnimationKinds.set(item.id, 'unlocked')); saveLocalState(); }
    return unlocked;
  }
  function scheduleAchievementNotice(unlocked) {
    if (unlocked.length) setTimeout(() => toast(`Achievement unlocked: ${unlocked[0].title}`), 2600);
  }
  function updateStreakCountdown() {
    const countdown = $('streakCountdown');
    if (countdown) countdown.textContent = rules.utcMidnightCountdown(Date.now());
    $('dailyReset').textContent = countdown.textContent;
  }
  function claimStreakReward() {
    if (serverEconomyEnabled) {
      runEconomyCommand('claim_streak').then(result => {
        if (result?.operation?.status === 'applied') {
          toast(`Streak reward: +${result.operation.result.dumplings} dumplings and ${result.operation.result.tickets || 0} ticket(s).`);
          renderDailyTasks();
        }
      });
      return true;
    }
    const today = nowDay();
    const claim = rules.prepareStreakRewardClaim(state, today);
    if (!claim) return false;
    state.streakRewardClaims = claim.streakRewardClaims;
    state.loginRewardDate = claim.loginRewardDate;
    const ticketsEarned = rules.ticketProgress(state.streakCurrent).daily;
    setTicketBalance(ticketBalance + ticketsEarned);
    addDumplings(claim.amount);
    const unlocked = ensureAchievements();
    saveState(); render();
    toast(`Streak reward: +${claim.amount} dumplings and ${ticketsEarned} ticket(s).`);
    scheduleAchievementNotice(unlocked);
    return true;
  }
  function addDumplings(amount, countForLevel = true) {
    state.balance += amount;
    state.score += amount;
    if (countForLevel) state.lifetimeDumplings += amount;
  }
  function setTicketBalance(amount) {
    ticketBalance = safeInt(amount);
    try { localStorage.setItem(TICKET_STORAGE_KEY, String(ticketBalance)); } catch { /* The server remains the source of truth. */ }
    const counter = $('ticketBalance'); if (counter) counter.textContent = ticketBalance.toLocaleString('en-US');
    const taskCounter = $('taskTicketBalance'); if (taskCounter) taskCounter.textContent = ticketBalance.toLocaleString('en-US');
  }
  function markTaskProgress(id, amount = 1) {
    const task = state.dailyTasks[id];
    if (task) task.progress = Math.min(1_000_000, safeInt(task.progress) + amount);
  }
  function upgradeIcon(id) {
    return `<svg viewBox="0 0 64 64" aria-hidden="true"><use href="#upgrade-${id}" width="64" height="64"/></svg>`;
  }
  function renderLevelledUpgrades() {
    const container = $('upgradeList');
    const bonus = rules.decorationBonus(state.equipped);
    const yieldLabel = levels => {
      const { min, max } = rules.batchDumplingRange(levels, bonus);
      return `${min}–${max}`;
    };
    const currentYield = yieldLabel(state.upgradeLevels);
    const cards = rules.UPGRADE_DEFINITIONS.map(item => {
      const level = state.upgradeLevels[item.id] || 0;
      const maxed = level >= item.maxLevel;
      const cost = maxed ? 0 : rules.upgradeCost(item, level);
      const enough = state.balance >= cost;
      const isStove = item.id === 'good-stove';
      const currentDuration = cookDurationMs();
      const nextLevels = { ...state.upgradeLevels, [item.id]: Math.min(item.maxLevel, level + 1) };
      const nextDuration = isStove ? rules.cookDuration(nextLevels, state.equipped) : null;
      const forecast = maxed || isStove ? '' : `<div class="yield-preview">Dumplings per batch <strong>${currentYield} → ${yieldLabel(nextLevels)}</strong></div>`;
      const currentEffect = isStove
        ? formatCookDurationLabel(currentDuration)
        : level === 0 ? 'Not active' : item.effect(level);
      const nextEffect = maxed ? 'Maximum reached' : isStove
        ? formatCookDurationLabel(nextDuration) : item.effect(level + 1);
      const price = maxed ? '' : `<small class="upgrade-price"><span>COST</span>${dumplingIconMarkup('upgrade-price-icon')} <b>${cost}</b></small>${enough ? '' : `<small class="upgrade-shortfall">Need ${cost - state.balance} more</small>`}`;
      return `<article class="upgrade-card level-card ${maxed ? 'maxed' : enough ? 'can-buy' : 'cannot-buy'}" data-upgrade-id="${item.id}"><div class="upgrade-art level-upgrade-art">${upgradeIcon(item.id)}</div><div class="upgrade-copy"><div class="upgrade-title-row"><h2>${item.name}</h2><span class="level-pill">Lv. ${level}/${item.maxLevel}</span></div><div class="upgrade-level-track" style="--levels:${item.maxLevel}" role="progressbar" aria-label="${item.name} level" aria-valuemin="0" aria-valuemax="${item.maxLevel}" aria-valuenow="${level}"><span style="width:${level / item.maxLevel * 100}%"></span></div><div class="upgrade-effect-pair ${isStove ? 'stove-effect-pair' : ''}"><div><small>NOW</small><b>${currentEffect}</b></div><div class="next-effect"><small>${maxed ? 'STATUS' : `NEXT · LV. ${level + 1}`}</small><b>${nextEffect}</b></div></div>${forecast}</div><div class="upgrade-purchase"><button class="upgrade-button" data-level-upgrade="${item.id}" type="button" aria-label="${maxed ? `${item.name}, maximum level` : `Upgrade ${item.name}`}" ${maxed || !enough ? 'disabled' : ''}>${maxed ? 'MAX' : 'Upgrade'}</button>${price}</div></article>`;
    }).join('');
    const legacyItems = rules.DECORATION_DEFINITIONS;
    const legacy = legacyItems.map(item => {
      const owned = state.upgrades.includes(item.id);
      const equipped = state.equipped.includes(item.id);
      const enough = state.balance >= item.cost;
      const actionLabel = owned ? equipped ? 'REMOVE' : 'EQUIP' : 'Get';
      const price = owned ? `<small class="upgrade-owned-state ${equipped ? 'is-equipped' : ''}">${equipped ? 'Equipped' : 'In your kitchen'}</small>`
        : `<small class="upgrade-price"><span>COST</span>${dumplingIconMarkup('upgrade-price-icon')} <b>${item.cost}</b></small>${enough ? '' : `<small class="upgrade-shortfall">Need ${item.cost - state.balance} more</small>`}`;
      return `<article class="upgrade-card legacy-card ${equipped ? 'equipped' : ''} ${!owned && enough ? 'can-buy' : ''}"><div class="upgrade-art decor-upgrade-art decor-icon-${item.id}">${upgradeIcon(item.id)}</div><div class="upgrade-copy"><div class="upgrade-title-row"><h2>${item.name}</h2></div><p>${item.description}</p><small class="upgrade-effect">${item.effect}</small></div><div class="upgrade-purchase"><button class="upgrade-button" data-upgrade="${item.id}" type="button" aria-label="${owned ? actionLabel + ' ' + item.name : `Get ${item.name}`}" ${!owned && !enough ? 'disabled' : ''}>${actionLabel}</button>${price}</div></article>`;
    }).join('');
    const ownedExtras = legacyItems.filter(item => state.upgrades.includes(item.id)).length;
    const showGear = document.querySelector('[aria-controls="gear"]').getAttribute('aria-pressed') === 'true';
    container.innerHTML = `
      <section id="tools" ${showGear ? 'hidden' : ''}>
        <div class="upgrade-group-heading"><h2>Improve every batch</h2><small>${rules.UPGRADE_DEFINITIONS.length} upgrades</small></div>
        <div class="upgrade-card-list">${cards}</div>
      </section>
      <section id="gear" class="upgrade-extras" ${showGear ? '' : 'hidden'}>
        <div class="upgrade-extra-heading"><h2>One-time upgrades</h2><small>${ownedExtras}/${legacyItems.length} owned</small></div>
        <div class="upgrade-card-list">${legacy}</div>
      </section>`;
  }
  function renderDailyTasks() {
    const today = nowDay();
    const canClaimToday = rules.canClaimStreakReward(state.streakLastVisitDate, state.streakRewardClaims, today)
      && state.dailyDate === today;
    const rewardClaimedToday = state.streakRewardClaims.includes(rules.streakClaimKey(today));
    const clockBehind = rules.validUtcDay(state.dailyDate) && nowDay() < state.dailyDate;
    const todayReward = rules.streakRewardAmount(state.streakCurrent);
    const { daily: ticketsToday, nextDay, nextDaily, progress } = rules.ticketProgress(state.streakCurrent);
    $('ticketToday').textContent = `+${ticketsToday} ${ticketsToday === 1 ? 'ticket' : 'tickets'} · ${rewardClaimedToday ? 'Collected' : canClaimToday ? 'Claim in Daily' : 'Daily reward'}`;
    $('ticketMilestone').textContent = nextDay === null ? 'Maximum · 5 tickets per day' : `Day ${nextDay} · ${nextDaily} tickets per day`;
    $('ticketProgress').value = progress;
    $('ticketChance').textContent = `${rules.BATCH_TICKET_CHANCE * 100}% base chance of 1 extra ticket per batch collected.`;
    const nextReward = rules.streakRewardAmount(state.streakCurrent + 1);
    const streakDay = Math.max(1, state.streakCurrent);
    const weekStart = streakDay - (streakDay - 1) % 7;
    $('rewardWeek').innerHTML = Array.from({ length: 7 }, (_, offset) => {
      const day = weekStart + offset;
      const date = new Date(`${today}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + day - streakDay);
      const collected = state.streakRewardClaims.includes(rules.streakClaimKey(date.toISOString().slice(0, 10)));
      const label = day === streakDay ? 'Today' : `Day ${day}`;
      const amount = rules.streakRewardAmount(day);
      return `<li ${day === streakDay ? 'aria-current="date"' : ''} aria-label="${label}: ${amount} dumplings${collected ? ', collected' : ''}"><span>${label}</span>${collected ? '<b>✓</b>' : dumplingIconMarkup('week-icon')}<strong>+${amount}</strong></li>`;
    }).join('');
    $('streakCurrentDays').textContent = state.streakCurrent.toLocaleString('en-US');
    $('streakBestDays').textContent = `Best streak: ${state.streakBest} ${state.streakBest === 1 ? 'day' : 'days'}`;
    $('streakTodayReward').innerHTML = `+${todayReward} ${dumplingIconMarkup('reward-dumpling-icon')} · ${ticketsToday} ${ticketIconMarkup('reward-ticket-icon')}`;
    $('streakRewardLabel').textContent = rewardClaimedToday ? 'REWARD RECEIVED' : "TODAY'S REWARD";
    $('streakRewardMessage').textContent = clockBehind
      ? 'Your device date is earlier than the last recorded game day.'
      : rewardClaimedToday ? `Reward received: +${todayReward} dumplings and ${ticketsToday} ticket${ticketsToday === 1 ? '' : 's'}.`
      : canClaimToday ? `Claim +${todayReward} dumplings and ${ticketsToday} ticket${ticketsToday === 1 ? '' : 's'}.` : 'Today’s visit has not been recorded yet.';
    const tomorrowTickets = rules.ticketProgress(state.streakCurrent + 1).daily;
    $('streakNextReward').textContent = `Next: +${nextReward} dumplings · ${tomorrowTickets} ticket${tomorrowTickets === 1 ? '' : 's'}`;
    $('streakNextReward').hidden = !rewardClaimedToday || clockBehind;
    $('streakCountdownWrap').hidden = !rewardClaimedToday || clockBehind;
    $('claimStreakButton').disabled = !canClaimToday;
    const streakKey = `${state.dailyDate}:${rewardClaimedToday}`;
    if ($('dailyStreak').dataset.key !== streakKey) {
      $('dailyStreak').open = !rewardClaimedToday;
      $('dailyStreak').dataset.key = streakKey;
    }
    $('streakTitle').textContent = `Day ${state.streakCurrent} · ${rewardClaimedToday ? 'Reward collected' : 'Daily streak'}`;
    $('claimStreakButton').textContent = canClaimToday ? 'Claim reward' : clockBehind ? 'Check device date' : rewardClaimedToday ? 'Reward received' : 'Visit today';
    $('claimStreakButton').classList.toggle('streak-reward-claimed', rewardClaimedToday && !clockBehind);
    updateStreakCountdown();
    const tasks = dailyTaskSet();
    const finished = tasks.filter(task => task.claimed || task.progress >= task.goal).length;
    $('dailySummary').textContent = `Today · ${finished} of ${tasks.length} complete`;
    const available = tasks.filter(task => rules.taskClaimAllowed(task) && !task.auto);
    $('claimDaily').hidden = available.length < 2;
    $('dailyReady').textContent = available.length
      ? `${available.reduce((total, task) => total + task.reward, 0)} dumplings ready to collect`
      : finished === tasks.length ? 'All daily rewards collected' : `${tasks.length - finished} remaining`;
    $('dailyMeter').max = tasks.length;
    $('dailyMeter').value = finished;
    const priority = task => task.claimed ? 2 : task.progress >= task.goal ? 0 : 1;
    tasks.sort((first, second) => priority(first) - priority(second));
    const current = rules.playerLevel(state.score);
    const general = generalTaskSet(current).concat(clubGoals.filter(task => task.tag === 'FRIENDS'));
    const milestone = clubGoals.find(task => task.tag === 'FRIENDS');
    $('inviteGoal').hidden = !milestone;
    if (milestone) {
      $('inviteTarget').textContent = `Friends · ${milestone.progress} / ${milestone.goal}`;
      $('invitePrize').textContent = `+${milestone.reward} dumplings`;
      $('inviteMeter').max = milestone.goal;
      $('inviteMeter').value = milestone.progress;
      $('inviteClaim').hidden = !rules.taskClaimAllowed(milestone);
      $('inviteClaim').dataset.claimTask = milestone.id;
    }
    const pending = rules.LEVEL_THRESHOLDS.findIndex((goal, index) => index > 0 && index < current && !state.levelClaims.includes(index + 1)) + 1;
    $('generalSummary').textContent = current === rules.LEVEL_THRESHOLDS.length ? 'Maximum level reached' : `Level ${current}`;
    $('generalMeter').max = rules.LEVEL_THRESHOLDS.length;
    $('generalMeter').value = current;
    const claim = $('claimLevelReward');
    claim.hidden = !pending;
    if (pending) {
      claim.dataset.claimTask = `level-${pending}`;
      claim.textContent = `Claim level reward · +${rules.levelReward(pending)} dumplings`;
    } else delete claim.dataset.claimTask;
    renderTaskList('taskList', tasks);
    renderTaskList('generalTaskList', general);
    const weekly = clubGoals.filter(task => task.tag === 'WEEKLY');
    $('weeklyGoals').hidden = !weekly.length;
    $('weekCount').textContent = `${weekly.length} left`;
    renderTaskList('weeklyList', weekly);
    renderTaskList('bonusList', clubGoals.filter(task => task.tag === 'DAILY BONUS'));
    const dailyReady = canClaimToday || available.length > 0 || clubGoals.some(task => task.tag !== 'FRIENDS' && rules.taskClaimAllowed(task));
    const generalReady = Boolean(pending) || general.some(task => rules.taskClaimAllowed(task));
    document.querySelector('[aria-controls="daily"]').classList.toggle('has-reward', dailyReady);
    document.querySelector('[aria-controls="general"]').classList.toggle('has-reward', generalReady);
    $('taskDot').hidden = !dailyReady && !generalReady;
    setTicketBalance(ticketBalance);
  }

  async function loadClubGoals() {
    if (!serverEconomyEnabled) return;
    const request = ++clubRequest;
    try {
      const { rows } = await postToCloud({ action: 'club_goals', initData: telegramInitData });
      if (request !== clubRequest) return;
      const titles = {
        'daily-arcade': ['DAILY BONUS', 'Finish a free round', 'Optional · Not required for your daily ticket.'],
        'weekly-arcade': ['WEEKLY', 'Play 15 rounds', 'Complete free Arcade rounds this week.'],
        'weekly-kitchen': ['WEEKLY', 'Collect 10 batches', 'Both pots count towards your goal.']
      };
      clubGoals = rows.map(row => {
        if (!rules.validClubGoal(row)) throw new Error('Invalid goal');
        const { goal_id: id, period, target: goal, reward, progress } = row;
        const [tag, title, description] = /^invite-(1|3|5|10)$/.test(id)
          ? ['FRIENDS', `Invite ${goal} friend${goal === 1 ? '' : 's'}`, 'Friends count after their first batch.'] : titles[id];
        return { tag, title, description, id, period, goal, reward, progress: Math.min(progress, goal) };
      });
      $('clubStatus').textContent = '';
      renderDailyTasks();
    } catch {
      if (request !== clubRequest) return;
      clubGoals = [];
      renderDailyTasks();
      $('clubStatus').textContent = 'Bonus goals unavailable. Reopen Tasks to retry.';
    }
  }
  async function showRanking(weekly) {
    const request = ++rankRequest;
    $('weekRank').setAttribute('aria-pressed', String(weekly));
    $('allRank').setAttribute('aria-pressed', String(!weekly));
    $('rankRows').replaceChildren();
    $('rankStatus').textContent = serverEconomyEnabled ? 'Loading standings…' : 'Open the game in Telegram with a server profile to compete.';
    if (!serverEconomyEnabled) return;
    try {
      const { rows } = await postToCloud({ action: 'club_ranking', weekly, initData: telegramInitData });
      if (request !== rankRequest) return;
      const own = rows.find(row => row.mine);
      $('rankStatus').textContent = own ? `Your rank: #${own.standing} · ${own.batches} collected` : 'Collect a batch to join the ranking.';
      for (const row of rows) {
        const item = document.createElement('li');
        item.classList.toggle('mine', row.mine);
        item.textContent = `#${row.standing}   ${row.mine ? 'You' : 'Chef'}`;
        const count = document.createElement('b');
        count.textContent = String(row.batches);
        item.append(count);
        $('rankRows').append(item);
      }
    } catch {
      if (request === rankRequest) $('rankStatus').textContent = 'Rankings unavailable. Tap a period to retry.';
    }
  }
  function generalTaskSet(current) {
    const goal = rules.LEVEL_THRESHOLDS[current];
    if (goal === undefined) return [];
    const level = current + 1;
    return [{ id:`level-${level}`, title:`Reach level ${level}`, description:`Earn ${goal.toLocaleString('en-US')} total score.`,
      reward:rules.levelReward(level), progress:state.score, claimed:false, goal, levelTask:true }];
  }

  function renderTaskList(listId, tasks) {
    $(listId).innerHTML = tasks.map(task => {
      const complete = task.progress >= task.goal;
      const label = task.claimed ? task.auto ? 'Added today' : 'Collected' : complete ? 'Collect reward' : 'In progress';
      const practice = task.id === 'upgrade' && !complete;
      const shownGoal = practice ? 2 : task.goal;
      const shownProgress = Math.min(practice ? rules.dailyTaskProgress('collect-two', state.dailyTaskVariant, state.dailyTasks) : task.progress, shownGoal);
      const progressPercent = shownProgress / shownGoal * 100;
      const progressLabel = practice ? `${shownProgress} / 2 batches` : task.levelTask ? `${task.progress.toLocaleString('en-US')} / ${task.goal.toLocaleString('en-US')} total score` : complete ? task.claimed ? 'Reward collected' : 'Complete · reward ready' : `${task.progress.toLocaleString('en-US')} / ${task.goal.toLocaleString('en-US')}`;
      return `<article class="task-card ${task.claimed || complete ? 'task-complete' : ''}"><div class="task-icon" aria-hidden="true">${taskIllustration(task)}</div><div class="task-copy"><span class="task-tag">${task.levelTask ? 'LEVEL MILESTONE' : task.tag || 'DAILY'}</span><h2>${task.title}</h2><p>${task.description}</p><div class="task-progress" role="progressbar" aria-label="${task.title}" aria-valuemin="0" aria-valuemax="${shownGoal}" aria-valuenow="${shownProgress}"><span style="width:${progressPercent}%"></span></div><small>${progressLabel}</small></div><div class="task-reward"><b>${task.auto ? 'AUTO' : `+${task.reward}`}</b><small>${task.auto ? 'visit' : 'dumplings'}</small><button class="task-claim" type="button" data-claim-task="${task.id}" ${task.claimed || !complete || task.auto ? 'disabled' : ''}>${label}</button></div></article>`;
    }).join('');
  }
  function drawArcadeBomb(ctx) {
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#ffcb79'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(2, -14); ctx.quadraticCurveTo(3, -23, 11, -20); ctx.stroke();
    ctx.fillStyle = '#ff865d'; ctx.fillRect(-3, -17, 10, 6);
    ctx.save(); ctx.translate(11, -20);
    ctx.shadowColor = '#ff6b39'; ctx.shadowBlur = 7; ctx.fillStyle = '#fff2a1';
    ctx.fill(new Path2D('M0 -6 L1.6 -1.6 6 0 1.6 1.6 0 6 -1.6 1.6 -6 0 -1.6 -1.6Z'));
    ctx.restore();
    const shell = ctx.createRadialGradient(-6, -9, 0, 0, 0, 16);
    shell.addColorStop(0, '#836a94'); shell.addColorStop(.6, '#453454'); shell.addColorStop(1, '#1e1935');
    ctx.fillStyle = shell; ctx.strokeStyle = '#ff897c'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#ffe0c4';
    ctx.beginPath(); ctx.arc(0, 0, 11.5, 3.78, 4.31); ctx.stroke();
    ctx.strokeStyle = '#fff4cc'; ctx.lineWidth = 3;
    ctx.stroke(new Path2D('M-8 -3 L-3 0 M8 -3 L3 0'));
    ctx.strokeStyle = '#ff9288'; ctx.lineWidth = 2;
    ctx.stroke(new Path2D('M-10 3h2 M8 3h2 M-3 7Q0 3 3 7'));
  }
  function arcadeHitIndex(objects, tapX, tapY, touch) {
    let bestIndex = -1;
    let nearest = Infinity;
    objects.forEach((item, index) => {
      const distance = Math.hypot(item.x - tapX, item.y - tapY);
      const radius = item.type === 'bomb' ? 16 : item.type === 'ice' ? 17 : 15;
      const padding = item.type === 'bomb' ? 0 : touch ? 10 : 4;
      if (distance <= radius + padding && distance <= nearest) {
        nearest = distance;
        bestIndex = index;
      }
    });
    return bestIndex;
  }
  function drawArcade(now) {
    if (arcade.suspended !== null) return;
    const canvas = $('arcadeCanvas');
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
      const previousWidth = arcadeCanvasWidth || rect.width;
      if (arcade.running && previousWidth > 0 && rect.width > 0 && previousWidth !== rect.width) {
        const ratio = rect.width / previousWidth;
        arcade.objects.forEach(item => { item.x = Math.min(rect.width - 15, Math.max(15, item.x * ratio)); });
        arcade.effects.forEach(effect => { effect.x = Math.min(rect.width - 15, Math.max(15, effect.x * ratio)); });
      }
      canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
      if (rect.width > 0) arcadeCanvasWidth = rect.width;
    }
    const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = rect.width, h = rect.height;
    ctx.clearRect(0, 0, w, h);
    if (arcade.frozenUntil && now >= arcade.frozenUntil) {
      arcade.pausedMs += arcade.frozenUntil - arcade.freezeStartedAt;
      arcade.frozenUntil = 0;
      arcade.freezeStartedAt = 0;
      $('arcadeStatus').textContent = 'Tap dumplings · bombs halve your score · ice stops time';
    }
    const frozen = arcade.frozenUntil > now;
    const activeFreezeMs = frozen ? now - arcade.freezeStartedAt : 0;
    const remaining = arcade.running ? Math.max(0, 30_000 - (now - arcade.startedAt - arcade.pausedMs - activeFreezeMs)) : 30_000;
    $('arcadeTimer').textContent = `00:${String(Math.ceil(remaining / 1000)).padStart(2, '0')}`;
    $('arcadeScore').textContent = `${arcade.score} dumpling${arcade.score === 1 ? '' : 's'}`;
    if ($('arcadeFreezeOverlay').hidden === frozen) {
      $('arcadeFreezeOverlay').hidden = !frozen;
      $('arcadeFrost').classList.toggle('is-frozen', frozen);
    }
    for (const item of arcade.objects) {
      ctx.save(); ctx.translate(item.x, item.y);
      ctx.rotate(item.type === 'bomb' ? .22 * Math.sin(item.spin) : item.spin);
      if (item.type === 'dumpling') {
        ctx.translate(-20, -20);
        ctx.fillStyle = '#f6d69d'; ctx.strokeStyle = '#d5a469'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(5, 23); ctx.bezierCurveTo(6, 13, 12, 7, 20, 7); ctx.bezierCurveTo(28, 7, 34, 13, 35, 23); ctx.bezierCurveTo(32, 30, 26, 33, 20, 33); ctx.bezierCurveTo(14, 33, 8, 30, 5, 23); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = '#fff0d3'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(6, 22); ctx.bezierCurveTo(10, 24, 13, 25, 20, 25); ctx.bezierCurveTo(27, 25, 31, 24, 34, 22); ctx.stroke();
      } else if (item.type === 'bomb') {
        drawArcadeBomb(ctx);
      } else {
        // A clean six-point snowflake, in the same blue-cyan palette as the freeze effect.
        ctx.shadowColor = '#69d9ff'; ctx.shadowBlur = 10;
        ctx.strokeStyle = '#d9f8ff'; ctx.lineWidth = 3.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (let arm = 0; arm < 6; arm++) {
          ctx.save(); ctx.rotate(arm * Math.PI / 3);
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -15);
          ctx.moveTo(0, -8); ctx.lineTo(-4.2, -12.2);
          ctx.moveTo(0, -8); ctx.lineTo(4.2, -12.2);
          ctx.stroke(); ctx.restore();
        }
        ctx.shadowBlur = 0;
        const snowCenter = ctx.createRadialGradient(-2, -3, 1, 0, 0, 6);
        snowCenter.addColorStop(0, '#ffffff'); snowCenter.addColorStop(.55, '#a9efff'); snowCenter.addColorStop(1, '#47aee8');
        ctx.fillStyle = snowCenter; ctx.strokeStyle = '#3288c2'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(0, 0, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    }
    arcade.effects = arcade.effects.filter(effect => now - effect.startedAt < 620);
    for (const effect of arcade.effects) {
      const progress = Math.min(1, (now - effect.startedAt) / 620);
      ctx.save(); ctx.globalAlpha = 1 - progress; ctx.textAlign = 'center'; ctx.font = '900 14px Nunito, system-ui, sans-serif';
      ctx.shadowColor = '#07182c'; ctx.shadowBlur = 5; ctx.fillStyle = effect.color;
      ctx.fillText(effect.label, effect.x, effect.y - progress * 28); ctx.restore();
    }
    if (arcade.running) {
      const dt = frozen ? 0 : Math.min(.04, (now - (arcade.lastTime || now)) / 1000) * rules.arcadePace(remaining);
      if (!frozen && now - arcade.lastSpawn > 460) { arcade.lastSpawn = now; const roll = Math.random(); arcade.objects.push({ x: Math.random() * (w - 30) + 15, y: -18, type: roll < .86 ? 'dumpling' : roll < .95 ? 'bomb' : 'ice', speed: 90 + Math.random() * 85, spin: Math.random() * 6, drift: (Math.random() - .5) * 28 }); }
      arcade.lastTime = now;
      if (!frozen) arcade.objects = arcade.objects.filter(item => {
        item.y += item.speed * dt;
        item.x = Math.max(20, Math.min(w - 20, item.x + item.drift * dt));
        item.spin += dt * .7;
        return item.y < h + 24;
      });
      if (remaining <= 0) { finishArcade(); return; }
      arcade.frame = requestAnimationFrame(drawArcade);
    }
  }
  function restoreArcadeReward() {
    try {
      const saved = JSON.parse(localStorage.getItem(PENDING_ARCADE_KEY));
      if (!saved || typeof saved.sessionId !== 'string' || !Number.isSafeInteger(saved.score) || saved.score < 0 || saved.score > 80) return;
      arcade.sessionId = saved.sessionId;
      arcade.score = saved.score;
      finishArcade();
    } catch {}
  }
  function clearArcadeReward() {
    arcade.sessionId = null;
    try { localStorage.removeItem(PENDING_ARCADE_KEY); } catch {}
  }
  async function finishArcade() {
    arcade.running = false; cancelAnimationFrame(arcade.frame); $('arcadeFreezeOverlay').hidden = true;
    $('arcadeFrost').classList.remove('is-frozen');
    arcade.objects = []; arcade.effects = [];
    $('arcadePlayfield').hidden = true;
    $('screen-arcade').querySelector('.arcade-hud').hidden = true;
    $('arcadeOverlay').hidden = true;
    $('arcadeFooter').hidden = true;
    $('arcadeResult').hidden = false;
    $('roundStats').textContent = arcade.caught || arcade.bombs || arcade.freezes
      ? `Caught ${arcade.caught} · Combo ×${arcade.bestCombo} · Ice ${arcade.freezes} · ${arcade.bombs ? `Bombs ${arcade.bombs}` : 'Perfect!'}` : '';
    $('arcadeResultTitle').textContent = arcade.score ? 'Nice catching, chef!' : 'Time for another round?';
    $('arcadeFinalReward').innerHTML = `+${arcade.score} ${dumplingIconMarkup('arcade-final-dumpling')}`;
    $('arcadeResultText').textContent = `You caught ${arcade.score} dumpling${arcade.score === 1 ? '' : 's'}.`;
    $('arcadeResultStatus').textContent = 'Saving your reward…';
    $('arcadeAgainButton').disabled = true;
    $('arcadeRetrySaveButton').hidden = true;
    try {
      if (serverEconomyEnabled && arcade.sessionId) {
        try { localStorage.setItem(PENDING_ARCADE_KEY, JSON.stringify({ sessionId: arcade.sessionId, score: arcade.score })); } catch {}
        await retryArcadeSave();
        return;
      } else {
        addDumplings(arcade.score); saveState(); render();
      }
      $('arcadeResultText').textContent = `${arcade.score} dumpling${arcade.score === 1 ? '' : 's'} added to your kitchen.`;
      recordRound(arcade.score);
      $('arcadeResultStatus').textContent = 'Reward saved · Free to play';
      arcade.sessionId = null;
    } catch (error) {
      $('arcadeResultTitle').textContent = 'Reward could not be saved';
      $('arcadeResultText').textContent = 'Your round is complete. Try again when your connection is back.';
      $('arcadeResultStatus').textContent = error.message;
      $('arcadeRetrySaveButton').hidden = false;
      $('arcadeAgainButton').disabled = serverEconomyEnabled;
    }
    if (!$('arcadeRetrySaveButton').hidden) return;
    $('arcadeAgainButton').disabled = false;
  }
  async function retryArcadeSave() {
    if (arcade.running || arcade.sessionId == null || $('arcadeRetrySaveButton').disabled) return;
    const sessionId = arcade.sessionId;
    const score = arcade.score;
    $('arcadeRetrySaveButton').disabled = true;
    $('arcadeResultStatus').textContent = 'Retrying reward save…';
    try {
      const result = await postToCloud({ action: 'finish_arcade', initData: telegramInitData, sessionId, score });
      if (result.ok !== true || !result.state) throw new Error(result.error || 'Arcade reward unavailable');
      applyServerState(result);
      clearArcadeReward();
      $('arcadeResultTitle').textContent = score ? 'Nice catching, chef!' : 'Time for another round?';
      $('arcadeResultText').textContent = `${score} dumpling${score === 1 ? '' : 's'} added to your kitchen.`;
      recordRound(score);
      loadClubGoals();
      $('arcadeResultStatus').textContent = 'Reward saved';
      $('arcadeRetrySaveButton').hidden = true;
      $('arcadeAgainButton').disabled = false;
    } catch (error) {
      const rejected = error.status === 400 || error.message === 'session_unavailable' || error.message === 'invalid_score';
      if (rejected) clearArcadeReward();
      $('arcadeResultTitle').textContent = rejected ? 'Round unavailable' : 'Reward pending';
      $('arcadeResultStatus').textContent = rejected ? 'Round expired or invalid. Start a new game.' : error.message;
      $('arcadeRetrySaveButton').hidden = rejected;
      $('arcadeAgainButton').disabled = !rejected;
      if (!document.body.classList.contains('arcade-open')) toast(rejected ? 'Arcade round unavailable.' : 'Open Arcade to retry your reward.');
    } finally {
      $('arcadeRetrySaveButton').disabled = false;
    }
  }
  function recordRound(score) {
    if (score <= bestScore) return;
    bestScore = score;
    $('arcadeResultTitle').textContent = 'New personal best!';
    $('personalBest').textContent = String(bestScore);
    try { localStorage.setItem(`${STORAGE_KEY}:best`, String(bestScore)); } catch {}
  }
  function playFeedback(type) {
    try {
      if ($('haptics').checked && telegramWebApp?.isVersionAtLeast?.('6.1')) telegramWebApp.HapticFeedback?.impactOccurred(type === 'bomb' ? 'heavy' : 'light');
      if (!$('sounds').checked || !audioContext) return;
      const tone = audioContext.createOscillator();
      const volume = audioContext.createGain();
      const start = audioContext.currentTime;
      tone.frequency.value = type === 'bomb' ? 140 : type === 'ice' ? 970 : 520 + Math.min(10, arcade.combo) * 26;
      volume.gain.setValueAtTime(0.045, start);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
      tone.connect(volume).connect(audioContext.destination);
      tone.start(); tone.stop(start + 0.13);
    } catch {}
  }
  async function startArcade() {
    if (arcade.running || arcadeStarting) return;
    if (serverEconomyEnabled && arcade.sessionId != null) return;
    if ($('sounds').checked) {
      try { audioContext ||= new AudioContext(); audioContext.resume().catch(() => {}); } catch {}
    }
    arcadeStarting = true;
    $('arcadeBackButton').disabled = true;
    $('arcadeAgainButton').disabled = true;
    $('arcadeStartButton').disabled = true; $('arcadeStatus').textContent = 'Starting a free game…';
    let sessionId = null;
    if (serverEconomyEnabled) {
      try {
        const result = await postToCloud({ action: 'start_arcade', initData: telegramInitData });
        if (result.ok !== true || typeof result.session_id !== 'string') throw new Error(result.error || 'Arcade unavailable');
        sessionId = result.session_id;
      } catch (error) {
        $('arcadeAgainButton').disabled = false;
        $('arcadeStartButton').disabled = false; $('arcadeStatus').textContent = error.message;
        $('arcadeResultStatus').textContent = error.message;
        arcadeStarting = false;
        $('arcadeBackButton').disabled = false;
        return;
      }
    }
    arcadeStarting = false;
    $('arcadeBackButton').disabled = false;
    arcade = { ...freshRound(), running: true, startedAt: performance.now(), sessionId };
    if (document.hidden) arcade.suspended = Date.now();
    $('arcadeResult').hidden = true; $('arcadePlayfield').hidden = false;
    $('screen-arcade').querySelector('.arcade-hud').hidden = false; $('arcadeFooter').hidden = false;
    $('arcadeOverlay').hidden = true; $('arcadeStartButton').disabled = true; $('arcadeStartButton').textContent = 'Playing…';
    $('arcadeStatus').textContent = 'Tap dumplings · bombs halve your score · ice stops time';
    arcade.frame = requestAnimationFrame(drawArcade);
  }
  function tapArcadeItem(event) {
    if (!arcade.running || arcade.suspended !== null) return;
    const rect = $('arcadeCanvas').getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    const hitIndex = arcadeHitIndex(arcade.objects, x, y, event.pointerType === 'touch');
    if (hitIndex < 0) return;
    const [item] = arcade.objects.splice(hitIndex, 1);
    let feedbackLabel = '';
    let feedbackColor = '#fff0bd';
    if (item.type === 'dumpling') {
      arcade.score++; arcade.caught++; arcade.combo++;
      arcade.bestCombo = Math.max(arcade.bestCombo, arcade.combo);
      feedbackLabel = arcade.combo % 5 === 0 ? `×${arcade.combo} combo` : '+1';
    }
    else if (item.type === 'bomb') {
      arcade.combo = 0; arcade.bombs++;
      arcade.score = Math.floor(arcade.score / 2);
      feedbackLabel = 'HALF LOST'; feedbackColor = '#ff9d91';
      $('arcadeStatus').textContent = 'Bomb! Half of your collected dumplings were lost.';
      const screen = $('screen-arcade');
      screen.classList.remove('screen-shake');
      requestAnimationFrame(() => screen.classList.add('screen-shake'));
      setTimeout(() => screen.classList.remove('screen-shake'), 480);
    } else if (arcade.frozenUntil <= performance.now()) {
      arcade.freezes++;
      arcade.freezeStartedAt = performance.now();
      arcade.frozenUntil = arcade.freezeStartedAt + 2500;
      feedbackLabel = 'TIME FROZEN'; feedbackColor = '#9deaff';
      $('arcadeStatus').textContent = 'Time frozen! Tap the stopped dumplings.';
    }
    if (feedbackLabel) playFeedback(item.type);
    arcade.effects.push({ x: item.x, y: item.y, label: feedbackLabel, color: feedbackColor, startedAt: performance.now() });
    $('arcadeScore').textContent = `${arcade.score} dumpling${arcade.score === 1 ? '' : 's'}`;
    const scoreElement = $('arcadeScore'); scoreElement.classList.remove('score-pop');
    requestAnimationFrame(() => scoreElement.classList.add('score-pop'));
    setTimeout(() => scoreElement.classList.remove('score-pop'), 300);
  }
  let arcadeFullscreen = null;
  function enterArcadeFullscreen() {
    const phone = /iPhone|iPod|Android.*Mobile/i.test(navigator.userAgent);
    if (!phone) return;
    if (telegramWebApp?.initData) {
      if (!['ios', 'android', 'android_x'].includes(telegramWebApp.platform) ||
          !telegramWebApp.isVersionAtLeast?.('8.0')) return;
      if (!telegramWebApp.isFullscreen) {
        telegramWebApp.requestFullscreen();
        arcadeFullscreen = 'telegram';
      }
    } else if (document.fullscreenEnabled && !document.fullscreenElement) {
      const screen = $('screen-arcade');
      screen.requestFullscreen().then(() => {
        if (!screen.classList.contains('active') && document.fullscreenElement === screen) {
          document.exitFullscreen().catch(() => {});
        }
      }).catch(() => {});
    }
  }
  function showArcadeScreen() {
    document.querySelectorAll('.screen').forEach(screen => screen.classList.toggle('active', screen.dataset.screen === 'arcade'));
    document.body.classList.add('arcade-open');
    enterArcadeFullscreen();
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (!arcade.running && arcade.sessionId == null) resetArcadeToReady();
    if (!arcade.running) drawArcade(performance.now());
  }
  function resetArcadeToReady() {
    cancelAnimationFrame(arcade.frame);
    arcade = freshRound();
    $('arcadeFrost').classList.remove('is-frozen');
    $('arcadeFreezeOverlay').hidden = true;
    $('screen-arcade').classList.remove('screen-shake');
    $('arcadeTimer').textContent = '00:30';
    $('arcadeScore').textContent = '0 dumplings';
    $('arcadeResult').hidden = true;
    $('arcadePlayfield').hidden = false;
    $('screen-arcade').querySelector('.arcade-hud').hidden = false;
    $('arcadeFooter').hidden = false;
    $('arcadeOverlay').hidden = false;
    $('arcadeStartButton').disabled = false;
    $('arcadeStartButton').textContent = 'Start game';
    $('arcadeStatus').textContent = `Free to play · Best on device: ${bestScore}`;
    $('arcadeRetrySaveButton').hidden = true;
    $('arcadeAgainButton').disabled = false;
  }
  function returnToTasks() {
    if (arcadeStarting) return;
    if (arcade.running) {
      if (!window.confirm('Leave this round? Your points for this round will be lost.')) return;
      resetArcadeToReady();
    }
    if (arcadeFullscreen === 'telegram' && telegramWebApp.isFullscreen) telegramWebApp.exitFullscreen();
    arcadeFullscreen = null;
    if (document.fullscreenElement === $('screen-arcade')) document.exitFullscreen().catch(() => {});
    document.querySelectorAll('.screen').forEach(screen => screen.classList.toggle('active', screen.dataset.screen === 'tasks'));
    document.body.classList.remove('arcade-open');
    window.scrollTo({ top: 0, behavior: 'instant' });
    loadClubGoals();
  }
  function taskIllustration(task) {
    const art = task.levelTask || task.tag || task.id.startsWith('level-')
      ? '<path d="m12 2.8 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3L2.9 9.4l6.3-.9L12 2.8Z"/>'
      : ({
        cook: '<ellipse cx="6.5" cy="16.2" rx="4.9" ry="1.9"/><ellipse cx="17.5" cy="16.2" rx="4.9" ry="1.9"/><path d="M4.8 15.8c.2-1.1-.3-1.7-.7-2.6-.5-1.1-.4-2.1.2-3.1m2 5.7c.1-1.2-.3-2-.4-3.1-.1-1.3.5-2.3.7-3.4m2 6.5c-.2-1.1.2-1.9.1-2.9-.1-1.3-.6-2.1-.2-3.4m6.5 6.5c-.2-1.1.2-1.9.1-2.9-.1-1.3-.6-2.1-.2-3.4m2 6.3c-.1-1.2-.3-2-.4-3.1-.1-1.3.5-2.3.7-3.4m2 6.5c.2-1.1-.3-1.7-.7-2.6-.5-1.1-.4-2.1.2-3.1"/>',
        collect: '<path d="M3 14c.5-3.4 3-6 6-6s5.5 2.6 6 6c-1.4 3.4-3.7 5-6 5s-4.6-1.6-6-5Z"/><path d="M3.7 13c3.3 1.6 7.3 1.6 10.6 0M10 10c.5-3.4 3-6 6-6s5.5 2.6 6 6c-1.4 3.4-3.7 5-6 5"/><path d="M10.7 9c3.3 1.6 7.3 1.6 10.6 0"/>',
        'collect-dumplings': '<g transform="translate(2 0)"><path d="M3 14c.7-3.7 3.5-6 7-6s6.3 2.3 7 6c-1.7 3.5-4.3 5-7 5s-5.3-1.5-7-5Z"/><path d="M3.8 13c3.8 1.7 8.4 1.7 12.4 0M6 10c1.2-1.1 2.5-1.8 4-2"/></g>',
        upgrade: '<path d="m13 2-8 12h6l-1 8 9-12h-6l1-8Z"/>',
        'two-pots': '<path d="M4 11h16l-1.2 8H5.2L4 11Z"/><path d="M3 11h18M8 8.5h2m4 0h2"/><path d="m9 15 2 2 4-4"/>',
        login: '<path d="M12 3v9m0 0 4-4m-4 4L8 8"/><path d="M5 14v5h14v-5"/>',
      }[task.id] || '<path d="m5 12 4 4L19 6"/>');
    return `<svg viewBox="0 0 24 24" focusable="false">${art}</svg>`;
  }
  function dailyTaskSet() {
    const variant = rules.dailyTaskVariant(state.dailyTaskVariant);
    const progress = id => rules.dailyTaskProgress(id, state.dailyTaskVariant, state.dailyTasks);
    const collectTask = variant.collectMode === 'start-and-collect'
      ? { id:'collect', title:'Keep the kitchen rhythm', description:'Start a batch and collect a finished batch today.', reward:5, progress:progress('collect'), claimed:state.dailyTasks.collect.claimed, goal:variant.collectGoal }
      : { id:'collect', title:variant.collectGoal > 1 ? 'Collect two fresh batches' : 'Collect a fresh batch', description:`Finish cooking and collect ${variant.collectGoal > 1 ? 'two batches' : 'one batch'} today.`, reward:5, progress:progress('collect'), claimed:state.dailyTasks.collect.claimed, goal:variant.collectGoal };
    const dumplingTask = variant.dumplingMode === 'batch-count'
      ? { id:'collect-dumplings', title:'Collect from two batches', description:'Collect finished batches twice today.', reward:10, progress:progress('collect-dumplings'), claimed:state.dailyTasks['collect-dumplings'].claimed, goal:variant.dumplingGoal }
      : { id:'collect-dumplings', title:`Gather ${variant.dumplingGoal} dumplings`, description:'Count dumplings from finished batches today.', reward:10, progress:progress('collect-dumplings'), claimed:state.dailyTasks['collect-dumplings'].claimed, goal:variant.dumplingGoal };
    const tasks = [
      { id:'cook', title:variant.cookGoal > 1 ? 'Start two batches' : 'Start a batch', description:`Put ${variant.cookGoal > 1 ? 'two batches' : 'a batch'} of dumplings on the stove today.`, reward:rules.DAILY_TASK_REWARDS.cook, progress:progress('cook'), claimed:state.dailyTasks.cook.claimed, goal:variant.cookGoal },
      collectTask,
      dumplingTask,
      { id:'upgrade', title:'Kitchen practice', description:'Buy an upgrade or decoration, or collect two batches today.', reward:rules.DAILY_TASK_REWARDS.upgrade, progress:progress('upgrade'), claimed:state.dailyTasks.upgrade.claimed, goal:1 }
    ];
    const twoPotTask = state.dailyTasks['two-pots'];
    if (capacity() === 2 || twoPotTask.progress >= 1 || twoPotTask.claimed) tasks.push({ id:'two-pots', title:'Use both pots', description:'Start one cooking batch in each pot today.', reward:5, progress:progress('two-pots'), claimed:twoPotTask.claimed, goal:1 });
    return tasks;
  }
  function renderAchievements() {
    const list = $('achievementList');
    const previousOpen = new Map([...list.querySelectorAll('.achievement-group[data-group-id]')].map(group => [group.dataset.groupId, group.open]));
    list.innerHTML = achievementGroups.map((group, index) => {
      const groupId = String(index);
      const claimable = group.ids.filter(id => state.achievements.includes(id) && !state.achievementClaims.includes(id)).length;
      const open = previousOpen.has(groupId) ? previousOpen.get(groupId) : claimable > 0;
      const cards = group.ids.map(id => {
      const item = achievementDefinitions.find(definition => definition.id === id);
      if (!item) return '';
      const unlocked = state.achievements.includes(item.id);
      const claimed = state.achievementClaims.includes(item.id);
      const progress = Math.max(0, Math.min(item.goal, safeInt(item.progress())));
      const status = !unlocked ? 'LOCKED' : claimed ? 'REWARD CLAIMED' : 'REWARD READY';
      const animation = achievementAnimationKinds.get(item.id);
      const action = !unlocked
        ? '<button class="achievement-claim" type="button" disabled>Locked</button>'
        : claimed
          ? '<button class="achievement-claim" type="button" disabled>Claimed</button>'
          : `<button class="achievement-claim" type="button" data-claim-achievement="${item.id}">Claim +${item.reward}</button>`;
      return `<article class="achievement-card ${unlocked ? 'unlocked' : ''} ${unlocked && !claimed ? 'reward-ready' : ''} ${claimed ? 'claimed' : ''} ${animation ? `achievement-${animation}` : ''}"><span class="achievement-icon" aria-hidden="true">${unlocked ? '✦' : '○'}</span><div class="achievement-copy"><h3>${item.title}</h3><p>${item.description}</p><small class="achievement-condition">${item.condition}</small><small class="achievement-progress">${progress.toLocaleString('en-US')} / ${item.goal.toLocaleString('en-US')}</small><small class="achievement-reward">Reward: ${item.reward} dumplings</small></div><small class="achievement-status">${status}</small>${action}</article>`;
      }).join('');
      const unlockedCount = group.ids.filter(id => state.achievements.includes(id)).length;
      const readyLabel = claimable ? ` · ${claimable} reward${claimable === 1 ? '' : 's'} ready` : '';
      return `<details class="achievement-group" data-group-id="${groupId}" ${open ? 'open' : ''}><summary class="achievement-group-heading" aria-expanded="${open}" aria-controls="achievement-group-panel-${groupId}"><span class="achievement-group-title">${group.title}<span class="collection-track" aria-hidden="true"><i style="width:${100 * unlockedCount / group.ids.length}%"></i></span></span><span class="achievement-group-meta">${unlockedCount}/${group.ids.length} unlocked${readyLabel}</span><span class="achievement-group-chevron" aria-hidden="true">⌄</span></summary><div class="achievement-group-cards" id="achievement-group-panel-${groupId}">${cards}</div></details>`;
    }).join('');
    list.querySelectorAll('.achievement-group').forEach(group => {
      const summary = group.querySelector('.achievement-group-heading');
      group.addEventListener('toggle', () => summary.setAttribute('aria-expanded', String(group.open)));
    });
    achievementAnimationKinds.clear();
  }
  function claimAchievement(id) {
    if (serverEconomyEnabled) {
      runEconomyCommand('claim_achievement', { achievementId: id }).then(result => {
        if (result?.operation?.status === 'applied') toast(`Achievement reward received: +${result.operation.result.dumplings} dumplings.`);
      });
      return true;
    }
    const definition = achievementDefinitions.find(item => item.id === id);
    const claim = rules.prepareAchievementClaim(state, definition);
    if (!claim) return false;
    state.achievementClaims = claim.achievementClaims;
    addDumplings(claim.amount, false);
    achievementAnimationKinds.set(id, 'claimed');
    saveState(); render();
    toast(`Achievement reward received: +${claim.amount} dumplings.`);
    return true;
  }
  function updateBatchFields() {
    const batches = state.activeBatches;
    const ready = firstReadyBatch();
    const readyCount = batches.filter(batch => Date.now() >= batch.endsAt).length;
    const secondUnlocked = capacity() === 2 || Boolean(batchForPot(2));
    $('potStateIndicators').classList.toggle('has-two-pots', secondUnlocked);
    const art = $('kitchenArt');
    art.classList.toggle('second-pot-unlocked', secondUnlocked);
    art.classList.toggle('cooking', batches.some(batch => Date.now() < batch.endsAt));
    art.classList.toggle('ready', Boolean(ready));
    for (const pot of [1, 2]) {
      const batch = batchForPot(pot);
      const isReady = Boolean(batch && Date.now() >= batch.endsAt);
      const isCooking = Boolean(batch && !isReady);
      const stateLabel = isReady ? 'ready' : isCooking ? 'cooking' : 'free';
      const indicator = $(`potIndicator${pot}`);
      indicator.dataset.state = stateLabel;
      indicator.setAttribute('aria-label', `Pot ${pot}: ${stateLabel}`);
      if (pot === 2) indicator.hidden = !secondUnlocked;
      art.classList.toggle(`pot-${pot}-cooking`, isCooking);
      art.classList.toggle(`pot-${pot}-ready`, isReady);
      const potArt = art.querySelector(pot === 1 ? '.main-pot' : '.second-pot-art');
      const lid = potArt?.querySelector('.pot-lid');
      const dumplings = potArt?.querySelector('.dumplings');
      const steam = potArt?.querySelector('.steam-svg');
      const visualState = isCooking ? 'cooking' : isReady ? 'ready' : 'empty';
      if (potArt) potArt.classList.toggle('burner-on', isCooking);
      if (potArt && potArt.dataset.visualState !== visualState) {
        potArt.dataset.visualState = visualState;
        if (lid) lid.style.animation = isCooking ? 'lidBoil .55s ease-in-out infinite' : 'none';
      }
      if (lid) {
        lid.style.display = isCooking ? 'inline' : 'none';
        lid.style.visibility = isCooking ? 'visible' : 'hidden';
        lid.style.opacity = isCooking ? '1' : '0';
      }
      if (dumplings) {
        dumplings.style.visibility = isReady ? 'visible' : 'hidden';
        dumplings.style.opacity = isReady ? '1' : '0';
      }
      if (steam) {
        steam.style.display = isReady ? 'inline' : 'none';
        steam.style.visibility = isReady ? 'visible' : 'hidden';
      }
      const button = pot === 1 ? $('cookButton') : $('cookButton2');
      const label = pot === 1 ? $('buttonText') : $('buttonText2');
      button.classList.toggle('pot-ready', isReady);
      button.classList.toggle('pot-cooking', isCooking);
      if (pot === 2) button.hidden = !secondUnlocked;
      if (secondUnlocked) label.textContent = isReady ? `Collect Pot ${pot}` : isCooking ? `P${pot} · ${formatTime(batch.endsAt - Date.now())}` : `Start Pot ${pot}`;
      else if (pot === 1) label.textContent = isReady ? 'Collect dumplings' : isCooking ? `Cooking · ${formatTime(batch.endsAt - Date.now())}` : 'Start cooking';
      button.disabled = isCooking || (pot === 2 && !secondUnlocked);
      button.setAttribute('aria-label', isReady ? `Collect dumplings from pot ${pot}` : isCooking ? `Pot ${pot} is cooking. Time remaining ${formatTime(batch.endsAt - Date.now())}` : `Start cooking in pot ${pot}`);
    }
    $('cookActions').classList.toggle('two-pots', secondUnlocked);
    $('gameCard').classList.toggle('cooking', batches.some(batch => Date.now() < batch.endsAt));
    $('gameCard').classList.toggle('ready', Boolean(ready));
    $('statusText').textContent = readyCount > 1 ? 'Both pots are ready' : ready ? `Pot ${ready.pot} is ready` : batches.length ? `${batches.length} ${batches.length === 1 ? 'pot cooking' : 'pots cooking'}` : 'Kitchen is ready';
    const displayBatch = ready || batches.filter(batch => Date.now() < batch.endsAt).sort((a,b) => a.endsAt-b.endsAt)[0];
    $('progressTrack').style.visibility = batches.length === 0 ? 'hidden' : 'visible';
    $('progress').style.width = ready ? '100%' : displayBatch ? `${Math.min(100, Math.max(0, (Date.now() - displayBatch.startedAt) / displayBatch.durationMs * 100))}%` : '0%';
    $('chefMessage').textContent = readyCount > 1 ? 'Nice work, chef!' : ready ? 'Fresh dumplings!' : batches.length >= capacity() ? 'Smells good!' : batches.length ? 'Keep it simmering!' : 'Let’s make dumplings!';
    $('cookHint').textContent = ready ? 'Collect to free up the pot.' : batches.length >= capacity() ? 'Cooking continues while you’re away.' : batches.length ? 'The other pot is free.' : `${formatCookDurationLabel(cookDurationMs())} per batch · Cooks while you’re away`;
    if (displayBatch && !ready) $('cookHint').textContent = batches.map(batch => `Pot ${batch.pot} ready at ${new Date(batch.endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`).join(' · ');
  }
  function renderLevelProgress() {
    const level = rules.playerLevel(state.score);
    const start = rules.LEVEL_THRESHOLDS[level - 1];
    const next = rules.LEVEL_THRESHOLDS[level];
    const fraction = next ? (state.score - start) / (next - start) : 1;
    const label = next ? `${(next - state.score).toLocaleString('en-US')} points to level ${level + 1}` : 'Maximum level reached';
    $('kitchenLevel').textContent = `PLAYER LEVEL ${level}`;
    $('profileKitchenLevel').textContent = level;
    $('chefRank').textContent = level >= 20 ? 'Grandmaster' : level >= 15 ? 'Dumpling Legend' : level >= 12 ? 'Kitchen Expert' : level >= 10 ? 'Master Chef' : level >= 7 ? 'Skilled Cook' : level >= 5 ? 'Dumpling Maker' : level >= 3 ? 'Kitchen Rookie' : 'Little Chef';
    $('personalBest').textContent = String(bestScore);
    $('awardCount').textContent = `${state.achievements.length} / ${achievementDefinitions.length}`;
    $('scoreFill').style.width = `${fraction * 100}%`;
    $('scoreGoal').textContent = label;
    $('profileGoal').textContent = label;
    $('profileProgress').value = fraction;
    $('levelLink').setAttribute('aria-label', `${label}. View tasks and rewards`);
  }
  function renderKitchenJourney() {
    const level = rules.kitchenLevel(state.upgradeLevels);
    const stove = state.upgradeLevels['good-stove'] || 0;
    const pot = state.upgradeLevels['large-pot'] || 0;
    const recipe = state.upgradeLevels['grandma-recipe'] || 0;
    const burner = document.querySelector('.main-pot .burner');
    burner.style.setProperty('--metal', `hsl(${24 + stove * 2} ${30 + stove * 6}% ${30 + stove * 4}%)`);
    burner.classList.toggle('upgraded', stove > 0);
    const studs = Array.from({ length: pot }, (_, index) => {
      const distance = 42 + Math.floor(index / 2) * 13;
      const position = 210 + (index % 2 ? distance : -distance);
      return `<path transform="translate(${position} ${304 - distance * distance / 700})" d="M0 -5 4 0 0 5 -4 0Z"/>`;
    });
    const trim = `${pot ? '<path d="M111 280Q210 310 309 280" fill="none" stroke="#ffe2a0" stroke-width="3"/>' : ''}${studs.join('')}${recipe ? `<path d="M183 245l-5-21 19 10 13-17 13 17 19-10-5 21Z" opacity="${.5 + recipe / 20}" fill="#ffc863" stroke="#ffebac" stroke-width="3"/>` : ''}`;
    document.querySelectorAll('.pot-trim').forEach(element => { element.innerHTML = trim; });
    const total = totalUpgradeLevels();
    const max = rules.UPGRADE_DEFINITIONS.reduce((sum, item) => sum + item.maxLevel, 0);
    $('kitchenJourney').innerHTML = `<header>Kitchen level ${level}<small>${total}/${max} upgrades</small></header>
      <div>${rules.UPGRADE_DEFINITIONS.map(item => `<span>${upgradeIcon(item.id)}<b>${state.upgradeLevels[item.id] || 0}/${item.maxLevel}</b></span>`).join('')}</div>
      <small>${total === max ? 'Fully upgraded' : total % 2 ? '1 upgrade to the next level' : '2 upgrades to the next level'}</small>`;
  }
  function render() {
    renderKitchenJourney();
    const range = rules.batchDumplingRange(state.upgradeLevels, rules.decorationBonus(state.equipped));
    const duration = cookDurationMs();
    $('nextCookTime').textContent = formatCookDurationLabel(duration);
    const saving = Math.round(100 * (1 - duration / rules.BASE_COOK_MS)) + '%';
    $('timeSavings').textContent = saving + ' saved';
    $('kitchenSaving').textContent = saving;
    $('batchRange').textContent = `${range.min}–${range.max}`;
    $('balance').textContent = state.balance.toLocaleString('en-US');
    $('upgradeBalance').textContent = state.balance.toLocaleString('en-US');
    $('leaderScore').textContent = `${state.score.toLocaleString('en-US')} points`;
    $('playerName').textContent = telegramUser ? (telegramUser.first_name || telegramUser.username || 'Telegram Chef') : 'Little Chef';
    $('accountStatus').textContent = telegramUser ? `TELEGRAM · @${telegramUser.username || 'CHEF'}` : 'LOCAL DEMO · THIS DEVICE';
    $('profileScore').textContent = state.score.toLocaleString('en-US');
    $('profileCollectedBatches').textContent = state.batches.toLocaleString('en-US');
    $('profileCurrentStreak').textContent = state.streakCurrent.toLocaleString('en-US');
    $('profileBestStreak').textContent = state.streakBest.toLocaleString('en-US');
    renderProfileReferralStats();
    $('profileAchievementsCount').textContent = achievementDefinitions.filter(item => state.achievements.includes(item.id)).length.toLocaleString('en-US');
    $('profileAchievementClaimsCount').textContent = achievementDefinitions.filter(item => state.achievementClaims.includes(item.id)).length.toLocaleString('en-US');
    renderLevelProgress();
    $('profileUpgradeCount').textContent = totalUpgradeLevels() + state.upgrades.length;
    $('joinedDate').textContent = state.joinedAt ? new Intl.DateTimeFormat(window.PelmeniI18n.language, { dateStyle: 'medium' }).format(new Date(state.joinedAt)) : 'Today';
    $('lastBatchText').hidden = !state.lastBatchReward;
    $('lastBatchText').textContent = state.lastBatchReward ? `Last batch +${state.lastBatchReward.dumplings}` : '';
    $('kitchenArt').classList.toggle('decor-herb-pot', state.equipped.includes('herb-pot'));
    $('kitchenArt').classList.toggle('decor-blue-tile', state.equipped.includes('blue-tile'));
    $('kitchenArt').classList.toggle('decor-wooden-spoon', state.equipped.includes('wooden-spoon'));
    updateBatchFields();
    renderLevelledUpgrades(); renderDailyTasks(); renderAchievements();
    renderReferralCard();
    window.PelmeniI18n.apply();
  }
  function startBatch(pot = 1) {
    if (serverEconomyEnabled) {
      runEconomyCommand('start_batch', { pot }).then(result => {
        if (result?.operation?.status === 'applied') toast('The pot is on. See you when it is ready!');
      });
      return true;
    }
    if (pot > capacity() || batchForPot(pot)) return false;
    const startedAt = Date.now();
    const durationMs = cookDurationMs();
    const id = globalThis.crypto?.randomUUID ? crypto.randomUUID() : `batch-${startedAt}-${Math.random().toString(36).slice(2, 8)}`;
    state.activeBatches.push({ id, pot, startedAt, endsAt: startedAt + durationMs, durationMs });
    state.activeBatches.sort((a, b) => a.pot - b.pot);
    syncLegacyBatchFields();
    markTaskProgress('cook');
    if (capacity() === 2) {
      state.taskPotsUsed = [...new Set([...state.taskPotsUsed, pot])];
      if (state.taskPotsUsed.includes(1) && state.taskPotsUsed.includes(2)) state.dailyTasks['two-pots'].progress = 1;
    }
    const unlocked = ensureAchievements();
    saveState(); render(); toast('The pot is on. See you when it is ready!');
    scheduleAchievementNotice(unlocked);
    return true;
  }
  function syncLegacyBatchFields() {
    const primary = batchForPot(1) || state.activeBatches[0] || null;
    state.startedAt = primary?.startedAt ?? null;
    state.endsAt = primary?.endsAt ?? null;
    state.batchDurationMs = primary?.durationMs ?? null;
  }
  function collectBatch(id) {
    if (serverEconomyEnabled) {
      const batch = state.activeBatches.find(item => item.id === id);
      if (!batch) return false;
      runEconomyCommand('collect_batch', { batchId: id }).then(result => {
        if (result?.operation?.status === 'applied') {
          playDumplingCollection(batch.pot);
          const ticketReward = result.operation.result.tickets || 0;
          const ticketMessage = ticketReward > 0 ? ' A bonus ticket dropped!' : '';
          if (result.operation.result.referral?.status === 'rewarded') {
            toast(`Your first batch is complete. You and your inviter received 50 dumplings each.${ticketMessage}`);
            loadReferralInfo();
          } else toast(`Collected ${result.operation.result.dumplings} dumplings.${ticketMessage}`);
        }
      });
      return true;
    }
    const batch = state.activeBatches.find(item => item.id === id);
    if (!batch || Date.now() < batch.endsAt) return false;
    playDumplingCollection(batch.pot);
    const bonus = rules.decorationBonus(state.equipped);
    const reward = rules.batchDumplingReward(10 + Math.floor(Math.random() * 6), state.upgradeLevels, bonus);
    const ticketReward = rules.batchTicketReward(batchProgress, Math.random());
    batchProgress = ticketReward ? 0 : batchProgress + 1;
    try { localStorage.setItem(TICKET_STORAGE_KEY + ':progress', String(batchProgress)); } catch {}
    addDumplings(reward);
    if (ticketReward) setTicketBalance(ticketBalance + 1);
    state.batches++;
    state.taskBatches++;
    markTaskProgress('collect');
    markTaskProgress('collect-dumplings', reward);
    markTaskProgress('collect-two');
    state.potCollections[batch.pot] = Math.min(1_000_000, state.potCollections[batch.pot] + 1);
    state.lastBatchReward = { dumplings: reward };
    state.lastBatchAt = new Date().toISOString();
    state.activeBatches = state.activeBatches.filter(item => item.id !== id);
    syncLegacyBatchFields();
    const unlocked = ensureAchievements(); saveState(); render();
    toast(`Collected ${reward} dumplings.${ticketReward ? ' A bonus ticket dropped!' : ''}`);
    scheduleAchievementNotice(unlocked);
    return true;
  }
  function confirmPurchase(id, message) {
    toast(message);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const art = document.querySelector(`[data-upgrade-id="${id}"] .upgrade-art, .decor-icon-${id}`);
    art?.animate?.([{ transform: 'scale(.94)' }, { transform: 'scale(1.06)', filter: 'brightness(1.45)' }, { transform: 'scale(1)' }], { duration: 340, easing: 'ease-out' });
  }
  function playDumplingCollection(pot) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const potArt = $('kitchenArt').querySelector(pot === 1 ? '.main-pot' : '.second-pot-art');
    const dumplings = potArt?.querySelector('.dumplings');
    if (!dumplings) return;
    const effect = dumplings.cloneNode(true);
    effect.removeAttribute('class');
    effect.classList.add('dumplings-collect-fx');
    effect.setAttribute('aria-hidden', 'true');
    effect.style.visibility = 'visible';
    potArt.append(effect);
    setTimeout(() => effect.remove(), 560);
    const start = potArt.getBoundingClientRect();
    const end = $('balance').getBoundingClientRect();
    if (!start.width || !end.width || !Element.prototype.animate) return;
    const token = document.createElement('span');
    token.className = 'collection-token';
    token.innerHTML = dumplingIconMarkup('week-icon');
    document.body.append(token);
    const flight = token.animate([
      { transform: `translate(${start.left + start.width / 2}px,${start.top + start.height / 2}px)` },
      { transform: `translate(${end.left}px,${end.top}px) scale(.5)`, opacity: 0 }
    ], { duration: 480, easing: 'cubic-bezier(.3,0,.4,1)' });
    flight.onfinish = flight.oncancel = () => token.remove();
  }
  function usePot(pot) {
    const batch = batchForPot(pot);
    if (batch) {
      if (Date.now() >= batch.endsAt) collectBatch(batch.id);
      return;
    }
    startBatch(pot);
  }
  $('cookButton').addEventListener('click', () => usePot(1));
  $('cookButton2').addEventListener('click', () => usePot(2));
  $('activeBatchList').addEventListener('click', event => {
    const button = event.target.closest('[data-collect-batch]');
    if (button) collectBatch(button.dataset.collectBatch);
  });
  $('upgradeList').addEventListener('click', event => {
    const levelButton = event.target.closest('[data-level-upgrade]');
    if (levelButton) {
      const definition = rules.UPGRADE_DEFINITIONS.find(item => item.id === levelButton.dataset.levelUpgrade);
      if (!definition) return;
      if (serverEconomyEnabled) {
        runEconomyCommand('purchase_upgrade', { upgradeId: definition.id }).then(result => {
          if (result?.operation?.status === 'applied') confirmPurchase(definition.id, `${definition.name} upgraded to level ${result.operation.result.level}.`);
        });
        return;
      }
      const quote = rules.upgradePurchaseQuote(state, definition);
      if (!quote.allowed) {
        if (quote.reason === 'insufficient-dumplings') toast(`You need ${quote.cost - state.balance} more dumplings.`);
        return;
      }
      state.balance -= quote.cost;
      state.upgradeLevels[definition.id] = quote.level + 1;
      markTaskProgress('upgrade'); const unlocked = ensureAchievements(); saveState(); render(); confirmPurchase(definition.id, `${definition.name} upgraded to level ${quote.level + 1}.`); scheduleAchievementNotice(unlocked);
      return;
    }
    const legacyButton = event.target.closest('[data-upgrade]');
    if (!legacyButton) return;
    const item = rules.DECORATION_DEFINITIONS.find(entry => entry.id === legacyButton.dataset.upgrade);
    if (!item) return;
    const id = legacyButton.dataset.upgrade;
    if (serverEconomyEnabled) {
      if (state.upgrades.includes(id)) {
        const equipped = !state.equipped.includes(id);
        runEconomyCommand('set_decoration_equipped', { decorationId: id, equipped }).then(result => {
          if (result?.operation?.status === 'applied') toast(equipped ? 'Decoration equipped.' : 'Decoration removed.');
        });
      } else {
        runEconomyCommand('purchase_decoration', { decorationId: id }).then(result => {
          if (result?.operation?.status === 'applied') confirmPurchase(item.id, `${item.name} added to your kitchen.`);
        });
      }
      return;
    }
    if (state.upgrades.includes(id)) {
      const removing = state.equipped.includes(id);
      state.equipped = removing ? state.equipped.filter(value => value !== id) : [...state.equipped, id];
      saveState(); render(); toast(removing ? 'Decoration removed.' : 'Decoration equipped.'); return;
    }
    if (state.balance < item.cost) return;
    state.balance -= item.cost; state.upgrades.push(id); state.equipped.push(id);
    markTaskProgress('upgrade'); const unlocked = ensureAchievements(); saveState(); render(); confirmPurchase(item.id, `${item.name} added to your kitchen.`); scheduleAchievementNotice(unlocked);
  });
  $('claimDaily').addEventListener('click', async () => {
    const day = state.dailyDate;
    const tasks = dailyTaskSet().filter(task => rules.taskClaimAllowed(task) && !task.auto);
    $('claimDaily').disabled = true;
    let total = 0;
    let tickets = 0;
    try {
      for (const task of tasks) {
        if (day !== state.dailyDate || day !== nowDay()) break;
        if (serverEconomyEnabled) {
          const result = await runEconomyCommand('claim_task', { taskId: task.id });
          if (result?.operation?.status !== 'applied') return;
          total += result.operation.result.dumplings;
          tickets += result.operation.result.tickets || 0;
        } else {
          claimLocalTask(task.id);
          total += task.reward;
          if (taskBonusDay === day) tickets = 1;
        }
      }
      if (total) toast(`Collected ${total} dumplings${tickets ? ' and 1 ticket' : ''}.`);
    } finally { $('claimDaily').disabled = false; }
  });
  $('screen-tasks').addEventListener('click', event => {
    const button = event.target.closest('[data-claim-task]');
    if (!button) return;
    const id = button.dataset.claimTask;
    const goal = clubGoals.find(task => task.id === id);
    if (goal && serverEconomyEnabled) {
      button.disabled = true;
      runEconomyCommand('claim_club', { goal: id, period: goal.period }).then(result => {
        if (result?.operation?.status === 'applied') {
          toast(`Bonus collected: +${result.operation.result.dumplings} dumplings.`);
          clubGoals = clubGoals.filter(item => item.id !== id);
          renderDailyTasks();
        }
        button.disabled = false;
      });
      return;
    }
    if (id.startsWith('level-')) {
      const level = Number(id.slice('level-'.length));
      if (serverEconomyEnabled) {
        runEconomyCommand('claim_level', { level }).then(result => {
          if (result?.operation?.status === 'applied') toast(`Level ${level} reward: +${result.operation.result.dumplings} dumplings.`);
        });
        return;
      }
      const threshold = rules.LEVEL_THRESHOLDS[level - 1];
      if (!Number.isSafeInteger(level) || level < 2 || level > rules.LEVEL_THRESHOLDS.length || state.levelClaims.includes(level) || state.score < threshold) return;
      state.levelClaims.push(level);
      const reward = rules.levelReward(level);
      addDumplings(reward, false);
      saveState(); render(); toast(`Level ${level} reward: +${reward} dumplings.`);
      return;
    }
    const dailyDefinition = dailyTaskSet().find(item => item.id === id);
    if (serverEconomyEnabled) {
      if (!dailyDefinition) return;
      runEconomyCommand('claim_task', { taskId: id }).then(result => {
        if (result?.operation?.status === 'applied') toast(`Daily task complete: +${result.operation.result.dumplings} dumplings.${result.operation.result.tickets ? " +1 ticket for all daily tasks!" : ""}`);
      });
      return;
    }
    claimLocalTask(id);
  });
  function claimLocalTask(id) {
    const task = state.dailyTasks[id];
    const dailyDefinition = dailyTaskSet().find(item => item.id === id);
    if (state.dailyDate !== nowDay() || !task || !dailyDefinition || !rules.taskClaimAllowed({ ...dailyDefinition, claimed: task.claimed })) return;
    task.claimed = true; addDumplings(dailyDefinition.reward);
    const bonus = taskBonusDay !== state.dailyDate && dailyTaskSet().every(item => item.claimed);
    if (bonus) {
      taskBonusDay = state.dailyDate;
      try { localStorage.setItem(TICKET_STORAGE_KEY + ':tasks', taskBonusDay); } catch {}
      setTicketBalance(ticketBalance + 1);
    }
    if (id === 'cook') { state.taskClaimedOn = nowDay(); state.taskBalanceRewardVersion = 1; }
    const unlocked = ensureAchievements(); saveState(); render(); toast(`Daily task complete: +${dailyDefinition.reward} dumplings.${bonus ? " +1 ticket for all daily tasks!" : ""}`); scheduleAchievementNotice(unlocked);
  }
  $('achievementList').addEventListener('click', event => {
    const button = event.target.closest('[data-claim-achievement]');
    if (button) claimAchievement(button.dataset.claimAchievement);
  });
  $('claimStreakButton').addEventListener('click', claimStreakReward);
  $('arcadeOpenButton').addEventListener('click', showArcadeScreen);
  $('arcadeBackButton').addEventListener('click', returnToTasks);
  $('arcadeStartButton').addEventListener('click', startArcade);
  $('arcadeAgainButton').addEventListener('click', startArcade);
  $('arcadeRetrySaveButton').addEventListener('click', retryArcadeSave);
  $('arcadeResultBackButton').addEventListener('click', returnToTasks);
  const arcadeCanvas = $('arcadeCanvas');
  arcadeCanvas.addEventListener('pointerdown', tapArcadeItem);
  window.addEventListener('resize', () => { if (!arcade.running) drawArcade(performance.now()); });
  $('copyReferralLink').addEventListener('click', copyReferralLink);
  $('shareReferralLink').addEventListener('click', shareReferralLink);
  function selectSection(button) {
    for (const option of button.parentElement.querySelectorAll('button')) {
      option.setAttribute('aria-pressed', String(option === button));
      $(option.getAttribute('aria-controls')).hidden = option !== button;
    }
    if (!button.closest('.screen').classList.contains('active')) return;
    if (button.getAttribute('aria-controls') === 'friends' && serverEconomyEnabled) {
      loadReferralInfo();
      loadClubGoals();
    }
  }
  document.querySelectorAll('.section-switch button').forEach(button => {
    button.addEventListener('click', () => selectSection(button));
  });
  function openScreen(tab) {
    document.body.classList.remove('arcade-open');
    document.querySelectorAll('.nav-item').forEach(item => {
      const selected = item.dataset.tab === tab;
      item.classList.toggle('selected', selected);
      if (selected) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    document.querySelectorAll('.screen').forEach(screen => screen.classList.toggle('active', screen.dataset.screen === tab));
    if (tab === 'tasks') { selectSection(document.querySelector('[aria-controls="daily"]')); loadClubGoals(); }
    if (tab === 'leaders') showRanking(true);
    if (tab === 'kitchen') updateBatchFields();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  document.querySelectorAll('.nav-item').forEach(button => button.addEventListener('click', () => openScreen(button.dataset.tab)));
  $('levelLink').addEventListener('click', () => {
    openScreen('tasks');
    selectSection(document.querySelector('[aria-controls="general"]'));
  });
  $('viewProgress').addEventListener('click', () => openScreen('profile'));
  $('weekRank').addEventListener('click', () => showRanking(true));
  $('allRank').addEventListener('click', () => showRanking(false));
  document.querySelector('.brand').addEventListener('click', event => {
    event.preventDefault();
    openScreen('kitchen');
  });
  try {
    if (typeof telegramWebApp?.ready === 'function') telegramWebApp.ready();
    if (typeof telegramWebApp?.expand === 'function') telegramWebApp.expand();
    document.body.dataset.theme = 'dark';
    document.documentElement.style.colorScheme = 'dark';
  } catch (error) { console.warn('[Pelmeni Clicker] Telegram theme setup skipped.', error); }
  async function updateAlerts(enabled) {
    if (!serverEconomyEnabled || $('alerts').disabled) return;
    $('alerts').disabled = true;
    try {
      if (enabled === true) {
        if (!telegramWebApp?.isVersionAtLeast?.('6.9') || !telegramWebApp.requestWriteAccess) throw new Error('Unsupported client');
        const allowed = await new Promise(resolve => telegramWebApp.requestWriteAccess(resolve));
        if (!allowed) { $('alerts').checked = false; return; }
      }
      const result = await postToCloud({ action: 'cooking_alerts', enabled, initData: telegramInitData });
      $('alertOption').hidden = !result.available;
      $('alerts').checked = result.enabled === true;
    } catch {
      if (enabled !== undefined) $('alerts').checked = !enabled;
      toast('Could not confirm reminder settings. Reopen Settings to check.');
    } finally { $('alerts').disabled = false; }
  }
  $('settings').addEventListener('toggle', () => { if ($('settings').open) updateAlerts(); });
  $('alerts').addEventListener('change', () => updateAlerts($('alerts').checked));
  for (const setting of ['sounds', 'haptics']) {
    const key = `${STORAGE_KEY}:${setting}`;
    try { $(setting).checked = localStorage.getItem(key) === '1'; } catch {}
    $(setting).addEventListener('change', () => {
      try { localStorage.setItem(key, $(setting).checked ? '1' : '0'); } catch {}
    });
  }
  let refreshing = false;
  let nextRefresh = 0;
  async function refreshVisit() {
    if (!stateReady || !serverEconomyEnabled || refreshing || document.hidden || Date.now() < nextRefresh) return;
    refreshing = true;
    try {
      const result = await postToCloud({ action: 'load', initData: telegramInitData, clientProtocolVersion: 1, hasLocalSave: true });
      if (result.server_mode !== true) throw new Error('Server profile unavailable');
      applyServerState(result);
      loadClubGoals();
      nextRefresh = Date.now() + (state.dailyDate === nowDay() ? 3000 : 60000);
      if (pendingEconomyRequest && !economyCommandInFlight) await runEconomyCommand(...JSON.parse(pendingEconomyRequest.signature));
    } catch (error) {
      nextRefresh = Date.now() + 60000;
      setSyncStatus(error.status === 401 ? SESSION_EXPIRED : 'Not synced', 'error');
    } finally { refreshing = false; }
  }
  function suspendGame() {
    if (!arcade.running || arcade.suspended !== null) return;
    arcade.suspended = Date.now();
    arcade.stoppedAt = performance.now();
    cancelAnimationFrame(arcade.frame);
  }
  function resumeGame() {
    if (document.hidden) return;
    if (arcade.running && arcade.suspended !== null) {
      const now = performance.now();
      const delay = now - (arcade.stoppedAt ?? arcade.startedAt);
      if (Date.now() - arcade.suspended > 60000) {
        resetArcadeToReady();
        $('arcadeStatus').textContent = 'Pause expired · Start a new round';
      } else {
        arcade.suspended = null;
        arcade.startedAt += delay;
        arcade.lastTime = now;
        arcade.lastSpawn += delay;
        if (arcade.frozenUntil) { arcade.frozenUntil += delay; arcade.freezeStartedAt += delay; }
        cancelAnimationFrame(arcade.frame);
        arcade.frame = requestAnimationFrame(drawArcade);
      }
    }
    refreshVisit();
  }
  document.addEventListener('visibilitychange', () => document.hidden ? suspendGame() : resumeGame());
  telegramWebApp?.onEvent?.('deactivated', suspendGame);
  telegramWebApp?.onEvent?.('activated', resumeGame);
  initializeState();
  setInterval(() => {
    if (!stateReady || document.hidden) return;
    if (serverEconomyEnabled && nowDay() > state.dailyDate) refreshVisit();
    const today = nowDay();
    if (!serverEconomyEnabled && rules.validUtcDay(today) && (!rules.validUtcDay(state.dailyDate) || today > state.dailyDate)) {
      applyDailyState(); ensureAchievements(); saveState(); render();
    } else if ($('screen-kitchen').classList.contains('active') && state.activeBatches.length) updateBatchFields();
    if ($('screen-tasks').classList.contains('active') && !$('daily').hidden) updateStreakCountdown();
  }, 1000);
})();
