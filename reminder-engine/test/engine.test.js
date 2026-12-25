// Rules of the engine, on a clock the test moves by hand.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { Engine } from '../src/engine.js';
import { Store } from '../src/store.js';
import { Telegram } from '../src/telegram.js';
import { toInstant } from '../src/time.js';
import { startFakeTelegram } from './fake-telegram.js';

const MIN = 60_000;
let fake, dir, store, engine, clock;
const at = (time, day = '2026-12-28') => toInstant(day, time, 'Europe/Madrid');
const go = async (time, day) => { clock = at(time, day); await engine.tick(); };
const open = () => {
  store = new Store(dir);
  engine = new Engine({ store, telegram: new Telegram({ token: 'TEST', chatId: 42, apiBase: fake.url, timeoutMs: 300 }), now: () => clock });
};

beforeEach(async () => {
  fake = await startFakeTelegram();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-'));
  clock = at('08:00');
  open();
});
afterEach(async () => { store.close(); await fake.stop(); fs.rmSync(dir, { recursive: true }); });

test('a personal reminder goes out at its time, once', async () => {
  engine.addReminder({ text: 'Call the bank', at: at('09:00') });
  await go('08:59'); assert.equal(fake.calls, 0);
  await go('09:00'); await go('09:01');
  assert.deepEqual(fake.texts(), ['Reminder: Call the bank']);
});

test('a daily reminder stays at 09:00 when the clocks change', async () => {
  const r = engine.addReminder({ text: 'Check orders', at: at('09:00', '2027-03-27'), repeat: 'daily' });
  await go('09:00', '2027-03-27'); // Spain moves to summer time that night
  assert.equal(r.nextAt, at('09:00', '2027-03-28'));
  assert.equal(r.nextAt - at('09:00', '2027-03-27'), 23 * 60 * MIN);
});

test('a deadline gives a warning, then overdue follow-up, up to its limit', async () => {
  engine.addTask({ agent: 'Marketing & Ecommerce', title: 'Product page copy', dueAt: at('12:00'), remindBeforeMin: [60], overdueEveryMin: 60, overdueMax: 2 });
  for (const t of ['10:59', '11:00', '11:30', '12:00', '12:30', '13:00', '14:00', '15:00']) await go(t);
  assert.deepEqual(fake.texts().map((t) => t.split(':')[0]), ['Due 12', 'Overdue since 12', 'Overdue since 12']);
});

test('a finished task stops its reminders and is reported once', async () => {
  const t = engine.addTask({ agent: 'Market Research', title: 'Price check', dueAt: at('12:00') });
  clock = at('10:30');
  engine.completeTask(t.id, '14 shops compared'); engine.completeTask(t.id);
  await go('10:30'); await go('11:00'); await go('13:00');
  assert.deepEqual(fake.texts(), ['Done: Price check\nMarket Research: 14 shops compared']);
});

test('a moved deadline starts the reminders over', async () => {
  const t = engine.addTask({ agent: 'Lead agent', title: 'Plan', dueAt: at('12:00') });
  await go('11:00');
  engine.rescheduleTask(t.id, at('16:00'));
  await go('12:00'); await go('15:00');
  assert.deepEqual(fake.texts(), ['Due 12:00: Plan\nLead agent', 'Due 16:00: Plan\nLead agent']);
});

test('a failed send is tried again and only then marked sent', async () => {
  engine.addReminder({ text: 'A', at: at('09:00') });
  fake.script = ['fail', 'fail'];
  await go('09:00');
  assert.equal(store.state.outbox[0].status, 'pending');
  await go('09:00'); assert.equal(fake.calls, 1, 'waits before trying again');
  await go('09:01'); await go('09:02'); await go('09:03');
  assert.equal(fake.calls, 3);
  assert.deepEqual(fake.texts(), ['Reminder: A']);
  assert.equal(store.state.outbox[0].status, 'sent');
});

test('"too many requests" holds every message for as long as Telegram asks', async () => {
  engine.addReminder({ text: 'A', at: at('09:00') }); engine.addReminder({ text: 'B', at: at('09:00') });
  fake.script = ['busy'];
  await go('09:00'); assert.equal(fake.calls, 1);
  await go('09:01'); assert.deepEqual(fake.texts().sort(), ['Reminder: A', 'Reminder: B']);
});

test('a message Telegram refuses for good is not retried and does not block others', async () => {
  engine.addReminder({ text: 'A', at: at('09:00') }); engine.addReminder({ text: 'B', at: at('09:00') });
  fake.script = ['bad'];
  await go('09:00'); await go('10:00');
  assert.deepEqual(fake.texts(), ['Reminder: B']);
  assert.equal(store.state.outbox[0].status, 'refused');
});

test('when the answer is lost, the second copy says it may be a repeat', async () => {
  engine.addReminder({ text: 'A', at: at('09:00') });
  fake.script = ['drop'];
  await go('09:00'); await go('09:01');
  assert.equal(fake.delivered.length, 2);
  assert.match(fake.texts()[1], /You may have this one already/);
});

test('a message held up by an outage says what time it is from', async () => {
  engine.addReminder({ text: 'A', at: at('09:00') });
  fake.script = ['fail', 'fail'];
  await go('09:00'); await go('09:01'); await go('09:30');
  assert.deepEqual(fake.texts(), ['Reminder: A\n(Delayed. This is from 09:00.)']);
});

test('two ticks at the same moment send one message', async () => {
  engine.addReminder({ text: 'A', at: at('09:00') });
  clock = at('09:00');
  await Promise.all([engine.tick(), engine.tick(), engine.deliver()]);
  assert.equal(fake.calls, 1);
});

test('after a long gap: one overdue message, one late reminder, no burst', async () => {
  engine.addTask({ agent: 'Business Development', title: 'Lead list', dueAt: at('12:00'), remindBeforeMin: [1440, 60], overdueEveryMin: 30 });
  engine.addReminder({ text: 'Stand-up', at: at('08:30'), repeat: 'daily' });
  await go('08:10'); fake.delivered.length = 0;
  store.close(); clock = at('16:00', '2026-12-30'); open(); await engine.tick();
  assert.equal(fake.delivered.length, 2);
  assert.ok(fake.texts().some((t) => t.startsWith('Overdue since Mon 28 Dec 12:00: Lead list') || /^Overdue since Mon,? 28 Dec 12:00: Lead list/.test(t)), fake.texts().join('|'));
});

test('an approval takes one answer, only from the owner\'s chat', async () => {
  const a = engine.requestApproval({ agent: 'Marketing & Ecommerce', question: 'Publish the new listing?' });
  await go('08:00');
  const [msg] = fake.delivered;
  assert.deepEqual(msg.buttons.map((b) => b.text), ['Approve', 'Reject']);
  fake.press(msg, 'Approve', 999); await engine.pollAnswers(1);
  assert.equal(a.status, 'waiting');
  fake.press(msg, 'Approve'); fake.press(msg, 'Reject'); await engine.pollAnswers(1);
  assert.equal(a.status, 'approved');
  assert.deepEqual(fake.answers, ['Approved', 'Already approved.']);
});

test('an unanswered approval is asked again, up to its limit', async () => {
  engine.requestApproval({ agent: 'Lead agent', question: 'Order samples?' });
  for (const t of ['08:00', '09:59', '10:00', '12:00', '14:00', '16:00', '17:00']) await go(t);
  assert.equal(fake.delivered.length, 4); // the request and three nudges
});

test('the daily summary goes out once and lists the day', async () => {
  const a = engine.addTask({ agent: 'Market Research', title: 'Price check', dueAt: null });
  engine.addTask({ agent: 'Business Development', title: 'Lead list', dueAt: at('10:00'), overdueMax: 0 });
  engine.requestApproval({ agent: 'Lead agent', question: 'Order samples?' });
  engine.reportProblem({ agent: 'Market Research', text: 'One shop blocks the price check' });
  engine.completeTask(a.id);
  await go('17:59'); fake.delivered.length = 0;
  await go('18:00'); await go('18:30');
  const texts = fake.texts().filter((t) => t.startsWith('Summary'));
  assert.equal(texts.length, 1);
  for (const part of ['Done today (1)\n- Price check', 'Overdue (1)\n- Lead list', 'Waiting for you (1)\n- Order samples?', 'Problems today (1)\n- One shop blocks']) assert.ok(texts[0].includes(part), part);
});

test('a second engine on the same data folder is refused', () => {
  fs.writeFileSync(path.join(dir, 'engine.lock'), String(process.ppid));
  assert.throws(() => new Store(dir), /Another engine/);
});

test('a damaged state file stops the engine and names the backups', () => {
  store.save(); store.close();
  fs.writeFileSync(path.join(dir, 'state.json'), '{"tasks":');
  assert.throws(() => new Store(dir), /Restore a copy from backups/);
});

test('bad input is refused', () => {
  assert.throws(() => engine.addReminder({ text: 'A', at: '2026-12-28T09:00' }), /time zone/);
  assert.throws(() => engine.addTask({ title: 'A' }), /agent/);
  assert.throws(() => engine.completeTask('constructor'), /No such item/);
});
