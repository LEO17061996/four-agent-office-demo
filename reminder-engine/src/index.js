import { Engine } from './engine.js';
import { createApi } from './server.js';
import { Store } from './store.js';
import { Telegram } from './telegram.js';

const env = process.env;
if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
  console.error('Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID first. See .env.example.');
  process.exit(1);
}

const log = (event, data) => console.log(`${new Date().toISOString()} ${event} ${JSON.stringify(data)}`);
const num = (name, fallback) => (env[name] ? Number(env[name]) : fallback);

const store = new Store(env.DATA_DIR ?? './data');
const telegram = new Telegram({
  token: env.TELEGRAM_BOT_TOKEN, chatId: env.TELEGRAM_CHAT_ID,
  apiBase: env.TELEGRAM_API_BASE, timeoutMs: num('TELEGRAM_TIMEOUT_MS', 10_000),
});
const engine = new Engine({
  store, telegram, log,
  timeZone: env.TIMEZONE || undefined, summaryTime: env.SUMMARY_TIME || undefined,
  firstRetryMs: num('FIRST_RETRY_MS', undefined),
});

const tick = () => engine.tick().catch((err) => log('error', { error: err.message }));
const timer = setInterval(tick, num('TICK_MS', 5_000));
await tick();

const api = createApi(engine);
api.listen(num('PORT', 8787), '127.0.0.1', () => log('ready', { port: api.address().port, pid: process.pid }));

let stopping = false;
(async () => {
  while (!stopping) {
    await engine.pollAnswers(num('POLL_SECONDS', 25)).catch(async (err) => {
      log('failed', { error: err.message });
      await new Promise((r) => setTimeout(r, 5_000));
    });
  }
})();

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    clearInterval(timer);
    api.close();
    await engine.deliver(); // let a message in the air finish
    store.close();
    process.exit(0);
  });
}
