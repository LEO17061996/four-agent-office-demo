// One readable run of the real program: a sample day squeezed into about a
// minute, with failures and two kills. Prints both sides, engine and Telegram.
import { rig } from './rig.js';

const started = Date.now();
const say = (who, text) => console.log(`${((Date.now() - started) / 1000).toFixed(1).padStart(5)}s  ${who.padEnd(9)} ${text}`);
const notes = {
  ok: 'delivered', fail: 'answers 502, nothing delivered', busy: 'answers 429, wait 1 s',
  hang: 'delivered, but no answer sent back',
};
const nextMinute = new Date(Math.ceil((started + 12_000) / 60_000) * 60_000).toISOString().slice(11, 16);

const r = await rig(null, {
  env: { TIMEZONE: 'UTC', SUMMARY_TIME: nextMinute },
  onEvent: (act, text) => say('telegram', `${notes[act]}: ${text.replaceAll('\n', ' / ')}`),
  onLine: (line) => { const [, event, ...rest] = line.split(' '); say('engine', `${event} ${rest.join(' ')}`); },
});

try {
  say('drill', `engine starts, summary set for ${nextMinute} UTC`);
  await r.start();

  say('drill', 'a task due in 3 s with a warning 2 s before, a reminder due in 6 s, a problem and an approval');
  const task = await r.post('/tasks', { agent: 'Marketing & Ecommerce', title: 'Product page copy', dueAt: Date.now() + 3000, remindBeforeMin: [2 / 60], overdueEveryMin: 4 / 60, overdueMax: 2 });
  await r.post('/reminders', { text: 'Call the supplier', at: Date.now() + 6000 });
  r.fake.script = ['fail', 'busy'];
  await r.post('/problems', { agent: 'Market Research', text: 'One shop blocks the price check' });
  const approval = await r.post('/approvals', { agent: 'Business Development', question: 'Send the intro email to 3 leads?' });
  await r.sleep(4500);

  say('drill', 'KILL -9. The reminder falls due while nothing is running');
  await r.kill();
  await r.sleep(3000);
  say('drill', 'engine starts again');
  await r.start();
  await r.until(() => r.fake.texts().some((t) => t.startsWith('Reminder: Call the supplier')));

  say('drill', 'the owner presses Approve, then Reject by mistake');
  const asked = r.fake.delivered.find((m) => m.text.startsWith('Approval needed'));
  r.fake.press(asked, 'Approve'); r.fake.press(asked, 'Reject');
  await r.until(() => r.fake.answers.length === 2);
  say('drill', `the agent asks and gets: ${(await r.get(`/approvals/${approval.id}`)).status}. The owner saw: ${r.fake.answers.join(' ')}`);

  say('drill', 'the task is finished late, and Telegram takes the message but the answer is lost');
  r.fake.script = ['hang'];
  await r.post(`/tasks/${task.id}/done`, { result: '6 product pages written' });
  await r.until(() => r.fake.texts().some((t) => t.startsWith('Done')));
  say('drill', 'KILL -9 before the engine can know it was delivered');
  await r.kill();
  await r.start();
  await r.until(() => r.fake.texts().filter((t) => t.startsWith('Done')).length === 2);

  say('drill', 'waiting for the summary');
  await r.until(() => r.fake.texts().some((t) => t.startsWith('Summary')), 90_000);
  await r.sleep(1500);
  await r.stop();

  const { outbox } = JSON.parse((await import('node:fs')).readFileSync(`${r.dir}/state.json`, 'utf8'));
  say('drill', `engine stopped. Outbox: ${outbox.map((m) => `${m.key}=${m.status}`).join(', ')}`);
  const counts = {};
  for (const m of r.fake.delivered) counts[m.text.split('\n')[0]] = (counts[m.text.split('\n')[0]] ?? 0) + 1;
  say('drill', 'copies of each message that reached the owner:');
  for (const [text, n] of Object.entries(counts)) say('drill', `  ${n} x ${text}`);
} finally {
  await r.clean();
}
