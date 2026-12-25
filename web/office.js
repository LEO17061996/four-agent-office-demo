// The 3D office. It draws what it is told: show({ agents, tasks }) and time(t).
{
const PALETTE = {
  light: { floor: '#f6fbfd', edge: '#b4d9e6', wall: '#c4e4ef', wall2: '#b2d9e7', desk: '#ffffff', leg: '#7fa9b8', rug: '#a9d5e4', chair: '#4f7a89', dark: '#06222e', board: '#ffffff', sky: 1.0, amb: 0.62, sun: 0.62 },
  dark: { floor: '#1c4557', edge: '#0f3040', wall: '#17394a', wall2: '#133241', desk: '#d6e8ef', leg: '#5d8595', rug: '#28596e', chair: '#7fa4b2', dark: '#04161e', board: '#0b2a38', sky: 0.5, amb: 0.6, sun: 0.55 },
};
const DESKS = { lead: [-3.7, -2.0], bd: [-0.3, -2.0], mr: [-3.7, 1.7], me: [-0.3, 1.7] };
const LANE = -0.25, HALL = 2.0;
const TABLE = [4.0, -1.9];
const SOFA = [4.0, 2.3];
const SEATS = { lead: [4.0, -3.0, 0], mr: [2.95, -1.9, Math.PI / 2] }; // the only two who meet
const REST = { lead: [3.0, 1.5, 0.5], bd: [2.75, 2.9, 0.9], mr: [4.0, 3.3, 0.2], me: [5.0, 0.95, -0.3] };

function makeOffice(THREE, { canvas, context, colors, still = false }) {
  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: true });
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
  const col = (c) => new THREE.Color(c).convertSRGBToLinear();

  const mats = {};
  const mat = (name) => (mats[name] ??= new THREE.MeshStandardMaterial({ roughness: 0.85 }));
  const paint = (c, extra) => new THREE.MeshStandardMaterial({ color: col(c), roughness: 0.6, ...extra });
  const mesh = (geo, m, x = 0, y = 0, z = 0, parent = scene) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z); o.castShadow = o.receiveShadow = true;
    parent.add(o); return o;
  };
  const box = (w, h, d, m, x, y, z, parent) => mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z, parent);
  const tube = (r1, r2, h, m, x, y, z, parent) => mesh(new THREE.CylinderGeometry(r1, r2, h, 28), m, x, y, z, parent);

  // Light
  const ambient = new THREE.HemisphereLight(0xffffff, 0x9cc7d6, 1);
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
  sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.03;
  scene.add(ambient, sun, sun.target);

  // Room
  box(12.6, 0.3, 8.6, mat('edge'), 0, -0.2, -0.1);
  box(12.4, 0.1, 8.4, mat('floor'), 0, 0, -0.1);
  box(12.6, 3.3, 0.2, mat('wall'), 0, 1.6, -4.35);
  box(0.2, 3.3, 8.6, mat('wall2'), -6.25, 1.6, -0.1);
  const pane = new THREE.MeshBasicMaterial();
  for (const z of [-2.1, 0.6, 3.0]) {
    box(0.06, 1.7, 1.9, mat('desk'), -6.13, 1.85, z);
    box(0.08, 1.5, 1.7, pane, -6.12, 1.85, z).receiveShadow = false;
    box(0.1, 1.5, 0.06, mat('desk'), -6.1, 1.85, z);
  }

  // Wall board: the same cards as the task board on the page
  box(4.3, 1.75, 0.08, mat('dark'), -0.4, 2.05, -4.22);
  box(4.14, 1.6, 0.08, mat('board'), -0.4, 2.05, -4.2);
  const COLS = ['todo', 'doing', 'waiting', 'done'];
  for (let i = 1; i < 4; i++) box(0.02, 1.45, 0.02, mat('leg'), -2.47 + i * 1.035, 2.05, -4.15);
  const cards = {};
  const agentMat = Object.fromEntries(Object.entries(colors).map(([id, c]) => [id, paint(c)]));

  // Wall clock
  const face = tube(0.5, 0.5, 0.08, mat('desk'), 3.9, 2.35, -4.2); face.rotation.x = Math.PI / 2;
  const rim = mesh(new THREE.TorusGeometry(0.5, 0.05, 10, 40), mat('dark'), 3.9, 2.35, -4.16);
  rim.castShadow = false;
  const hand = (len, w) => { const g = new THREE.Group(); g.position.set(3.9, 2.35, -4.13); box(w, len, 0.02, new THREE.MeshBasicMaterial({ color: col('#06222e') }), 0, len / 2 - 0.04, 0, g); scene.add(g); return g; };
  const hourHand = hand(0.28, 0.06), minuteHand = hand(0.42, 0.04);

  // Desks
  const screens = {};
  for (const [id, [x, z]] of Object.entries(DESKS)) {
    box(1.9, 0.08, 0.85, mat('desk'), x, 0.8, z);
    for (const s of [-1, 1]) box(0.08, 0.76, 0.7, mat('leg'), x + s * 0.85, 0.4, z);
    box(1.9, 0.1, 0.04, agentMat[id], x, 0.72, z + 0.43);
    const lid = box(0.62, 0.4, 0.03, mat('dark'), x, 1.04, z + 0.16); lid.rotation.x = 0.22;
    box(0.62, 0.03, 0.4, mat('leg'), x, 0.86, z - 0.04);
    screens[id] = new THREE.MeshBasicMaterial({ color: col(colors[id]) });
    const logo = box(0.16, 0.12, 0.01, screens[id], x, 1.04, z + 0.185); logo.rotation.x = 0.22; logo.castShadow = false;
    tube(0.07, 0.06, 0.15, agentMat[id], x + 0.62, 0.91, z + 0.1);
    tube(0.3, 0.3, 0.09, mat('chair'), x, 0.46, z - 0.72);
    tube(0.05, 0.05, 0.4, mat('leg'), x, 0.24, z - 0.72);
    tube(0.28, 0.28, 0.04, mat('leg'), x, 0.07, z - 0.72);
  }

  // Meeting table, rug, sofa, plants
  tube(1.55, 1.55, 0.02, mat('rug'), TABLE[0], 0.06, TABLE[1]);
  tube(0.72, 0.72, 0.08, mat('desk'), TABLE[0], 0.78, TABLE[1]);
  tube(0.08, 0.3, 0.72, mat('leg'), TABLE[0], 0.41, TABLE[1]);
  box(3.6, 0.02, 2.7, mat('rug'), SOFA[0] + 0.05, 0.06, SOFA[1] + 0.2);
  box(0.75, 0.4, 2.0, mat('chair'), 5.6, 0.28, 2.5);
  box(0.22, 0.85, 2.0, mat('chair'), 5.95, 0.5, 2.5);
  tube(0.42, 0.42, 0.06, mat('desk'), 4.15, 0.42, 2.3);
  tube(0.05, 0.2, 0.38, mat('leg'), 4.15, 0.24, 2.3);
  const leaf = paint('#2f9e6e');
  for (const [x, z, s] of [[-5.6, -3.7, 1], [5.75, -3.8, 1.15], [-5.65, 3.6, 0.85]]) {
    tube(0.26 * s, 0.2 * s, 0.45 * s, mat('desk'), x, 0.27 * s, z);
    for (let i = 0; i < 6; i++) {
      const l = mesh(new THREE.SphereGeometry(0.2 * s, 12, 10), leaf, x + Math.cos(i * 1.05) * 0.2 * s, (0.8 + (i % 3) * 0.16) * s, z + Math.sin(i * 1.05) * 0.2 * s);
      l.scale.set(0.55, 1.7, 0.55); l.rotation.set(Math.sin(i * 1.05) * 0.5, 0, -Math.cos(i * 1.05) * 0.5);
    }
  }

  // Avatars
  const PINK = '#ff2e7e', RED = '#e0401f';
  const eyeMat = new THREE.MeshBasicMaterial({ color: col('#dff1f7') });
  const visorMat = paint('#06222e', { roughness: 0.25 });
  const skin = paint('#f4fafc');
  function avatar(id) {
    const g = new THREE.Group(); g.scale.setScalar(1.16);
    const body = new THREE.Group(), head = new THREE.Group();
    scene.add(g); g.add(body);
    mesh(new THREE.CapsuleGeometry(0.27, 0.36, 6, 18), agentMat[id], 0, 0.86, 0, body);
    const badge = mesh(new THREE.CircleGeometry(0.07, 20), skin, 0, 0.95, 0.275, body); badge.castShadow = false;
    head.position.y = 1.52; body.add(head);
    const skull = mesh(new THREE.SphereGeometry(0.3, 24, 18), skin, 0, 0, 0, head); skull.scale.set(1.08, 0.92, 0.95);
    const visor = mesh(new THREE.SphereGeometry(0.25, 24, 16), visorMat, 0, 0, 0.09, head); visor.scale.set(1.0, 0.66, 0.9);
    const eyes = [-1, 1].map((s) => { const e = mesh(new THREE.SphereGeometry(0.042, 10, 10), eyeMat, s * 0.095, 0.01, 0.322, head); e.scale.set(1, 1.5, 0.5); e.castShadow = false; return e; });
    tube(0.015, 0.015, 0.16, mat('leg'), 0, 0.34, 0, head);
    const lamp = new THREE.MeshBasicMaterial();
    mesh(new THREE.SphereGeometry(0.06, 12, 12), lamp, 0, 0.45, 0, head).castShadow = false;
    const limb = (m, x, y, len, r) => { const p = new THREE.Group(); p.position.set(x, y, 0); mesh(new THREE.CapsuleGeometry(r, len, 4, 12), m, 0, -len / 2 - r / 2, 0, p); body.add(p); return p; };
    const arms = [-1, 1].map((s) => limb(agentMat[id], s * 0.33, 1.08, 0.3, 0.075));
    const legs = [-1, 1].map((s) => limb(visorMat, s * 0.13, 0.58, 0.36, 0.09));
    // The card a waiting agent holds up
    const card = box(0.42, 0.3, 0.03, new THREE.MeshBasicMaterial({ color: col(PINK) }), 0, -0.62, 0.04, arms[1]);
    card.visible = false; card.castShadow = false;
    return { id, g, body, head, eyes, lamp, arms, legs, card, mode: 'idle', path: [], face: 0, since: 0, seed: Object.keys(colors).indexOf(id) * 1.7 };
  }
  const people = Object.fromEntries(Object.keys(colors).map((id) => [id, avatar(id)]));

  const spot = (id, mode) => {
    const [x, z] = DESKS[id];
    if (mode === 'meeting') return SEATS[id];
    if (mode === 'idle') return REST[id];
    if (mode === 'waiting') return [x + 1.25, z + 0.75, 0.25];
    return [x, z - 0.72, 0]; // at the desk
  };
  const zone = (mode) => (mode === 'meeting' ? 'table' : mode === 'idle' ? 'sofa' : 'desk');
  // Way out from a spot to the hall, so nobody walks through furniture
  const wayOut = (id, mode) => {
    const [x, z] = DESKS[id];
    if (zone(mode) === 'desk') {
      const side = x + 1.25;
      return mode === 'waiting' ? [[side, LANE], [HALL, LANE]] : [[side, z - 0.72], [side, LANE], [HALL, LANE]];
    }
    if (zone(mode) === 'table') return [[HALL + 0.35, SEATS[id][1]], [HALL, LANE]];
    return [[HALL, REST[id][1]], [HALL, LANE]];
  };

  function send(p, mode, jump) {
    const from = p.mode, to = spot(p.id, mode);
    p.mode = mode; p.since = 0;
    if (jump) { p.path = []; p.g.position.set(to[0], 0, to[1]); p.face = p.g.rotation.y = to[2]; p.end = to; return; }
    const same = zone(from) === zone(mode);
    const seatToSide = same && zone(mode) === 'desk' && (from === 'waiting') !== (mode === 'waiting');
    const side = [DESKS[p.id][0] + 1.25, DESKS[p.id][1] - 0.72];
    p.end = to;
    // Already on the way to this very spot
    const goal = p.path[p.path.length - 1];
    if (goal && goal[0] === to[0] && goal[1] === to[1]) return;
    const route = same ? (seatToSide ? [side] : []) : [...wayOut(p.id, from), ...wayOut(p.id, mode).reverse()];
    // Someone caught mid-walk finishes that walk first, to stay clear of the desks
    p.path.push(...route, [to[0], to[1]]);
  }

  function show({ agents, tasks }, jump = still) {
    for (const [id, a] of Object.entries(agents)) if (a.mode !== people[id].mode || jump) send(people[id], a.mode, jump);
    const rows = [0, 0, 0, 0];
    for (const [id, t] of Object.entries(tasks)) {
      cards[id] ??= box(0.84, 0.17, 0.05, agentMat[t.agent], 0, 0, -4.14);
      const c = COLS.indexOf(t.col);
      cards[id].position.set(-1.95 + c * 1.035, 2.66 - rows[c]++ * 0.225, -4.14);
    }
  }

  const morning = col('#bfe6f5'), noon = col('#8fd3ef'), dusk = col('#f3b48f');
  let theme = 'light';
  function time(t) {
    hourHand.rotation.z = -(t / 720) * Math.PI * 2;
    minuteHand.rotation.z = -(t / 60) * Math.PI * 2;
    const k = Math.min(1, Math.max(0, (t - 525) / 560)); // 0 in the morning, 1 at the end
    pane.color.copy(morning).lerp(noon, Math.min(1, k * 2.2)).lerp(dusk, Math.max(0, (k - 0.7) / 0.3)).multiplyScalar(PALETTE[theme].sky);
    sun.position.set(-7 + k * 5, 11, 6 + k * 3);
  }
  function setTheme(name) {
    theme = name;
    const p = PALETTE[name];
    for (const [n, m] of Object.entries(mats)) m.color.copy(col(p[n]));
    ambient.intensity = p.amb; sun.intensity = p.sun;
  }

  // Fit the whole room in the frame, whatever its shape
  let spin = 0, w = 1, h = 1;
  const corners = [];
  for (const x of [-6.35, 6.35]) for (const z of [-4.45, 4.2]) for (const y of [-0.35, z < 0 || x < 0 ? 3.25 : 0]) corners.push([x, y, z]);
  const v = new THREE.Vector3();
  function aim() {
    const a = 0.36 + spin, tilt = 0.62;
    const place = (d) => {
      camera.position.set(Math.sin(a) * Math.cos(tilt) * d, Math.sin(tilt) * d + 0.8, Math.cos(a) * Math.cos(tilt) * d);
      camera.lookAt(0, 0.8, 0); camera.updateMatrixWorld();
    };
    camera.clearViewOffset(); camera.updateProjectionMatrix();
    let lo = 8, hi = 90, box2;
    const measure = () => {
      const b = [9, -9, 9, -9];
      for (const c of corners) { v.set(...c).project(camera); b[0] = Math.min(b[0], v.x); b[1] = Math.max(b[1], v.x); b[2] = Math.min(b[2], v.y); b[3] = Math.max(b[3], v.y); }
      return b;
    };
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2; place(mid); box2 = measure();
      if (box2[1] - box2[0] < 1.94 && box2[3] - box2[2] < 1.9) hi = mid; else lo = mid;
    }
    place(hi); box2 = measure();
    // Centre what the camera sees
    camera.setViewOffset(w, h, (box2[0] + box2[1]) / 4 * w, -(box2[2] + box2[3]) / 4 * h, w, h);
  }
  function size(width, height, ratio = 1) {
    w = width; h = height;
    renderer.setPixelRatio(ratio); renderer.setSize(w, h, false);
    camera.aspect = w / h; aim();
  }
  function turn(by) { spin = Math.max(-0.42, Math.min(0.5, spin + by)); aim(); }

  const lampColor = { problem: RED, waiting: PINK, done: '#2f9e6e', working: '#1499c2', meeting: '#1499c2', idle: '#9fbfca' };
  const ease = (from, to, dt, k = 9) => from + (to - from) * Math.min(1, dt * k);
  let life = 0;
  function frame(dt, pace = 1) {
    life += dt;
    for (const p of Object.values(people)) {
      const { g, body, head, arms, legs } = p, s = life + p.seed;
      let walking = false;
      let left = 3.4 * pace * dt;
      while (p.path.length && left > 0) {
        const [x, z] = p.path[0], dx = x - g.position.x, dz = z - g.position.z, d = Math.hypot(dx, dz);
        if (d <= left) { g.position.set(x, 0, z); left -= d; p.path.shift(); }
        else { g.position.x += dx / d * left; g.position.z += dz / d * left; p.face = Math.atan2(dx, dz); left = 0; walking = true; }
      }
      if (!walking && p.end) p.face = p.end[2];
      const turnBy = Math.atan2(Math.sin(p.face - g.rotation.y), Math.cos(p.face - g.rotation.y));
      g.rotation.y += turnBy * Math.min(1, dt * 10);
      if (!walking) p.since += dt;

      const mode = walking ? 'walk' : p.mode;
      const seated = mode === 'working';
      const pose = { y: 0, lean: 0, armL: 0.1, armR: 0.1, outL: -0.12, outR: 0.12, legL: 0, legR: 0, nod: 0, look: 0 };
      const m = still ? 0 : 1;
      if (mode === 'walk') { const c = Math.sin(s * 11); Object.assign(pose, { y: Math.abs(c) * 0.04, armL: c * 0.6, armR: -c * 0.6, legL: -c * 0.6, legR: c * 0.6 }); }
      if (seated) Object.assign(pose, { y: -0.13, armL: -1.15 + Math.sin(s * 15) * 0.09 * m, armR: -1.15 + Math.cos(s * 13) * 0.09 * m, legL: -1.4, legR: -1.4, nod: 0.12 + Math.sin(s * 1.3) * 0.05 * m, look: Math.sin(s * 0.7) * 0.18 * m });
      if (mode === 'problem') Object.assign(pose, { armL: -2.55, armR: -2.55, outL: 0.45, outR: -0.45, look: Math.sin(s * 6) * 0.35 * m, nod: 0.1 });
      if (mode === 'waiting') Object.assign(pose, { armR: -2.85 + Math.sin(s * 5) * 0.12 * m, outR: 0.15, y: Math.abs(Math.sin(s * 2.5)) * 0.05 * m, nod: -0.12 });
      if (mode === 'done') { const hop = p.since < 2.6 ? Math.abs(Math.sin(p.since * 6)) * 0.22 * m : 0; Object.assign(pose, { y: hop, armL: -2.8, armR: -2.8, outL: -0.35, outR: 0.35, nod: -0.15 }); }
      if (mode === 'meeting') Object.assign(pose, { armL: -0.55 + Math.sin(s * 3) * 0.35 * m, armR: -0.5 + Math.cos(s * 2.3) * 0.3 * m, nod: Math.sin(s * 4) * 0.1 * m });
      if (mode === 'idle') Object.assign(pose, { y: Math.sin(s * 2) * 0.012 * m, look: Math.sin(s * 0.5) * 0.5 * m });
      const e = (obj, key, to) => { obj[key] = still ? to : ease(obj[key], to, dt); };
      e(body.position, 'y', pose.y);
      e(arms[0].rotation, 'x', pose.armL); e(arms[1].rotation, 'x', pose.armR);
      e(arms[0].rotation, 'z', pose.outL); e(arms[1].rotation, 'z', pose.outR);
      e(legs[0].rotation, 'x', pose.legL); e(legs[1].rotation, 'x', pose.legR);
      e(head.rotation, 'x', pose.nod); e(head.rotation, 'y', pose.look);
      const blink = (s % 3.7) < 0.12 && !still ? 0.15 : 1.5;
      for (const eye of p.eyes) eye.scale.y = blink;
      p.card.visible = mode === 'waiting';
      p.lamp.color.copy(col(lampColor[p.mode]));
      const on = seated ? 1 : 0.25;
      screens[p.id].color.copy(col(colors[p.id])).multiplyScalar(on);
    }
    renderer.render(scene, camera);
  }
  /** Where an agent's label goes, in pixels of the frame. */
  function headAt(id) {
    const p = people[id];
    v.set(p.g.position.x, 2.38 + p.body.position.y, p.g.position.z).project(camera);
    return [(v.x + 1) / 2 * w, (1 - v.y) / 2 * h];
  }

  setTheme('light');
  return { show, time, setTheme, size, turn, frame, headAt, renderer, people };
}

if (typeof window !== 'undefined') window.makeOffice = makeOffice;
if (typeof module !== 'undefined') module.exports = makeOffice;
}
