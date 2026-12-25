import { addDays, localDay, localTime, toInstant } from './time.js';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const KEEP_SENT = 30 * DAY;

const DEFAULTS = {
  timeZone: 'Europe/Madrid',
  summaryTime: '18:00',
  lateAfterMs: 5 * MIN,       // later than this, the message says when it is from
  firstRetryMs: 5_000,        // then 10 s, 20 s, ... up to maxRetryMs
  maxRetryMs: 10 * MIN,
  approvalNudgeMs: 2 * 60 * MIN,
  approvalNudges: 3,
};

/**
 * Two steps, always in this order:
 *   plan()    turns tasks, reminders and approvals that are due into outbox
 *             messages, and saves both in one write.
 *   deliver() sends what is in the outbox, and marks a message sent only once
 *             Telegram has answered with a message id.
 */
export class Engine {
  #delivering = null;

  constructor({ store, telegram, now = Date.now, log = () => {}, ...options }) {
    this.store = store;
    this.telegram = telegram;
    this.now = now;
    this.log = log;
    const given = Object.entries(options).filter(([, v]) => v !== undefined);
    this.opt = { ...DEFAULTS, ...Object.fromEntries(given) };
    this.pausedUntil = 0;
    this.#recover();
  }

  get state() { return this.store.state; }

  // A message still marked "sending" was cut off by a crash. Telegram may have
  // it already and has no way to ask, so it goes again and says so.
  #recover() {
    const cut = this.state.outbox.filter((m) => m.status === 'sending');
    for (const m of cut) {
      Object.assign(m, { status: m.dropped ? 'dropped' : 'pending', maybeDelivered: true, nextAttemptAt: 0 });
      this.log('recovered', { key: m.key });
    }
    if (cut.length) this.store.save();
  }

  // ---- What agents and people call ----

  addTask({ agent, title, dueAt = null, remindBeforeMin = [60], overdueEveryMin = 120, overdueMax = 5 }) {
    need(agent, 'agent'); need(title, 'title');
    const task = {
      id: this.store.id('t'), agent, title, dueAt: dueAt === null ? null : moment(dueAt, 'dueAt'),
      remindBeforeMin: minutes(remindBeforeMin, 'remindBeforeMin'),
      overdueEveryMin: minutes([overdueEveryMin], 'overdueEveryMin')[0],
      overdueMax, status: 'open', createdAt: this.now(), reminded: [], overdueSent: 0, nextOverdueAt: null,
    };
    this.state.tasks[task.id] = task;
    this.store.save();
    return task;
  }

  completeTask(id, result = '') {
    const task = this.#find('tasks', id);
    if (task.status === 'done') return task; // reporting it twice sends one message
    Object.assign(task, { status: 'done', doneAt: this.now() });
    this.#drop((m) => m.about === id);
    this.#queue(`done:${id}`, id, `Done: ${task.title}\n${task.agent}${result ? `: ${result}` : ''}`);
    this.store.save();
    return task;
  }

  /** A changed deadline starts the task's reminders over. */
  rescheduleTask(id, dueAt) {
    const task = this.#find('tasks', id);
    this.#drop((m) => m.about === id);
    Object.assign(task, { dueAt: moment(dueAt, 'dueAt'), reminded: [], overdueSent: 0, nextOverdueAt: null });
    task.revision = (task.revision ?? 0) + 1;
    this.store.save();
    return task;
  }

  addReminder({ text, at, repeat = 'none' }) {
    need(text, 'text');
    if (!['none', 'daily', 'weekly'].includes(repeat)) throw new Error('repeat must be none, daily or weekly');
    const reminder = { id: this.store.id('r'), text, repeat, nextAt: moment(at, 'at') };
    this.state.reminders[reminder.id] = reminder;
    this.store.save();
    return reminder;
  }

  reportProblem({ agent, text }) {
    need(agent, 'agent'); need(text, 'text');
    const id = this.store.id('p');
    this.#queue(`problem:${id}`, id, `Problem: ${text}\nReported by ${agent}`, { kind: 'problem', agent, note: text });
    this.store.save();
    return { id };
  }

  requestApproval({ agent, question }) {
    need(agent, 'agent'); need(question, 'question');
    const a = { id: this.store.id('a'), agent, question, status: 'waiting', createdAt: this.now(), nudges: 0, nextNudgeAt: this.now() + this.opt.approvalNudgeMs };
    this.state.approvals[a.id] = a;
    this.#queue(`approval:${a.id}`, a.id, this.#approvalText(a), { buttons: buttonsFor(a.id) });
    this.store.save();
    return a;
  }

  // ---- The clock ----

  async tick() {
    this.plan();
    await this.deliver();
  }

  plan() {
    const now = this.now();
    const before = JSON.stringify(this.state);
    for (const t of Object.values(this.state.tasks)) this.#planTask(t, now);
    for (const r of Object.values(this.state.reminders)) this.#planReminder(r, now);
    for (const a of Object.values(this.state.approvals)) this.#planApproval(a, now);
    this.#planSummary(now);
    this.state.outbox = this.state.outbox.filter((m) => m.status === 'pending' || m.status === 'sending' || now - m.createdAt < KEEP_SENT);
    if (JSON.stringify(this.state) !== before) this.store.save();
  }

  #planTask(t, now) {
    if (t.status !== 'open' || t.dueAt === null) return;
    const rev = t.revision ? `.${t.revision}` : '';
    if (now < t.dueAt) {
      const due = t.remindBeforeMin.filter((min) => !t.reminded.includes(min) && now >= t.dueAt - min * MIN);
      if (!due.length) return;
      // After a gap several can be due at once. One message is enough.
      t.reminded.push(...due);
      const nearest = Math.min(...due);
      this.#queue(`due:${t.id}${rev}:${nearest}`, t.id, `Due ${this.#when(t.dueAt, now)}: ${t.title}\n${t.agent}`);
      return;
    }
    if (t.overdueSent >= t.overdueMax || (t.nextOverdueAt !== null && now < t.nextOverdueAt)) return;
    // The deadline has passed, so an unsent "due soon" would now be wrong.
    this.#drop((m) => m.about === t.id);
    t.overdueSent += 1;
    t.nextOverdueAt = now + t.overdueEveryMin * MIN;
    this.#queue(`overdue:${t.id}${rev}:${t.overdueSent}`, t.id, `Overdue since ${this.#when(t.dueAt, now)}: ${t.title}\n${t.agent}, still open`);
  }

  #planReminder(r, now) {
    if (r.nextAt === null || now < r.nextAt) return;
    const dueAt = r.nextAt;
    this.#queue(`reminder:${r.id}:${dueAt}`, r.id, `Reminder: ${r.text}`, { dueAt });
    if (r.repeat === 'none') { r.nextAt = null; return; }
    // Step in local days, so 09:00 stays 09:00 when the clocks change.
    const tz = this.opt.timeZone;
    const time = localTime(dueAt, tz);
    let day = localDay(dueAt, tz);
    do {
      day = addDays(day, r.repeat === 'daily' ? 1 : 7);
      r.nextAt = toInstant(day, time, tz);
    } while (r.nextAt <= now); // missed runs are skipped, not sent in a burst
  }

  #planApproval(a, now) {
    if (a.status !== 'waiting' || a.nudges >= this.opt.approvalNudges || now < a.nextNudgeAt) return;
    a.nextNudgeAt = now + this.opt.approvalNudgeMs;
    // The request itself, or an earlier nudge, may still be waiting to go out.
    if (this.state.outbox.some((m) => m.about === a.id && ['pending', 'sending'].includes(m.status))) return;
    a.nudges += 1;
    this.#queue(`approval:${a.id}:nudge${a.nudges}`, a.id, `Still waiting for your answer\n${this.#approvalText(a)}`, { buttons: buttonsFor(a.id) });
  }

  #planSummary(now) {
    const { timeZone, summaryTime } = this.opt;
    const today = localDay(now, timeZone);
    const at = toInstant(today, summaryTime, timeZone);
    if (this.state.summary.lastDay === today || now < at) return;
    this.state.summary.lastDay = today;
    this.#queue(`summary:${today}`, 'summary', this.summaryText(now), { dueAt: at });
  }

  summaryText(now = this.now()) {
    const { timeZone } = this.opt;
    const today = localDay(now, timeZone);
    const tasks = Object.values(this.state.tasks);
    const list = (title, rows) => (rows.length ? `\n\n${title} (${rows.length})\n${rows.map((r) => `- ${r}`).join('\n')}` : '');
    const isOverdue = (t) => t.status === 'open' && t.dueAt !== null && t.dueAt <= now;
    const next = tasks.filter((t) => t.status === 'open' && t.dueAt > now && t.dueAt <= now + DAY).sort((a, b) => a.dueAt - b.dueAt);
    const problems = this.state.outbox.filter((m) => m.kind === 'problem' && localDay(m.createdAt, timeZone) === today);
    const body = list('Done today', tasks.filter((t) => t.status === 'done' && localDay(t.doneAt, timeZone) === today).map((t) => `${t.title} (${t.agent})`))
      + list('Overdue', tasks.filter(isOverdue).map((t) => `${t.title} (${t.agent})`))
      + list('Waiting for you', Object.values(this.state.approvals).filter((a) => a.status === 'waiting').map((a) => a.question))
      + list('Problems today', problems.map((m) => `${m.note} (${m.agent})`))
      + list('Due in the next 24 hours', next.map((t) => `${this.#when(t.dueAt, now)} ${t.title}`));
    return `Summary for ${today}${body || '\n\nNothing done, due or waiting.'}`;
  }

  // ---- Sending ----

  /** One delivery run at a time, however many timers or calls ask for it. */
  deliver() {
    this.#delivering ??= this.#deliverAll().finally(() => { this.#delivering = null; });
    return this.#delivering;
  }

  async #deliverAll() {
    for (;;) {
      const now = this.now();
      if (now < this.pausedUntil) return;
      const m = this.state.outbox.find((x) => x.status === 'pending' && x.nextAttemptAt <= now);
      if (!m) return;
      m.status = 'sending';
      m.attempts += 1;
      this.store.save(); // on disk before the call, so a crash here is noticed
      try {
        const messageId = await this.telegram.send(this.#finalText(m, now), m.buttons);
        Object.assign(m, { status: 'sent', sentAt: this.now(), messageId, lastError: null });
        this.log('sent', { key: m.key, attempt: m.attempts });
      } catch (err) {
        this.#afterFailure(m, err);
      }
      this.store.save();
    }
  }

  #afterFailure(m, err) {
    m.lastError = err.message;
    if (err.outcome === 'refused') {
      m.status = 'refused';
      this.log('refused', { key: m.key, error: err.message });
      return;
    }
    if (err.outcome !== 'rejected') m.maybeDelivered = true;
    const backoff = Math.min(this.opt.firstRetryMs * 2 ** (m.attempts - 1), this.opt.maxRetryMs);
    const wait = Math.max(backoff, err.retryAfterMs ?? 0);
    // "Too many requests" is about the whole chat, so everything waits.
    if (err.retryAfterMs) this.pausedUntil = this.now() + err.retryAfterMs;
    // Stopping a task's messages while this one was in the air drops it too.
    m.status = m.dropped ? 'dropped' : 'pending';
    m.nextAttemptAt = this.now() + wait;
    this.log('failed', { key: m.key, attempt: m.attempts, error: err.message, retryInMs: wait });
  }

  #finalText(m, now) {
    let text = m.text;
    if (now - m.dueAt > this.opt.lateAfterMs) text += `\n(Delayed. This is from ${this.#when(m.dueAt, now)}.)`;
    if (m.maybeDelivered) text += '\n(You may have this one already. The connection dropped while it was being sent.)';
    return text;
  }

  // ---- Answers from the buttons ----

  async handleUpdate(update) {
    this.state.updatesOffset = update.update_id + 1;
    const press = update.callback_query;
    if (!press) { this.store.save(); return; }
    // Anyone can find a bot. Only the owner's chat can approve.
    if (String(press.message?.chat?.id) !== this.telegram.chatId) {
      this.store.save();
      this.log('ignored', { reason: 'press from another chat' });
      return;
    }
    const [, answer, id] = /^(approve|reject):(\w+)$/.exec(press.data ?? '') ?? [];
    const a = this.state.approvals[id];
    let reply = 'I can\'t find that request.';
    if (a && a.status !== 'waiting') reply = `Already ${a.status}.`;
    else if (a) {
      Object.assign(a, { status: answer === 'approve' ? 'approved' : 'rejected', answeredAt: this.now() });
      this.#drop((m) => m.about === id);
      reply = a.status === 'approved' ? 'Approved' : 'Rejected';
      this.log('answered', { approval: id, status: a.status });
    }
    this.store.save();
    // The answer is saved by now. If these two fail, only the look is stale.
    await this.telegram.answerPress(press.id, reply).catch((err) => this.log('failed', { error: err.message }));
    if (a) {
      await this.telegram.editText(press.message.message_id, `${this.#approvalText(a)}\n\n${a.status === 'approved' ? 'Approved' : 'Rejected'} at ${localTime(a.answeredAt, this.opt.timeZone)}`)
        .catch((err) => this.log('failed', { error: err.message }));
    }
  }

  async pollAnswers(waitSeconds = 25) {
    for (const u of await this.telegram.getUpdates(this.state.updatesOffset, waitSeconds)) await this.handleUpdate(u);
  }

  // ---- Helpers ----

  #queue(key, about, text, extra = {}) {
    if (this.state.outbox.some((m) => m.key === key)) return;
    const now = this.now();
    this.state.outbox.push({ key, about, text, status: 'pending', attempts: 0, createdAt: now, dueAt: now, nextAttemptAt: 0, ...extra });
  }

  #drop(match) {
    for (const m of this.state.outbox) {
      if (!match(m)) continue;
      if (m.status === 'pending') m.status = 'dropped';
      else if (m.status === 'sending') m.dropped = true;
    }
  }

  #find(kind, id) {
    const item = Object.hasOwn(this.state[kind], id) ? this.state[kind][id] : null;
    if (!item) throw new NotFound(`No such item: ${id}`);
    return item;
  }

  #approvalText(a) { return `Approval needed: ${a.question}\nAsked by ${a.agent}`; }

  #when(ms, now) {
    const { timeZone } = this.opt;
    const time = localTime(ms, timeZone);
    const day = localDay(ms, timeZone);
    if (day === localDay(now, timeZone)) return time;
    return `${new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(ms)} ${time}`;
  }
}

export class NotFound extends Error {}

const buttonsFor = (id) => [{ text: 'Approve', data: `approve:${id}` }, { text: 'Reject', data: `reject:${id}` }];

function need(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${name} is required`);
}

function moment(value, name) {
  // A string with no zone would be read in the server's zone, which is a guess.
  if (typeof value === 'string' && !/(Z|[+-]\d\d:\d\d)$/.test(value)) throw new Error(`${name} needs a time zone, like 2026-12-28T09:00:00+01:00`);
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) throw new Error(`${name} is not a date`);
  return ms;
}

function minutes(list, name) {
  if (!Array.isArray(list) || list.some((n) => !Number.isFinite(n) || n < 0)) throw new Error(`${name} must be minutes`);
  return list;
}
