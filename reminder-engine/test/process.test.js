// The real program in its own process, killed and restarted.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rig } from './rig.js';

test('kill -9 before a reminder is due: it goes out after the restart, once', async (t) => {
  const r = await rig(t);
  await r.start();
  await r.post('/reminders', { text: 'Survives a crash', at: Date.now() + 1500 });
  await r.kill();
  await r.sleep(2000); // due while nothing is running
  assert.equal(r.fake.calls, 0);
  await r.start();
  await r.until(() => r.fake.delivered.length === 1);
  await r.kill(); await r.start(); await r.sleep(800);
  assert.deepEqual(r.fake.texts(), ['Reminder: Survives a crash']);
});

test('kill -9 while Telegram is failing: the retry carries on after the restart', async (t) => {
  const r = await rig(t);
  r.fake.script = ['fail', 'fail', 'fail'];
  await r.start();
  await r.post('/problems', { agent: 'Market Research', text: 'Source is down' });
  await r.until(() => r.fake.calls >= 2);
  await r.kill(); await r.start();
  await r.until(() => r.fake.delivered.length === 1);
  await r.sleep(800);
  assert.equal(r.fake.delivered.length, 1);
});

test('kill -9 between delivery and the answer: sent again with a note, never lost', async (t) => {
  const r = await rig(t);
  r.fake.script = ['hang'];
  await r.start();
  await r.post('/problems', { agent: 'Lead agent', text: 'Check this' });
  await r.until(() => r.fake.delivered.length === 1);
  await r.kill(); await r.start();
  await r.until(() => r.fake.delivered.length === 2);
  assert.match(r.fake.texts()[1], /You may have this one already/);
});

test('a press on Approve reaches the agent through the local API', async (t) => {
  const r = await rig(t);
  await r.start();
  const a = await r.post('/approvals', { agent: 'Marketing & Ecommerce', question: 'Publish?' });
  await r.until(() => r.fake.delivered.length === 1);
  r.fake.press(r.fake.delivered[0], 'Approve');
  await r.until(async () => (await r.get(`/approvals/${a.id}`)).status === 'approved');
  assert.match(r.fake.edits[0].text, /Approved at/);
});

test('Telegram unreachable: nothing is lost, and it goes out when it is back', async (t) => {
  const r = await rig(t);
  await r.fake.stop();
  await r.start();
  await r.post('/problems', { agent: 'Lead agent', text: 'Sent during an outage' });
  await r.sleep(500);
  const back = await r.fakeAgain();
  await r.until(() => back.delivered.length === 1);
  assert.doesNotMatch(back.texts()[0], /already/); // it never left, so no warning
});
