// Plays the sample day and keeps the office, the chat and the board in step.
{
const { AGENTS, TASKS, START, END, ASK, HOLD, at, clock, look } = window.Day;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const PACE = 8; // sample minutes per second

let t = at('09:06');      // open with something already happening
let answer = null;        // { status, t } once the visitor has pressed a button
let playing = !calm.matches, speed = 1, step = -1, state;

// ---- Office ----
let office = null;
const box = $('office');
try {
  office = window.makeOffice(window.THREE, {
    canvas: $('view'), still: calm.matches,
    colors: Object.fromEntries(Object.entries(AGENTS).map(([id, a]) => [id, a.color])),
  });
} catch {
  $('view').hidden = $('tags').hidden = true; $('off').hidden = false;
}
$('tags').innerHTML = Object.keys(AGENTS).map((id) => `<span class="tag" id="tag-${id}"></span>`).join('');
const WORD = { working: 'working', problem: 'problem', waiting: 'needs you', meeting: 'talking', done: 'done', idle: 'free' };

function theme() {
  const set = document.documentElement.dataset.theme;
  office?.setTheme(set || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
}
function fit() {
  if (!office || !box.clientWidth) return;
  office.size(box.clientWidth, box.clientHeight, Math.min(devicePixelRatio || 1, 2));
}
function placeTags() {
  const wide = box.clientWidth > 620;
  const placed = [];
  // Nearest agent first, so a label that has to move belongs to someone further back
  const heads = Object.keys(AGENTS).map((id) => [id, ...office.headAt(id)]).sort((p, q) => q[2] - p[2]);
  for (let [id, x, y] of heads) {
    const tag = $(`tag-${id}`), mode = state.agents[id].mode;
    const news = mode === 'problem' || mode === 'waiting' || mode === 'done';
    const text = !wide ? WORD[mode] : news ? `${AGENTS[id].short}: ${WORD[mode]}` : AGENTS[id].short;
    if (tag.textContent !== text) { tag.textContent = text; tag.w = tag.offsetWidth; tag.h = tag.offsetHeight; }
    tag.dataset.mode = mode;
    x = Math.max(4, Math.min(box.clientWidth - tag.w - 4, x - tag.w / 2)); y -= tag.h;
    // Step up over any label already there
    for (const p of [...placed].sort((a, b) => b.y - a.y)) if (x < p.x + p.w + 4 && p.x < x + tag.w + 4 && y < p.y + p.h + 3 && p.y < y + tag.h + 3) y = p.y - tag.h - 3;
    placed.push({ x, y, w: tag.w, h: tag.h });
    tag.style.transform = `translate(${x.toFixed(1)}px,${Math.max(0, y).toFixed(1)}px)`;
  }
}

// ---- Page ----
const COLS = [['todo', 'To do'], ['doing', 'Doing'], ['waiting', 'Waiting for you'], ['done', 'Done']];
const dot = (id) => `<i style="--c:${AGENTS[id].color}"></i>`;

function message(m, i, all) {
  const last = m.ask && i === all.findLastIndex((x) => x.ask);
  let foot = '';
  if (m.ask && answer) foot = `<em>${answer.status === 'approved' ? 'Approved' : 'Rejected'} at ${clock(answer.t)}</em>`;
  else if (last) foot = '<div class="ask"><button type="button" data-say="approved">Approve</button><button type="button" data-say="rejected">Reject</button></div>';
  const who = m.from === 'you' ? '<b>Your reminders</b>' : `<b>${dot(m.from)}${esc(AGENTS[m.from].name)}</b>`;
  return `<div class="msg" data-kind="${esc(m.kind)}"${m.ask ? ' data-ask' : ''}><small>${who}<span>${clock(m.t)}</span></small>`
    + `<strong>${esc(m.kind)}.</strong> ${esc(m.text)}${m.note ? `<em>${esc(m.note)}</em>` : ''}`
    + (m.rows ? `<dl>${m.rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : '') + `${foot}</div>`;
}

function draw(jump) {
  const before = state?.chat.length ?? 0;
  state = look(t, answer);
  step = state.step;
  office?.show(state, jump || calm.matches);
  $('agents').innerHTML = Object.entries(AGENTS).map(([id, a]) => `<li style="--c:${a.color}"><b>${esc(a.name)}</b><span>${esc(state.agents[id].text)}</span></li>`).join('');
  const chat = $('chat');
  // Only touch messages that changed, so a focused button keeps its focus
  const html = state.chat.map(message);
  while (chat.children.length > html.length) chat.lastElementChild.remove();
  html.forEach((h, i) => {
    const old = chat.children[i];
    if (old?.html === h) return;
    if (old) old.outerHTML = h; else chat.insertAdjacentHTML('beforeend', h);
    chat.children[i].html = h;
  });
  if (!jump && state.chat.length > before) chat.lastElementChild.classList.add('new');
  chat.scrollTop = chat.scrollHeight;
  $('log').innerHTML = state.log.slice(-2).map((l) => `<li${/failed/.test(l) ? ' class="bad"' : ''}>${esc(l)}</li>`).join('');
  $('board').innerHTML = COLS.map(([col, name]) => {
    const rows = Object.values(state.tasks).filter((k) => k.col === col);
    return `<div><h3>${name}</h3><ul>${rows.map((k) => `<li>${esc(k.title)}<small>${dot(k.agent)}${esc(AGENTS[k.agent].name)} <span>due ${k.due}</span>${k.flag ? ` <mark>${esc(k.flag)}</mark>` : ''}</small></li>`).join('') || '<li class="none">Nothing here right now</li>'}</ul></div>`;
  }).join('');
}

function clockFace() {
  $('clock').textContent = clock(t);
  $('slider').value = t;
  $('slider').style.setProperty('--at', `${(t - START) / (END - START) * 100}%`);
  $('slider').setAttribute('aria-valuetext', clock(t));
  office?.time(t);
  const held = !answer && t >= HOLD;
  $('hold').textContent = held ? 'The day waits here until you press Approve or Reject in the chat.' : '';
  $('play').textContent = t >= END ? 'Replay' : playing && !held ? 'Pause' : 'Play';
}

function moveTo(next, jump) {
  // Going back to before the question takes the answer back too.
  if (answer && next < answer.t && jump) answer = null;
  t = Math.max(START, Math.min(answer ? END : HOLD, next));
  if (jump || look(t, answer).step !== step) draw(jump);
  clockFace();
}

$('slider').min = START; $('slider').max = END;
$('slider').addEventListener('input', (e) => moveTo(+e.target.value, true));
$('play').addEventListener('click', () => {
  if (t >= END) { answer = null; playing = true; moveTo(START, true); return; }
  playing = !playing; clockFace();
});
$('speed').addEventListener('click', () => { speed = speed === 1 ? 2 : speed === 2 ? 0.5 : 1; $('speed').textContent = `${speed}x`; });
$('chat').addEventListener('click', (e) => {
  const say = e.target.closest('[data-say]')?.dataset.say;
  if (!say || answer || t < ASK) return;
  answer = { status: say, t: Math.floor(t) };
  playing = true;
  draw(false); clockFace();
});

let grab = null;
box.addEventListener('pointerdown', (e) => { grab = e.clientX; box.setPointerCapture(e.pointerId); });
box.addEventListener('pointermove', (e) => { if (grab === null || !office) return; office.turn((grab - e.clientX) / 300); grab = e.clientX; });
for (const n of ['pointerup', 'pointercancel']) box.addEventListener(n, () => { grab = null; });

// ---- Go ----
theme(); fit(); draw(true); clockFace();
const themeWatch = new MutationObserver(theme);
themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme);
const sizeWatch = new ResizeObserver(fit);
sizeWatch.observe(box);

let seen = true;
const eyes = new IntersectionObserver(([e]) => { seen = e.isIntersecting; });
eyes.observe(box);

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (playing && t < (answer ? END : HOLD)) moveTo(t + dt * PACE * speed, false);
  if (office && seen) { office.frame(dt, Math.max(1, speed)); placeTags(); }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
}
