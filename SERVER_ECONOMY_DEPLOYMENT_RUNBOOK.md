# Подготовка и запуск серверной экономики Pelmeni Clicker

**Статус на 2026-11-22:** локальная подготовка продолжается. Production не проверялся и не изменялся. Миграция `20261122000000_referral_system.sql` добавляет referral tables, регистрацию только при создании пустого серверного профиля, агрегаты и единый Collect RPC поверх действующей экономики. Все три миграции проверяются только в disposable PostgreSQL. Edge Function должна публиковаться под именем `quick-function`, потому что такой slug указан в URL клиента. Для invite URL требуется owner-confirmed `TELEGRAM_MINI_APP_LINK_BASE`; настройки BotFather неизвестны, short name не придумывать. Deno и Supabase CLI установлены во временную папку `/private/tmp/pelmeni-deploy-tools`; глобальные инструменты и production-конфигурация не менялись.

**Этот документ — инструкция, не разрешение применять что-либо в production.** Не выполнять команды с production project ref до отдельного подтверждения владельца.

В этой рабочей среде Deno и Supabase CLI лежат во временном каталоге `/private/tmp/pelmeni-deploy-tools/node_modules/.bin`; далее вместо сокращённых `deno`/`supabase` команд использовать эти пути. Для CLI отключена телеметрия через `SUPABASE_TELEMETRY_DISABLED=1`. Deno cache также направлен во временный каталог, не в пользовательскую конфигурацию.

## 1. Текущее состояние и блокирующие условия

- Клиент использует протокол 1 и схему состояния 6. Для первой серверной регистрации он отправляет `clientProtocolVersion: 1` и только признак наличия локального сохранения, без самого сохранения.
- Edge Function проверяет Telegram `initData`; идентификатор аккаунта берётся только из подписанных данных. Команды не принимают от клиента баланс, награды, цену или время партии.
- Пустой новый аккаунт может получить серверную запись только если у клиента нет локального сохранения. Если cloud-профиля нет, а локальный save есть, функция возвращает `local_progress_review_required`; локальное состояние остаётся на устройстве и не импортируется автоматически.
- Перед загрузкой активного серверного профиля клиент сохраняет первый локальный snapshot в `:pre-server-recovery`, а последнюю копию перед заменой — в `:latest-local-recovery`. Если сохранить и проверить backup не удалось, клиент оставляет локальное состояние для этого запуска. Эти снимки никогда не отправляются серверу как источник баланса.
- Старые облачные профили не активируются автоматически. Для них требуется отдельный assessment и явное подтверждение конкретной пары source/candidate hashes в тот же UTC-день.
- `supabase/functions/quick-function/index.ts` — deployable источник, соответствующий публичному slug. `sync-game` и `quick-function (1)` — копии для совместимости/истории; деплоить их вместо `quick-function` нельзя.
- `supabase/config.toml` задаёт `verify_jwt = false` для функции: запрос содержит новый publishable key в `apikey`, а `withSupabase` и проверка Telegram `initData` выполняют прикладную авторизацию. Удаление этой настройки может заставить старый gateway JWT-проверки отклонять запрос до входа в функцию.
- В корне проекта нет клиентской публикационной/сборочной конфигурации. Адрес функции и publishable key в `app.js` должны совпадать с нужным staging/prod проектом. Не подменять их при тестировании production-данными.
- Наличие и фактический статус обеих миграций в удалённом Supabase неизвестны. Сначала проверить migration history и схему, а не считать, что файл с timestamp уже применён или не применён.

## 2. Переменные и ключи

Для `quick-function`:

| Имя | Источник | Проверка |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | пользовательский secret Edge Function | Должен принадлежать Telegram-боту, который открывает Mini App. Передавать только через Dashboard Secrets или защищённый secret workflow. Никогда не выводить значение в логи. |
| `TELEGRAM_MINI_APP_LINK_BASE` | пользовательская настройка Edge Function | HTTPS base вида `https://t.me/<bot_username>` для подтверждённого Main Mini App либо `https://t.me/<bot_username>/<short_name>` для подтверждённого Direct Mini App. Функция добавляет `startapp=<server-code>`. Не задавать без проверки BotFather; не использовать неизвестный short name. |
| `REFERRAL_LINKS_ENABLED` | необязательный feature flag | Если значение строго `false`, новые start-ссылки не создаются и новые аккаунты по ним не связываются; завершение уже зарегистрированных приглашений продолжает обслуживаться. По умолчанию включено, поэтому оставить выключенным до проверки staging/BotFather. |
| `SUPABASE_URL` | переменная платформы Supabase | Должна указывать на проект, куда направлен этот Edge Function. |
| `SUPABASE_PUBLISHABLE_KEYS` | автоматически создаёт платформа | Проверить наличие; ключ `default` должен совпадать с publishable key клиента. |
| `SUPABASE_SECRET_KEYS` | автоматически создаёт платформа | Проверить наличие, не копируя значение. SDK использует его для `ctx.supabaseAdmin`, который обходит RLS. Не добавлять вручную и не помещать в клиент. |
| `SUPABASE_JWKS` | автоматически создаёт платформа | Проверить наличие согласно текущей конфигурации SDK; функция не использует Supabase user JWT как идентичность игрока. |

В `app.js` должны совпадать URL `https://<project-ref>.supabase.co/functions/v1/quick-function` и publishable key `default` целевого проекта. Publishable key публичный, но чужой ключ направит запросы в другой проект. Секретный bot token и Supabase secret key никогда не должны находиться в HTML/JS.

## 3. Пошаговая последовательность для отдельного тестового проекта

### Шаг 0 — зафиксировать тестовую цель

1. Создать/выбрать отдельный Supabase staging project или отдельную ветку Supabase Branching. Не использовать production clone, если он содержит реальные профили, без утверждённого защищённого процесса обезличивания.
2. Получить project ref тестовой цели из Dashboard. Проверять его двумя людьми/двумя независимыми способами перед командами remote.
3. Использовать тестового Telegram-бота, его собственный `TELEGRAM_BOT_TOKEN` и тестовый клиент. Не переиспользовать production bot token.
4. Сделать backup тестовой базы и проверить restore в ещё одной изолированной среде.

### Шаг 1 — проверить исходную схему и доступы

Сверить фактические `player_state` schema/table, колонки и типы (`telegram_id bigint`, `game_state jsonb`, `updated_at timestamptz`), unique/primary key по одному `telegram_id`, RLS, grants, триггеры, функции и роль, используемую Supabase Edge runtime для privileged PostgREST. Проверить цепочки членства ролей, которые позволяют `SET ROLE service_role`.

Миграция прервётся при незнакомой форме таблицы/триггере или небезопасном членстве роли. Не удалять конфликтующие объекты вручную ради прохождения preflight. Сначала выяснить их назначение и подготовить отдельную согласованную миграцию.

### Шаг 2 — проверить migration history

Запускать Supabase CLI из корня этого checkout и указывать только тестовый ref:

```sh
SUPABASE_TELEMETRY_DISABLED=1 /private/tmp/pelmeni-deploy-tools/node_modules/.bin/supabase migration list --remote=<TEST_PROJECT_REF>
SUPABASE_TELEMETRY_DISABLED=1 /private/tmp/pelmeni-deploy-tools/node_modules/.bin/supabase db push --dry-run --remote=<TEST_PROJECT_REF>
```

Проверить порядок: `20261029000000_server_economy.sql`, `20261120000000_new_server_profile.sql`, `20261122000000_referral_system.sql`, `20261205000000_ticket_wallet.sql`, `20261210000000_batch_ticket_chance.sql`, затем `20261215000000_arcade_sessions.sql`, затем `20261215010000_kitchen_balance.sql`. Если более ранняя миграция уже числится применённой, содержимое удалённой схемы должно быть сверено с ней до push. Не применять `migration repair`, не удалять строки migration history и не помечать миграцию применённой вручную, чтобы скрыть расхождение.

При успешном dry run применить миграции только к тестовому project ref:

```sh
SUPABASE_TELEMETRY_DISABLED=1 /private/tmp/pelmeni-deploy-tools/node_modules/.bin/supabase db push --remote=<TEST_PROJECT_REF>
```

Подтвердить, что все пять версий присутствуют в migration history, economy/referral/ticket таблицы имеют RLS без публичных политик, публичные/`authenticated` роли не могут читать служебные таблицы или вызывать economy/referral/ticket RPC, а `service_role` может выполнять только предназначенные операции.

### Шаг 2a — проверить реферальную миграцию

В локальной или отдельной staging базе выполнить `tests/server-economy-referral.sql` и `tests/run-server-economy-concurrent-referral.sh`. Проверить регистрацию только при создании нового профиля, отсутствие привязки существующего аккаунта, ровно две выплаты по 50, отдельный подсчёт только `reward_type='inviter'`, уникальный ledger, обновлённый idempotency receipt и отклонение устаревшего полного save. Concurrent runner использует только synthetic IDs и должен подтвердить блокировку второй сессии на тех же профилях.

До интеграционного Telegram теста подтвердить в BotFather тип Mini App и записать проверенный base в `TELEGRAM_MINI_APP_LINK_BASE`. Проверить, что код возвращается только из server RPC, а Telegram `start_param` берётся из проверенного raw `initData`. Существующий профиль, открывший чужую ссылку, не должен получать referral row.

Для безопасного первоначального деплоя установить `REFERRAL_LINKS_ENABLED=false`. После отдельной проверки ссылки и staging-потока включить регистрацию. Уже связанные приглашения при выключении флага продолжают квалифицироваться только через серверный Collect.

### Шаг 3 — проверить новый аккаунт SQL-сценарием

Сначала применить `tests/server-economy-new-profile.sql` к отдельной тестовой базе. Затем выполнить все SQL-регрессии из раздела 5. В staging использовать только синтетические ID/аккаунты. Успех: новая запись создана атомарно с `server_mode=true`, schema 6 и нулевым балансом; повторное создание ничего не меняет; первый визит не начисляет валюту автоматически.

### Шаг 4 — установить Telegram secret в staging

Установить имя `TELEGRAM_BOT_TOKEN` через Supabase Dashboard → Edge Functions → Secrets либо через защищённый env-файл вне репозитория:

```sh
SUPABASE_TELEMETRY_DISABLED=1 /private/tmp/pelmeni-deploy-tools/node_modules/.bin/supabase secrets set --env-file <PATH_TO_STAGING_SECRETS> --remote=<TEST_PROJECT_REF>
SUPABASE_TELEMETRY_DISABLED=1 /private/tmp/pelmeni-deploy-tools/node_modules/.bin/supabase secrets list --remote=<TEST_PROJECT_REF>
```

Не создавать в репозитории файл с токеном. Для `supabase secrets list` сверить только наличие имени `TELEGRAM_BOT_TOKEN`; значения не раскрывать. Платформенные `SUPABASE_*_KEYS`, `SUPABASE_URL`, `SUPABASE_JWKS` должны быть автоматически доступны; проверить список имён в Dashboard без копирования значений.

### Шаг 5 — развернуть функцию в staging

Сначала проверить локально:

```sh
DENO_DIR=/private/tmp/pelmeni-deploy-tools/deno-cache /private/tmp/pelmeni-deploy-tools/node_modules/.bin/deno check --no-lock supabase/functions/quick-function/index.ts
SUPABASE_TELEMETRY_DISABLED=1 /private/tmp/pelmeni-deploy-tools/node_modules/.bin/supabase config validate
```

Затем развернуть только slug `quick-function` в staging:

```sh
SUPABASE_TELEMETRY_DISABLED=1 /private/tmp/pelmeni-deploy-tools/node_modules/.bin/supabase functions deploy quick-function --remote=<TEST_PROJECT_REF>
```

Проверить функцию в Dashboard: включена; `verify_jwt` отключён как в `supabase/config.toml`; ключи SDK доступны; `TELEGRAM_BOT_TOKEN` настроен; публичный путь заканчивается `/functions/v1/quick-function`. По данным последних официальных правил Supabase, функции с `withSupabase` в режимах `publishable`/`secret` должны отключать встроенную legacy JWT-проверку и проверять новые ключи через SDK. См. [документацию Supabase по авторизации Edge Functions](https://supabase.com/docs/guides/functions/auth), [переходу на publishable/secret keys](https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys) и [переменным окружения Edge Functions](https://supabase.com/docs/guides/functions/secrets).

### Шаг 6 — проверить API и права без реальных игроков

С тестовым Telegram-ботом выполнить HTTP-smoke сценарии: OPTIONS, отказ не-POST, отсутствующий/просроченный/поддельный `initData`, валидный запрос, нагрузка без `TELEGRAM_BOT_TOKEN` в тестовой среде (если можно без нарушения других тестов), неизвестное действие, неверные аргументы. Никогда не печатать `initData`, ключи, Telegram ID или полные профили в лог.

Проверить что:

- вызываемый Edge endpoint принимает только `apikey` publishable key и проверенный Telegram `initData`;
- ID берётся из подписи `initData`, а не из body;
- `ctx.supabaseAdmin` получает server secret через `SUPABASE_SECRET_KEYS` и ни один такой ключ не попадает в ответ;
- каждый RPC доступен Edge Function и возвращает protocol 1/schema 6;
- inactive/missing profiles не могут использовать командные RPC;
- `save` для активного профиля отклонён Edge-кодом и database trigger;
- прямые вызовы RPC и чтение economy tables через `anon`/`authenticated` запрещены;
- ошибка RPC возвращает безопасный общий HTTP-ответ, секретные значения не логируются.

### Шаг 7 — опубликовать совместимый клиент в staging

1. Установить в staging-клиенте только staging URL и staging publishable key.
2. Обновить/опубликовать клиент после миграций и функции, затем принудительно открыть свежую версию Mini App на тестовом аккаунте.
3. Убедиться, что клиент посылает `clientProtocolVersion: 1` и `hasLocalSave`, но не отправляет сохранение при активном server mode.
4. На тестовом аккаунте без cloud-строки и без localStorage должен появиться новый серверный профиль. На том же тестовом аккаунте с локальным save и без cloud-строки endpoint должен остановить создание с `local_progress_review_required`; локальный save не должен отправиться на сервер.
5. Для уже существующей строки с `server_mode=false` проверить legacy load/save до активации. Для `server_mode=true` проверить команды и отказ старого `save`.

## 4. Безопасная миграция старых аккаунтов

Ни assessment, ни activation не используют браузерный localStorage. Источник истины — существующая `player_state.game_state`. Активация старого профиля остаётся индивидуальной через текущие assessment/approved hashes. После неё владелец получает новый код через `economy_referral_info`; старый `game_state.referralCode` не доказывает право собственности на код. Существующие аккаунты не привязываются по start link, а завершённые до регистрации приглашения партии никогда не квалифицируются.

Для каждого старого cloud-профиля, только после backup и в закрытом административном workflow:

1. Вызвать `economy_assess_legacy_profile(telegram_id)` из доверенного административного окружения как `service_role`. Не помещать полный JSON профиля в тикет/чат/логи.
2. Сохранить только `status`, список `reasons`, `sourceHash`, `candidateHash`, `dryRunUtcDate`, флаги наличия batch/claim и согласованные агрегаты. `ready` не означает автоматическое разрешение массовой активации.
3. Сравнить candidate с текущим `normalizeState()` и проверенной копией исходного профиля. Проверить balance, score, lifetime, purchases, equipped items, timers, task/achievement/level/streak claims, referral fields и любые расширения.
4. Если статус `manual_review_required`, hash/date устарел, claim-история неполна, таймер неоднозначен или конверсия не подтверждена — **не активировать и не начислять**. Сохранить исходную строку неизменной и направить на ручное разбирательство.
5. Для разрешённого профиля активировать ровно один ID с теми же source/candidate hashes и UTC date. Сразу проверить, что control row включён, revision увеличен на 1, state равен утверждённому candidate, а исходный snapshot сохранён. Повторная активация не должна повторять конверсию.
6. Одновременно открыть этот Telegram-аккаунт на двух устройствах и проверить канонический результат до продолжения игры.

Шаблон для **одного staging/test профиля** в защищённой `psql`-сессии. Не выводить и не сохранять поле `candidateState` в терминальный лог, SQL editor history или чат:

```sql
BEGIN;
SET LOCAL ROLE service_role;
WITH assessed AS (
  SELECT public.economy_assess_legacy_profile(<TEST_TELEGRAM_ID>) AS report
)
SELECT jsonb_build_object(
  'status', report->'status',
  'reasons', report->'reasons',
  'sourceHash', report->'sourceHash',
  'candidateHash', report->'candidateHash',
  'dryRunUtcDate', report->'dryRunUtcDate',
  'firstVisitEligible', report->'firstVisitEligible',
  'preservedUnknownTopLevelKeys', report->'preservedUnknownTopLevelKeys'
) FROM assessed;
COMMIT;
```

После ручного сравнения хэшей и canonical candidate вызов активации возможен лишь с теми же данными, в тот же день, для одного разрешённого ID:

```sql
BEGIN;
SET LOCAL ROLE service_role;
SELECT public.economy_activate_legacy_profile(
  <TEST_TELEGRAM_ID>, '<APPROVED_SOURCE_HASH>', '<APPROVED_CANDIDATE_HASH>', '<DRY_RUN_UTC_DATE>'::date
)->>'status' AS status;
COMMIT;
```

Если статус не `activated`, остановиться и исследовать код причины. После успеха отдельным read-only запросом сверить `player_economy_control.server_mode`, `revision`, `state_schema_version` и snapshot status/hash. Для production сначала нужен staging rehearsal и отдельное разрешение владельца; не запускать эти шаблоны циклом.

Не импортировать локальный save автоматически даже если пользователь уверяет, что он актуальнее. При отсутствии cloud-профиля local save блокирует автоматическую серверную регистрацию и остаётся на устройстве. Для его переноса потребуется отдельная, проверяемая процедура сверки с историей выплат и явное подтверждение; такой перенос не входит в текущий релиз.

## 5. Локальный и staging test suite

Перед тестами сохранить локальный SQL state отдельно. В disposable PostgreSQL после базовой миграции применить новую миграцию и запускать:

```sh
node --check app.js
node --check i18n.js
node --test tests/game-rules.test.cjs
deno check --no-lock supabase/functions/quick-function/index.ts
supabase config validate
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/server-economy-new-profile.sql
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/server-economy-arcade-tickets.sql
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/server-economy-idempotency-conflicts.sql
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/server-economy-manual-claims.sql
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/server-economy-legacy-compatibility.sql
```

Три concurrency-скрипта (`run-server-economy-concurrent-collect.sh`, `run-server-economy-concurrent-idempotent-retry.sh`, `run-server-economy-concurrent-purchase-balance-boundary.sh`) запускать только с проверенным disposable Docker PostgreSQL endpoint. Они используют временные синтетические fixtures и guarded cleanup. Никогда не задавать им production DSN.

Сценарий тестирования устройств и восстановления:

| Сценарий | Действие | Ожидаемый результат |
|---|---|---|
| Новый аккаунт без локального save | Открыть Mini App тестового бота на Mac | Создан один server-mode профиль, первый визит записан, нулевой стартовый баланс; клиент получает каноническое состояние. |
| Два одновременных первых входа | Открыть один и тот же пустой тестовый Telegram аккаунт на Mac и iPhone почти одновременно | Одна `player_state` и одна control-запись; оба клиента получают канонический профиль; приветственная/дневная выплата не дублируется. |
| Только локальный save, облачной строки нет | Открыть этот тестовый Telegram аккаунт на устройстве с local save | Сервер не создаёт пустой аккаунт и не принимает сохранение; status `Local progress needs review`; local backup остаётся на месте. |
| Старый cloud аккаунт | Взять synthetic legacy fixture с points, active batch, покупками и claims; assessment → diff → activation | Баланс/покупки/claim evidence сохранены, таймер не сброшен/не собран, никаких новых выплат. Неоднозначные fixtures остаются без activation. |
| Mac и iPhone одновременно | Открыть один тестовый Telegram account на двух устройствах | Оба получают один server revision; команды сериализуются; после ответа другого устройства обновить страницу/перезапустить приложение для свежего canonical state. |
| Запуск и завершение партии | Запустить с одного устройства, дождаться серверного времени окончания, собрать с другого | Серверный таймер используется, сбор начисляется максимум один раз. |
| Повторный сбор | Повторить тот же `requestId` и затем отправить новый request для уже удалённой партии | Точный retry возвращает сохранённый receipt без выплаты; новый request отклоняется как batch missing/already collected. |
| Покупка улучшения | Купить с одного устройства; параллельно купить тот же уровень на другом | Цена проверяется сервером; при нехватке/гонке только одна допустимая покупка; клиентам возвращается актуальное состояние. |
| Потеря интернета | Отключить сеть перед стартом/покупкой/сбором, затем включить | Не подтверждать локальную мутацию как серверную; pending request сохраняет тот же UUID, состояние подтягивается через retry/reopen. Никакой full-state save для активного профиля. |
| Ответ потерян после успешной команды | Оборвать соединение после commit до получения ответа, повторить запрос с прежним UUID | Сохранённый receipt, одно изменение баланса/revision. |
| Конкурентные операции | Запустить SQL concurrency suites и повторить на staging тестовых аккаунтах | Одна допустимая операция на спорный batch/balance; нет двойной выплаты/отрицательного баланса/потери revision. |
| Перезапуск | Закрыть приложение после незавершённой партии и во время pending request, затем открыть снова | Партия продолжает исходный серверный таймер; тот же pending UUID безопасно повторяется; серверный state перекрывает локальный кэш. |
| Старый открытый клиент | Оставить прежнюю версию Mini App открытой до тестового перехода, обновить сервер, повторить full save | Старый save отклонён для активированного аккаунта; новое состояние не перезаписывается; проверить пользовательский путь обновления приложения. |
| Гонка первой регистрации и старого save | В synthetic базе поставить legacy upsert и `economy_create_profile` на один отсутствующий ID в обоих порядках | Если upsert завершился первым, он остаётся legacy и серверная регистрация не меняет его state. Если server insert завершился первым, старый upsert ждёт и триггер отклоняет его. |

Стресс- и нагрузочные тесты выполнять только на изолированном staging с отдельными synthetic accounts, лимитами запросов и наблюдением за DB connections. Не слать нагрузку на production.

## 6. План отката и восстановления

Новая схема устроена аддитивно; откат приложения не требует и не должен удалять пользовательские строки, receipts, snapshots или таблицы. **Не откатывать SQL через DROP и не восстанавливать старый backup поверх живой БД.** Сначала остановить дальнейший rollout и сохранить диагностический снимок.

| Инцидент | Безопасное действие |
|---|---|
| SQL миграция завершилась ошибкой | Не повторять вслепую и не править migration history. Снять текст ошибки без данных игроков, проверить какие миграции записаны и перечень уже созданных объектов в тестовой базе. Поскольку migration history может расходиться с частично применёнными объектами, восстановить тестовый проект из проверенного backup или подготовить forward-fix; к production не переходить. |
| Ошибка Edge Function после deploy | Остановить активацию и регистрацию новых server profiles. Вернуть предыдущий Edge deployment/версию функции, которая умеет старый load/save. Активированные профили останутся защищены database trigger; старый `save` их не запишет. Для них нужен исправленный совместимый function или forward-fix, нельзя снимать server_mode массово. |
| Клиенты не авторизуются | Проверить `verify_jwt=false`, SDK-ключи default, клиентский publishable key, тестовый Telegram bot token, срок/подпись `initData`, имя функции. Не отключать проверку `initData`, не менять проектный secret на клиенте. Вернуть предыдущую совместимую функцию/клиентскую конфигурацию и оставить записи целыми. |
| Некорректная синхронизация или Mac/iPhone расходятся | Немедленно остановить активации/обновление клиентов, сохранить `player_state`, control, request receipts и migration snapshots. Для `server_mode=true` канонический state — сервер; не выполнять полный импорт старого device save. Сравнить receipts/revisions и восстановить корректный state только через проверенную точечную транзакцию/forward-fix с backup до/после. |
| Балансы не совпадают | Заблокировать дальнейшую активацию конкретных профилей. Сопоставить исходный source snapshot, approved candidate hash, receipts и revision в защищённой среде. Не начислять разницу автоматически; не очищать receipts; исправление — документированная compensating transaction с отдельным review, не переписывание исторических строк. |
| Массово не проходят игровые команды | Остановить rollout клиента и больше не активировать аккаунты. Проверить функцию, DB schema version, role grants, `SUPABASE_SECRET_KEYS`, журналы кодов ошибок. Вернуть предыдущий function deployment, если он обслуживает старый контракт; активированные аккаунты оставить в server mode до восстановления. Починить forward, проверить на staging, затем продолжить постепенно. |
| Реферальная система работает некорректно | Немедленно поставить `REFERRAL_LINKS_ENABLED=false` и скрыть/остановить раздачу новых ссылок. Не удалять referrals, ledger или receipt. Уже зарегистрированным игрокам оставить `economy_collect_batch_with_referral` активным: откат на Edge-код, вызывающий только `economy_collect_batch`, может позволить обычный Collect без парной выплаты. Исправить Edge/RPC вперёд и проверить транзакцию на staging; затем продолжить обработку pending-приглашений. |
| Ошибочная активация профиля | Не пытаться вернуть его к mutable `server_mode=false` без специального доказанного reverse protocol. Сохранить `source_state` и approved candidate. Подготовить review-одобренную обратную транзакцию, которая восстанавливает только конкретный источник и оставляет receipts/snapshots/audit trail; проверить на копии сначала. |

После стабилизации сверить row counts, агрегаты балансов и статусы профилей с pre-deploy backup/снимком. В production допустимы только reviewed additive/forward migrations и per-profile corrections без удаления исходных данных.

## 7. Production checklist — пока не выполнять

До любой production-команды нужны все пункты:

1. Закоммиченный и отдельно проверенный release candidate с этой функцией, миграциями, клиентом и тестовым отчётом; текущая рабочая копия содержит другие незакоммиченные изменения.
2. Проверенный production backup и успешное восстановление в отдельной среде.
3. Полученная и сверенная production schema/RLS/grants/trigger/role membership/migration history; все предположения preflight подтверждены.
4. Пройден staging end-to-end на новом аккаунте, старых fixtures, iPhone/Mac, offline/retry, race tests и rollback rehearsal.
5. Проверены production secret names и `TELEGRAM_BOT_TOKEN` в Dashboard без копирования значений; проверены default publishable/secret key mappings; production bot-token ownership подтверждена.
6. Проверен dry run, его project ref совпадает с production, ожидаемый список содержит только одобренные миграции. Владельцем отдельно подтверждены `db push`, deploy функции и смена frontend endpoint/key.
7. Сформирован список старых профилей с `ready`/`manual_review_required`; ручная активация выполняется постепенно по одному профилю после сверки hashes и состояния. Нет bulk activation.
8. Есть окно наблюдения, метрики отказов RPC/latency, контакты отката и проверенный совместимый клиент.

Для перехода остаётся: сначала выполнить staging rollout, закрыть найденные риски, подготовить чистый reviewed release, подтвердить production inventory/backup/env и получить отдельное разрешение владельца на конкретные production-команды. Самостоятельно их не выполнять.
