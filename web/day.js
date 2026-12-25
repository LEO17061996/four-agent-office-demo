// The sample day. Everything on the page is worked out from this list, the
// clock and the visitor's answer, so the slider can jump to any minute.
{
const at = (s) => { const [h, m] = s.split(':'); return h * 60 + +m; };
const clock = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

const AGENTS = {
  lead: { name: 'Lead agent', short: 'Lead', color: '#8a5a44' },
  bd: { name: 'Business Development', short: 'Business', color: '#1499c2' },
  mr: { name: 'Market Research', short: 'Research', color: '#e0a100' },
  me: { name: 'Marketing & Ecommerce', short: 'Marketing', color: '#2f9e6e' },
};

const TASKS = {
  prices: { title: 'Compare lamp prices in 12 shops', agent: 'mr', due: '11:30' },
  leads: { title: 'Find 10 interior designers to contact', agent: 'bd', due: '13:00' },
  page: { title: 'Write the product page for the Arc lamp', agent: 'me', due: '15:00' },
  reviews: { title: 'Read customer reviews of 3 competitors', agent: 'mr', due: '16:00' },
  report: { title: 'Outline the weekly report', agent: 'lead', due: '17:00' },
  email: { title: 'Send the intro email to 10 designers', agent: 'bd', due: '17:30' },
};

const START = at('08:45'), END = at('18:05'), ASK = at('13:50'), HOLD = at('15:30');

// agent: [who, what they are doing, words]   task: [id, column, flag]
const DAY = [
  { t: '08:45', agent: ['lead', 'working', 'Planning the day'], chat: { from: 'lead', kind: 'Plan', text: 'Good morning. 6 tasks today. One will need your approval this afternoon.' } },
  { t: '08:55', agent: ['mr', 'working', 'Comparing prices'], task: ['prices', 'doing'] },
  { t: '09:00', chat: { from: 'you', kind: 'Reminder', text: 'Call the accountant at 09:30.' }, log: '09:00 reminder sent' },
  { t: '09:05', agent: ['bd', 'working', 'Looking for designers'], task: ['leads', 'doing'] },
  { t: '09:30', agent: ['me', 'idle', 'Waiting for the prices'] },
  { t: '10:30', chat: { from: 'mr', kind: 'Due 11:30', text: 'Compare lamp prices in 12 shops' }, log: '10:30 deadline warning sent' },
  { t: '10:05', agent: ['mr', 'problem', 'One shop blocks the check'], task: ['prices', 'doing', 'Problem'], chat: { from: 'mr', kind: 'Problem', text: 'One shop blocks the price check. I have asked the lead agent what to do.' }, log: '10:05 problem sent' },
  { t: '10:20', agent: ['mr', 'meeting', 'Asking the lead agent'], also: ['lead', 'meeting', 'Helping Market Research'] },
  { t: '11:00', agent: ['mr', 'working', 'Finishing the table'], also: ['lead', 'working', 'Outlining the report'], task: ['prices', 'doing'] },
  { t: '11:00', task: ['report', 'doing'] },
  { t: '11:25', agent: ['mr', 'done', 'Prices finished'], task: ['prices', 'done'], chat: { from: 'mr', kind: 'Done', text: 'Compared 11 of 12 shops. The lead agent told me to skip the one that blocks us.' }, log: '11:25 finished task sent' },
  { t: '11:35', agent: ['me', 'working', 'Writing the product page'], task: ['page', 'doing'] },
  { t: '11:45', agent: ['mr', 'working', 'Reading reviews'], task: ['reviews', 'doing'] },
  { t: '12:00', chat: { from: 'bd', kind: 'Due 13:00', text: 'Find 10 interior designers to contact' }, log: '12:00 deadline warning sent' },
  { t: '13:00', agent: ['bd', 'working', '7 of 10 found, running late'], task: ['leads', 'doing', 'Overdue'], chat: { from: 'bd', kind: 'Overdue', text: 'Find 10 interior designers to contact. I have 7 so far.' }, log: '13:00 overdue message sent' },
  { t: '13:35', agent: ['bd', 'done', 'List finished'], task: ['leads', 'done'], chat: { from: 'bd', kind: 'Done', text: 'Found 10 interior designers, 35 minutes late.' }, log: '13:35 finished task sent' },
  { t: '13:50', agent: ['bd', 'waiting', 'Needs your approval'], task: ['email', 'waiting'], chat: { from: 'bd', kind: 'Approval needed', text: 'Send the intro email to these 10 designers?', ask: true }, log: '13:50 approval request sent' },
  { t: '14:00', log: '14:00 send failed, trying again' },
  { t: '14:08', chat: { from: 'me', kind: 'Due 15:00', text: 'Write the product page for the Arc lamp', note: 'Delayed. This is from 14:00.' }, log: '14:08 sent after the connection came back' },
  { t: '14:45', agent: ['me', 'done', 'Product page finished'], task: ['page', 'done'], chat: { from: 'me', kind: 'Done', text: 'The Arc lamp page is written. Price set from this morning\'s table.' }, log: '14:45 finished task sent' },
  { t: '15:00', agent: ['me', 'idle', 'Nothing due'] },
  { t: '15:20', unanswered: true, chat: { from: 'bd', kind: 'Still waiting', text: 'Send the intro email to these 10 designers?', ask: true }, log: '15:20 asked again' },
  { t: '15:40', agent: ['mr', 'done', 'Reviews finished'], task: ['reviews', 'done'], chat: { from: 'mr', kind: 'Done', text: 'Read 240 reviews. The top complaint is short cables.' }, log: '15:40 finished task sent' },
  { t: '15:55', agent: ['mr', 'meeting', 'Sharing the reviews'], also: ['lead', 'meeting', 'Reading the results'] },
  { t: '16:30', chat: { from: 'you', kind: 'Reminder', text: 'Pick up the parcel before 17:30.' }, log: '16:30 reminder sent' },
  { t: '16:32', agent: ['mr', 'idle', 'Nothing due'], also: ['lead', 'working', 'Finishing the report'] },
  { t: '17:00', agent: ['lead', 'done', 'Report finished'], task: ['report', 'done'], chat: { from: 'lead', kind: 'Done', text: 'The weekly report outline is ready.' }, log: '17:00 finished task sent' },
  { t: '17:20', agent: ['lead', 'working', 'Writing the summary'] },
];

const AFTER = {
  approved: (t) => [
    { t, agent: ['bd', 'working', 'Sending the emails'], task: ['email', 'doing'], log: `${clock(t)} you approved` },
    { t: t + 30, agent: ['bd', 'done', 'Emails sent'], task: ['email', 'done'], chat: { from: 'bd', kind: 'Done', text: 'Sent the intro email to 10 designers.' }, log: `${clock(t + 30)} finished task sent` },
    { t: t + 50, agent: ['bd', 'idle', 'Nothing due'] },
  ],
  rejected: (t) => [
    { t, agent: ['bd', 'working', 'Putting the email on hold'], task: ['email', 'todo', 'On hold'], log: `${clock(t)} you rejected` },
    { t: t + 15, chat: { from: 'bd', kind: 'On hold', text: 'OK, nothing was sent. The email stays as a draft until you change it.' }, log: `${clock(t + 15)} confirmation sent` },
    { t: t + 30, agent: ['bd', 'idle', 'Nothing due'] },
  ],
};

function summary(answer) {
  const sent = answer.status === 'approved';
  return {
    t: '18:00', agent: ['lead', 'done', 'Summary sent'],
    chat: { from: 'lead', kind: 'Summary', text: 'Your day in short.', rows: [
      ['Done', sent ? '6 of 6 tasks' : '5 of 6 tasks'],
      ['Late', '1, by 35 minutes'],
      ['Problems', '1 shop blocked us, skipped'],
      ['Waiting for you', sent ? 'nothing' : 'intro email, on hold'],
    ] },
    log: '18:00 daily summary sent',
  };
}

/** How the day looks at minute t. answer is null or { status, t }. */
function look(t, answer) {
  const events = DAY.filter((e) => !(e.unanswered && answer && answer.t < at(e.t)));
  if (answer) events.push(...AFTER[answer.status](answer.t), summary(answer));
  const list = events
    .map((e, i) => ({ ...e, i, t: typeof e.t === 'string' ? at(e.t) : e.t }))
    .filter((e) => e.t <= t)
    .sort((a, b) => a.t - b.t || a.i - b.i);

  const agents = {}, tasks = {}, chat = [], log = [];
  for (const id in AGENTS) agents[id] = { mode: 'idle', text: 'Nothing due' };
  for (const id in TASKS) tasks[id] = { ...TASKS[id], col: 'todo', flag: '' };
  for (const e of list) {
    for (const a of [e.agent, e.also]) if (a) agents[a[0]] = { mode: a[1], text: a[2] };
    if (e.task) Object.assign(tasks[e.task[0]], { col: e.task[1], flag: e.task[2] ?? '' });
    if (e.chat) chat.push({ ...e.chat, t: e.t });
    if (e.log) log.push(e.log);
  }
  return { agents, tasks, chat, log, step: list.length };
}

const Day = { AGENTS, TASKS, START, END, ASK, HOLD, at, clock, look };
if (typeof window !== 'undefined') window.Day = Day;
if (typeof module !== 'undefined') module.exports = Day;
}
