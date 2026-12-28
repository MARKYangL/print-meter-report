// 卷筒炮：解闷的小游戏。「更多」→「小游戏」点了才下载这个文件。
// 自己一个文件、自己一块画布，不读也不改日报、米数、同步和传文件，不上网；只在浏览器里用 mishu-game 这一个格子记声音、输赢和没打完的那局。
// 人物、地图、声音都是这里的代码画出来、算出来的，没有用别人的图和声音。
(() => {
'use strict';
if (window.MishuGame) return;

// ==================== 规则：不碰画面，测试也直接用这一段 ====================
const W = 1600, H = 900, G = 420, VMAX = 880, STEP = 1 / 120, MW = W / 2, MH = H / 2, BODY = 30, GUN = 35, TUBE = 38;
const KINDS = {
  ink:   { name: '墨弹',   tip: '不限量',         r: 46, dmg: 36, left: Infinity },
  tri:   { name: '三连滴', tip: '一次三滴',       r: 30, dmg: 17, left: 2 },
  big:   { name: '大桶墨', tip: '炸得最大',       r: 82, dmg: 54, left: 1 },
  drill: { name: '打孔弹', tip: '先钻进去再炸',   r: 42, dmg: 32, left: 2 },
  tape:  { name: '胶带',   tip: '补 30 点，算一回合', heal: 30, left: 1 },
};
const ORDER = Object.keys(KINDS);
// 电脑的手有多歪：start 第一炮差多少（占力度的几成），每打一炮乘 keep，最准也还差 floor
const LEVELS = [
  { name: '新来的', start: .17, keep: .8,  floor: .058, item: .15, dodge: 0 },
  { name: '熟手',   start: .11, keep: .62, floor: .034, item: .4,  dodge: .3 },
  { name: '老师傅', start: .06, keep: .5,  floor: .016, item: .8,  dodge: .5 },
];
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, rad = d => d * Math.PI / 180;
const seeded = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

// 地面：四种地图，由一个数字算出来，所以存一局只要记这个数字和炸过的坑
function makeGround(seed) {
  const r = seeded(seed), kind = Math.floor(r() * 4), top = new Float32Array(MW), rolls = [], slabs = [];
  const p = [r() * 7, r() * 7, r() * 7], a = [60 + r() * 50, 22 + r() * 22, 8 + r() * 8];
  const wave = x => a[0] * Math.sin(x / 235 + p[0]) + a[1] * Math.sin(x / 104 + p[1]) + a[2] * Math.sin(x / 43 + p[2]);
  const mid = W / 2 + (r() - .5) * 160;
  for (let i = 0; i < MW; i++) {
    const x = i * 2;
    top[i] = kind === 0 ? 610 + wave(x)
      : kind === 1 ? 735 - 210 * (1 - smooth(mid - 330, mid - 180, x)) - 190 * smooth(mid + 180, mid + 330, x) + wave(x) * .22
      : kind === 2 ? 665 + wave(x) * .32
      : 690 + wave(x) * .4;
    top[i] = clamp(top[i], 330, 790);
  }
  if (kind === 2) { const R = 105 + r() * 35; rolls.push([mid, top[Math.round(mid / 2)] - R + 14, R]); }
  if (kind === 3) slabs.push([mid - 190, 440 + r() * 50, 380, 62]);
  const mask = new Uint8Array(MW * MH);
  for (let i = 0; i < MW; i++) for (let j = Math.ceil(top[i] / 2); j < MH; j++) mask[j * MW + i] = 1;
  for (const [cx, cy, R] of rolls) stamp(mask, cx, cy, R, 1);
  for (const [x, y, w, h] of slabs) for (let j = y >> 1; j < (y + h) / 2; j++) for (let i = x >> 1; i < (x + w) / 2; i++) mask[j * MW + i] = 1;
  return { seed, kind, top, rolls, slabs, mask };
}
function stamp(mask, x, y, R, v) {
  const r = R / 2, cx = x / 2, cy = y / 2;
  for (let j = Math.max(0, Math.ceil(cy - r)); j <= Math.min(MH - 1, cy + r); j++) {
    const w = Math.sqrt(r * r - (j - cy) * (j - cy)), a = Math.max(0, Math.ceil(cx - w)), b = Math.min(MW - 1, Math.floor(cx + w));
    if (b >= a) mask.fill(v, j * MW + a, j * MW + b + 1);
  }
}
const solid = (m, x, y) => x >= 0 && x < W && y >= 0 && y < H && m.g.mask[(y >> 1) * MW + (x >> 1)] === 1;
const stands = (m, x, y) => solid(m, x, y + 1) || solid(m, x - 8, y + 1) || solid(m, x + 8, y + 1);

function newMatch({ seed = Math.random() * 2 ** 31 | 0, bot = -1, first = 0, rnd = Math.random } = {}) {
  const g = makeGround(seed), r = seeded(seed ^ 0x5bd1e995);
  const f = [0, 1].map(i => {
    const x = Math.round((i ? 1390 : 210) + (r() - .5) * 130); let y = 0; while (y < H - 2 && !(g.mask[(y >> 1) * MW + (x >> 1)])) y++;
    return { i, x, y: y - 1, vx: 0, vy: 0, air: false, face: i ? -1 : 1, ang: 45, hp: 100, kind: 'ink', legs: 0, last: null, trace: null, shots: 0, hits: 0, err: 1, seen: null, hurt: false,
      left: Object.fromEntries(ORDER.map(k => [k, KINDS[k].left])) };
  });
  const m = { g, f, bot, rnd, turn: first, n: 0, wind: 0, phase: 'aim', t: 0, shots: [], holes: [], ev: [], winner: null, brain: null, pow: 0 };
  startTurn(m, first); return m;
}
function startTurn(m, i) {
  m.turn = i; m.n++; m.phase = 'aim'; m.t = 0; m.brain = null; m.pow = 0;
  m.wind = clamp(Math.round(m.n === 1 ? (m.rnd() - .5) * 6 : m.wind + (m.rnd() - .5) * 7), -5, 5);
  const f = m.f[i]; f.legs = 220; if (!f.left[f.kind]) f.kind = 'ink';
  m.ev.push({ t: 'turn', i });
}
const gun = f => ({ x: f.x, y: f.y - GUN });
const windA = m => m.wind * 14;
function launch(m, i, pow) {
  const f = m.f[i], k = f.kind; if (m.phase !== 'aim' || f.air || !f.left[k]) return false;
  f.left[k]--; f.shots += KINDS[k].heal ? 0 : 1;
  if (KINDS[k].heal) { const was = f.hp; f.hp = Math.min(100, f.hp + KINDS[k].heal); m.phase = 'settle'; m.t = 0; m.ev.push({ t: 'heal', i, n: f.hp - was }); return true; }
  f.last = { ang: f.ang, pow, face: f.face }; f.trace = [];
  const o = gun(f);
  for (const d of k === 'tri' ? [0, -4.5, 4.5] : [0]) {
    const a = rad(f.ang + d), v = VMAX * pow / 100;
    m.shots.push({ k, i, x: o.x + Math.cos(a) * f.face * TUBE, y: o.y - Math.sin(a) * TUBE, vx: Math.cos(a) * v * f.face, vy: -Math.sin(a) * v, t: 0, main: !d });
  }
  m.phase = 'fly'; m.t = 0; m.hit = false; m.ev.push({ t: 'fire', i, k, pow }); return true;
}
function touch(m, s) {   // 0 没碰到，1 地面，2 人
  if (solid(m, s.x, s.y)) return 1;
  for (const f of m.f) if ((f.i !== s.i || s.t > .35) && f.hp > 0 && Math.hypot(s.x - f.x, s.y - (f.y - BODY)) < BODY + 5) return 2;
  return 0;
}
// 飞一小步。电脑瞄准时也用这一个，所以它算的和真打出去的一样
function fly(m, s, dt, ax) {
  for (let n = 0; n < 2; n++) {
    const h = dt / 2; s.x += s.vx * h + ax * h * h / 2; s.y += s.vy * h + G * h * h / 2; s.vx += ax * h; s.vy += G * h; s.t += h;
    const c = touch(m, s); if (c) return c;
    if (s.y > H + 40 || s.x < -900 || s.x > W + 900) return 3;
  }
  return 0;
}
function carve(m, x, y, R, i) { x = Math.round(x); y = Math.round(y); stamp(m.g.mask, x, y, R, 0); m.holes.push([x, y, R, i]); m.ev.push({ t: 'hole', x, y, R, i }); }
function hurt(m, f, n, by) {
  n = Math.round(n); if (n <= 0 || f.hp <= 0) return;
  n = Math.min(n, f.hp); f.hp -= n; f.hurt = true; m.ev.push({ t: 'hurt', i: f.i, n, by }); if (f.hp <= 0) m.ev.push({ t: 'ko', i: f.i });
}
function blast(m, s) {
  const k = KINDS[s.k]; carve(m, s.x, s.y, k.r, s.i); m.ev.push({ t: 'blast', x: s.x, y: s.y, R: k.r, i: s.i, k: s.k });
  for (const f of m.f) {
    const dx = f.x - s.x, dy = f.y - BODY - s.y, d = Math.hypot(dx, dy), reach = k.r + BODY; if (d >= reach || f.hp <= 0) continue;
    const p = 1 - Math.max(0, d - BODY) / k.r;
    hurt(m, f, k.dmg * (.3 + .7 * p), s.i); if (f.i !== s.i && !m.hit) { m.hit = true; m.f[s.i].hits++; }
    f.air = true; f.vx += (d > 3 ? dx / d : 0) * (60 + 100 * p); f.vy -= 90 + 110 * p;
  }
}
function moveBody(m, f, dt) {
  if (f.y > H + 70) { if (f.hp > 0) { f.hp = 0; m.ev.push({ t: 'fell', i: f.i }); m.ev.push({ t: 'ko', i: f.i }); } f.air = false; f.vx = f.vy = 0; return; }
  if (!f.air) { if (stands(m, f.x, f.y)) return; f.air = true; f.vx = f.vx || 0; f.vy = 0; }
  f.vy += G * 1.7 * dt;
  const nx = clamp(f.x + f.vx * dt, 26, W - 26);
  if (!solid(m, nx, f.y - 10) && !solid(m, nx, f.y - 30)) f.x = nx; else f.vx *= -.3;
  const n = Math.max(1, Math.ceil(Math.abs(f.vy * dt) / 2)), dy = f.vy * dt / n;
  for (let i = 0; i < n; i++) {
    if (dy < 0) { if (solid(m, f.x, f.y + dy - 2 * BODY)) { f.vy = 0; break; } f.y += dy; continue; }
    if (stands(m, f.x, f.y)) {
      while (solid(m, f.x, f.y) && f.y > 4) f.y--;
      const v = f.vy; f.air = false; f.vx = f.vy = 0; m.ev.push({ t: 'land', i: f.i, v }); if (v > 380) hurt(m, f, (v - 380) / 13, f.i); break;
    }
    f.y += dy;
  }
}
// 走一步 2 个单位：坡能爬，小坎（24 以内）能跨，大坑的边爬不上去
function walk(m, i, dir) {
  const f = m.f[i]; f.face = dir; if (f.air || f.legs <= 0) return false;
  const x = f.x + dir * 2; if (x < 26 || x > W - 26) return false;
  let y = f.y, up = 0; while (solid(m, x, y) && up <= 24) { y--; up++; }
  if (up > 24) return false;
  if (!up) { let d = 0; while (!stands(m, x, y) && d < 7) { y++; d++; } }
  f.x = x; f.y = y; f.legs -= 2 + up * .5; return true;
}
function step(m, dt = STEP) {
  m.t += dt;
  if (m.phase === 'over') { for (const f of m.f) if (f.hp > 0 || f.y < H + 70) moveBody(m, f, dt); return; }
  if (m.phase === 'aim' && m.bot === m.turn) think(m, dt);
  if (m.phase === 'fly') {
    const ax = windA(m);
    for (const s of [...m.shots]) {
      if (s.bore) {   // 打孔弹：顺着原来的方向往里钻，钻完再炸
        s.bore -= 260 * dt; s.x += s.dx * 260 * dt; s.y += s.dy * 260 * dt;
        if ((s.cut -= 260 * dt) <= 0) { s.cut = 7; carve(m, s.x, s.y, 17, s.i); }
        if (s.bore <= 0 || !m.f.every(f => Math.hypot(s.x - f.x, s.y - f.y + BODY) > BODY + 8)) { m.shots.splice(m.shots.indexOf(s), 1); blast(m, s); }
        continue;
      }
      const tr = m.f[s.i].trace; if (s.main && tr && tr.length < 700 && (!tr.length || Math.hypot(s.x - tr[tr.length - 2], s.y - tr[tr.length - 1]) > 15)) tr.push(Math.round(s.x), Math.round(s.y));
      const c = fly(m, s, dt, ax); if (!c) continue;
      if (c === 1 && s.k === 'drill') { const v = Math.hypot(s.vx, s.vy) || 1; s.bore = 125; s.cut = 0; s.dx = s.vx / v; s.dy = s.vy / v; m.ev.push({ t: 'bore', i: s.i }); continue; }
      m.shots.splice(m.shots.indexOf(s), 1); if (c === 3) m.ev.push({ t: 'lost', i: s.i }); else blast(m, s);
    }
    if (!m.shots.length) { m.phase = 'settle'; m.t = 0; if (!m.hit) m.ev.push({ t: 'miss', i: m.turn }); }
  }
  for (const f of m.f) moveBody(m, f, dt);
  const dead = m.f.filter(f => f.hp <= 0);
  if (m.phase === 'aim' && dead.length) { m.phase = 'settle'; m.t = 0; }
  if (m.phase === 'settle' && m.t > .75 && m.f.every(f => !f.air)) {
    if (dead.length) { m.phase = 'over'; m.t = 0; m.winner = dead.length === 2 ? -1 : 1 - dead[0].i; m.ev.push({ t: 'over', w: m.winner }); }
    else startTurn(m, 1 - m.turn);
  }
}

// ---------- 电脑 ----------
function tryShot(m, f, face, ang, pow, t) {
  const o = gun(f), a = rad(ang), v = VMAX * pow / 100, ax = windA(m), s = { i: f.i, x: o.x + Math.cos(a) * face * TUBE, y: o.y - Math.sin(a) * TUBE, vx: Math.cos(a) * v * face, vy: -Math.sin(a) * v, t: 0 };
  let c = 0; while (!c && s.t < 9) c = fly(m, s, 1 / 60, ax);
  const d = Math.hypot(s.x - t.x, s.y - t.y + BODY), own = Math.hypot(s.x - f.x, s.y - f.y + BODY);
  return { d: c === 3 ? d + 500 : d, bad: own < 95 ? 2000 : 0, time: s.t, face, ang, pow };
}
function bestShot(m, f) {
  const t = m.f[1 - f.i], face = t.x >= f.x ? 1 : -1; let b = null;
  const see = (ang, pow) => { const r = tryShot(m, f, face, ang, pow, t); r.v = Math.max(0, r.d - 18) + r.bad + r.time * 3 + Math.abs(ang - 48) * .7; if (!b || r.v < b.v) b = r; };
  for (let a = 20; a <= 80; a += 6) for (let p = 22; p <= 100; p += 3) see(a, p);
  for (const w of [1, .4]) { const { ang, pow } = b; for (let i = -3; i <= 3; i++) for (let j = -4; j <= 4; j++) see(clamp(ang + i * w * 1.6, 5, 88), clamp(pow + j * w, 8, 100)); }
  return b;
}
function think(m, dt) {
  const f = m.f[m.turn], t = m.f[1 - f.i], L = LEVELS[m.level || 0], R = m.rnd;
  const b = m.brain || (m.brain = { s: 'look', t: 0 }); b.t += dt; if (f.air) return;
  if (b.s === 'look') {
    if (b.t < .55) return;
    // 刚挨了炸，有时候会挪一下
    b.s = 'walk'; b.t = 0; b.dir = R() < .5 ? -1 : 1; b.steps = f.hurt && R() < L.dodge ? 25 + R() * 45 : 0; f.hurt = false;
  }
  if (b.s === 'walk') {
    if (b.steps > 0) { b.acc = (b.acc || 0) + dt * 60; while (b.acc >= 1 && b.steps > 0) { b.acc--; b.steps--; if (!walk(m, f.i, b.dir)) { b.steps = 0; } } return; }
    let shot = bestShot(m, f);
    // 掉在坑里、前面挡住了：先挪几步再看
    if (shot.d > 75 && !b.tried && f.legs > 40) { b.tried = true; b.dir = R() < .6 ? Math.sign(t.x - f.x) : -Math.sign(t.x - f.x); b.steps = 20 + R() * 40; return; }
    const blocked = shot.d > 75;
    if (f.seen && Math.hypot(t.x - f.seen[0], t.y - f.seen[1]) > 70) f.err = Math.min(1, f.err * 1.7); f.seen = [t.x, t.y];
    const mag = Math.max(L.floor, L.start * f.err), sure = mag < L.floor * 1.9;
    f.kind = 'ink';
    if (f.hp <= 45 && f.left.tape && R() < L.item) f.kind = 'tape';
    else if (blocked && f.left.drill) f.kind = 'drill';
    else if (sure && f.left.big && R() < L.item) f.kind = 'big';
    else if (f.left.tri && R() < L.item * .5) f.kind = 'tri';
    else if (sure && f.left.drill && R() < L.item * .25) f.kind = 'drill';
    f.err *= L.keep; b.side = b.side || (f.off = -(f.off || (R() < .5 ? 1 : -1)) * (R() < .25 ? -1 : 1));
    b.pow = clamp(shot.pow * (1 + b.side * mag * (.08 + R() * 1.05)), 8, 100); b.ang = clamp(shot.ang + (R() - .5) * mag * 14, 0, 90); f.face = shot.face;
    b.s = 'turn'; b.t = 0;
  }
  if (b.s === 'turn') {
    if (f.kind === 'tape') { if (b.t > .6) launch(m, f.i, 0); return; }
    const d = b.ang - f.ang, k = 75 * dt; if (Math.abs(d) > k) { f.ang += Math.sign(d) * k; return; }
    f.ang = b.ang; if (b.t > .45) { b.s = 'charge'; b.t = 0; m.ev.push({ t: 'charge', i: f.i }); } return;
  }
  if (b.s === 'charge') { m.pow = Math.min(b.pow, b.t * 82); if (m.pow >= b.pow) launch(m, f.i, b.pow); }
}
const pack = m => ({ seed: m.g.seed, bot: m.bot, level: m.level || 0, turn: m.turn, n: m.n, wind: m.wind, holes: m.holes, f: m.f.map(f => ({ x: Math.round(f.x), y: Math.round(f.y), face: f.face, ang: Math.round(f.ang), hp: f.hp, kind: f.kind, legs: f.legs, last: f.last, trace: f.trace, shots: f.shots, hits: f.hits, err: f.err, left: { ...f.left, ink: 1 } })) });
function unpack(s) {
  const m = newMatch({ seed: s.seed, bot: s.bot }); m.level = s.level; m.turn = s.turn; m.n = s.n; m.wind = s.wind;
  for (const [x, y, R, i] of s.holes) { stamp(m.g.mask, x, y, R, 0); m.holes.push([x, y, R, i]); }
  s.f.forEach((o, i) => { Object.assign(m.f[i], o); m.f[i].left.ink = Infinity; }); m.ev = [{ t: 'turn', i: m.turn }];
  if (![0, 1].includes(m.turn) || !m.f.every(f => Number.isFinite(f.x + f.y + f.hp) && f.hp > 0 && KINDS[f.kind])) throw new Error('存的那局不完整');
  return m;
}
const Core = { W, H, STEP, KINDS, ORDER, LEVELS, BODY, newMatch, step, launch, walk, bestShot, pack, unpack, solid, clamp };
// ==================== 画面 ====================
const INK = ['#0b7ea4', '#d8375a'], PALE = ['#cfe8f0', '#f9d5dc'], K = '#1f2226', PAPER = '#fff', YEL = '#f7c62f', FONT = '"Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif';
const NAME = ['卷卷', '墨墨'], TS = 1.5, SPEED = 1.25, SAVE = 'mishu-game';
const SAY = {
  hurt: [['哎哟！', '我的纸！', '轻点轻点'], ['漏墨了！', '哎呀！', '盖子松了']],
  hit: [['中了！', '卷得漂亮'], ['印上了！', '颜色正好']],
  miss: [['差一点', '风太大了', '再来'], ['跑版了', '手滑了', '再来']],
};
const store = { snd: false, rec: [[0, 0], [0, 0], [0, 0]], first: 1, save: null };
try { const s = JSON.parse(localStorage.getItem(SAVE) || 'null'); if (s) { store.snd = !!s.snd; if (Array.isArray(s.rec) && s.rec.length === 3) store.rec = s.rec.map(r => [+r[0] || 0, +r[1] || 0]); store.first = s.first ? 1 : 0; store.save = s.save || null; } } catch {}
const keep = () => { try { localStorage.setItem(SAVE, JSON.stringify(store)); } catch {} };

let V = null;   // 打开以后的一切都在这里；关掉只是停住，还在这个网页里就接着打
function build() {
  const host = document.createElement('div'); host.id = 'mishuGame';
  // 盖在日报上面，但在传文件的卡片（z-index 50）和网页自己的窗口下面
  host.style.cssText = 'all:initial;position:fixed;top:0;left:0;right:0;bottom:0;z-index:45;background:#cfe2e4';
  const cv = document.createElement('canvas'); cv.tabIndex = 0; cv.setAttribute('role', 'application'); cv.setAttribute('aria-label', '小游戏：卷筒炮，按 Esc 关掉');
  cv.style.cssText = 'position:absolute;left:0;top:0;outline:none;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none';
  (host.attachShadow ? host.attachShadow({ mode: 'open' }) : host).append(cv);
  V = { host, cv, c: cv.getContext('2d', { alpha: false }), on: false, m: null, scr: 'menu', cam: { x: 0, y: 0, dx: 0, dy: 0 }, ui: [], held: new Map(), keys: new Set(), bits: [], pops: [], says: [null, null], clock: 0, last: 0, acc: 0, freeze: 0, shake: 0,
    banner: null, pulse: [0, 0], kick: [0, 0], roll: [0, 0], show: [100, 100], charge: 0, charging: false, mouse: null, scraps: [], note: '', known: new Set(), W: 0, H: 0, touch: false, look: 0, bg: null, land: null, rev: 0, layer: null, view: '', barsAre: '', barsUi: [], raf: 0, at: 0, mode: 2 };
  for (let i = 0; i < 16; i++) V.scraps.push({ x: Math.random() * W, y: Math.random() * 620 - 100, r: Math.random() * 6, s: 5 + Math.random() * 6, c: ['#fff', '#fff', YEL, INK[0], INK[1]][i % 5] });
  cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', cancel);
  cv.addEventListener('wheel', e => { touched(); if (myTurn()) { aimBy(e.deltaY < 0 ? 1 : -1); V.mouse = null; } }, { passive: false });
  for (const t of ['wheel', 'touchmove']) host.addEventListener(t, e => e.preventDefault(), { passive: false });   // 后面的网页不跟着滚
  for (const t of ['contextmenu', 'dragover', 'drop']) host.addEventListener(t, e => { e.preventDefault(); e.stopPropagation(); });
}
const me = () => V.m.f[V.m.turn];
const human = () => V.m && V.scr === 'play' && V.m.bot !== V.m.turn;
const myTurn = () => human() && V.m.phase === 'aim';

// ---------- 开、关、停 ----------
function listen(on) {
  const f = on ? 'addEventListener' : 'removeEventListener', v = window.visualViewport;
  window[f]('keydown', key, true); window[f]('keyup', keyUp, true); window[f]('blur', letGo); window[f]('pagehide', letGo); window[f]('resize', resized); document[f]('focusin', focusIn); document[f]('visibilitychange', wake); if (v) { v[f]('resize', resized); v[f]('scroll', resized); }
}
function open() {
  if (!V) build(); if (V.on) return;
  V.on = true; V.from = [window.scrollX, window.scrollY]; document.body.append(V.host); V.known = new Set(warnings().map(plain)); V.note = '';
  listen(true); size(); V.cv.focus({ preventScroll: true }); V.timer = setInterval(look, 500); touched();
}
function close() {
  if (!V || !V.on) return;
  V.on = false; letGo(); cancelAnimationFrame(V.raf); V.raf = 0; clearInterval(V.timer); listen(false);
  V.host.remove(); if (window.scrollX !== V.from[0] || window.scrollY !== V.from[1]) window.scrollTo(V.from[0], V.from[1]);   // 网页还停在原来的地方
  if (V.ac) V.ac.suspend().catch(() => {});
}
// 画面不动的时候一帧都不画。有人碰了、网页有了新的提醒，再叫醒
function wake() { if (V && V.on && !V.raf) { V.last = 0; V.raf = requestAnimationFrame(frame); } }
function touched() { if (!V) return; V.at = performance.now(); V.dirty = true; wake(); }
const resized = () => { if (V && V.on && size()) touched(); };
function look() {   // 半秒看一次：网页的提醒、传文件的卡片、弹出来的窗口
  if (!V || !V.on || document.hidden) return;
  try { const was = V.note; watchPage(); if (size() || was !== V.note || !!pageDialog() !== !!V.stop) { V.dirty = true; wake(); } } catch (e) { broken(e); }
}
// 正在传文件：少画几帧，处理器留给传文件。只看一眼网页的名单，不改它
const sending = () => { try { return !!(FT.jobs && FT.jobs.size); } catch { return false; } };
function letGo() { if (!V) return; V.dirty = true; V.keys.clear(); V.held.clear(); V.charging = false; V.charge = 0; if (V.hum) { V.hum.stop(); V.hum = null; } }
const pageDialog = () => document.querySelector('dialog[open]');
const focusIn = e => { if (V.on && !pageDialog() && !V.host.contains(e.target) && !(e.target.closest && e.target.closest('#ftBox'))) V.cv.focus({ preventScroll: true }); };
// 网页自己的提醒条被游戏盖住了，所以新冒出来的在游戏里也写一行
function warnings() {
  const out = [];
  for (const e of document.querySelectorAll('[id$="Warn"]')) if (e.style.display !== 'none' && !e.hidden && e.textContent.trim()) out.push(e.textContent.replace(/\s+/g, ' ').trim());
  for (const id of ['autoBtn', 'syncState']) { const e = document.getElementById(id); if (e && /warn/.test(e.style.color)) out.push(e.textContent.trim()); }
  return out;
}
const plain = t => t.replace(/\d+/g, '#');
function watchPage() {
  const now = warnings();
  for (const t of now) if (!V.known.has(plain(t))) { V.known.add(plain(t)); V.note = t.replace(/^[^\p{L}\p{N}]+/u, ''); }
  if (V.note && !now.some(t => plain(t).endsWith(plain(V.note)))) V.note = '';
}
// 按真的看得见的那一块来画：不算滚动条，也不算手机上被地址栏挡住、要滑过去才看得到的
function size() {
  const v = window.visualViewport, e = document.documentElement, l = v ? v.offsetLeft : 0, t = v ? v.offsetTop : 0;
  let w = v ? v.width : Math.min(innerWidth, e.clientWidth || innerWidth), h = v ? v.height : Math.min(innerHeight, e.clientHeight || innerHeight); const box = document.getElementById('ftBox'), b = box && box.style.display !== 'none' && box.getBoundingClientRect();
  if (b && b.height && b.left < l + w && b.top < t + h) { if (w >= 1000) w = Math.max(w - 470, b.left - l); else h = Math.max(h * .55, b.top - t); }   // 传文件的卡片在的时候让开，不压住按钮
  const d = Math.min(2, window.devicePixelRatio || 1); w = Math.max(80, Math.floor(w)); h = Math.max(80, Math.floor(h));
  const k = Math.min(1, w / 340, h / (w >= 700 ? 270 : 400)), is = [w, h, d, l, t].join(); if (is === V.is) return false;   // 实在太小就整个缩小，「关掉」总在里面
  V.is = is; V.k = k; V.P = d * k; w = V.W = w / k; h = V.H = h / k; V.cv.width = Math.round(w * V.P); V.cv.height = Math.round(h * V.P); V.cv.style.cssText += `;left:${l}px;top:${t}px;width:${w * k}px;height:${h * k}px`;
  V.wide = w >= 760; V.low = h < 430; V.top = V.wide ? (V.low ? 44 : 56) : 88; V.bot = V.wide ? (V.low ? 60 : 84) : 162; V.barsAre = V.view = '';
  V.s = Math.max(w / W, (h - V.top - V.bot) / H, .5); V.vw = w / V.s; V.vh = (h - V.top - V.bot) / V.s; V.jump = true; return true;
}
function start(bot, level) {
  if (bot >= 0) store.first = 1 - store.first;
  play(newMatch({ bot, first: bot >= 0 ? store.first : Math.random() < .5 ? 0 : 1 }), level);
}
function play(m, level) {
  if (level !== undefined) m.level = level;
  Object.assign(V, { m, scr: 'play', bits: [], pops: [], says: [null, null], show: m.f.map(f => f.hp), look: 1.1, jump: true, land: null, freeze: 0, shake: 0 }); letGo(); paintLand();
  V.cam.dx = V.cam.dy = 0; const e = m.ev; m.ev = []; e.forEach(event);
}
function toMenu() { V.scr = 'menu'; letGo(); }

// ---------- 按键、鼠标、手指 ----------
function aimBy(d) { if (myTurn() && !V.charging) me().ang = clamp(Math.round(me().ang + d), -15, 90); }
function aimAt(px, py) {
  if (!myTurn() || V.charging) return; const f = me(), p = toWorld(px, py), dx = p.x - f.x, dy = f.y - GUN - p.y; if (Math.hypot(dx, dy) < 18) return;
  f.face = dx >= 0 ? 1 : -1; f.ang = clamp(Math.round(Math.atan2(dy, Math.abs(dx)) * 180 / Math.PI), -15, 90);
}
function pick(k) { if (myTurn() && !V.charging && me().left[k]) { me().kind = k; beep(520, .04); } }
function fireDown() {
  if (!myTurn() || V.charging || me().air) return;
  if (me().kind === 'tape') { launch(V.m, V.m.turn, 0); return; }
  V.charging = true; V.charge = 0; hum();
}
function fireUp() {
  if (!V.charging) return; V.charging = false; if (V.hum) { V.hum.stop(); V.hum = null; }
  const p = gauge(V.charge); if (!myTurn()) return;
  if (p < 6) { pop(me().x, me().y - 104, '按住不放才会蓄力', K, 18); return; }   // 不小心碰一下不算一炮
  launch(V.m, V.m.turn, p);
}
const gauge = t => { const x = t * 50 % 200; return x > 100 ? 200 - x : x; };   // 到顶了再往回走
const KEY = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', Space: 'fire' };
function key(e) {
  if (V.on) touched(); if (!V.on || pageDialog() || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.target && e.target.closest && e.target.closest('#ftBox')) return;   // 正在点传文件的卡片
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
  const k = KEY[e.code]; if (e.key === 'Tab' || /^F\d/.test(e.key)) return;
  e.stopPropagation(); if (k || /^(Digit|Numpad)[1-5]$/.test(e.code) || /^(Enter|PageUp|PageDown|Home|End)$/.test(e.key)) e.preventDefault(); if (e.repeat) return;
  if (V.scr !== 'play' || V.m.phase === 'over') { if (e.key === 'Enter' || k === 'fire') { const b = V.ui.find(u => u.main); if (b) b.tap(); } return; }
  const n = /^(?:Digit|Numpad)([1-5])$/.exec(e.code); if (n) { pick(ORDER[n[1] - 1]); return; }
  if (k === 'fire') { fireDown(); return; }
  if (k) { V.keys.add(k); V.mouse = null; if (k === 'up') aimBy(1); if (k === 'down') aimBy(-1); V.since = V.clock; }
}
function keyUp(e) { if (!V.on) return; touched(); const k = KEY[e.code]; if (!k) return; if (k === 'fire') fireUp(); V.keys.delete(k); }
const at = e => { const r = V.cv.getBoundingClientRect(); return [(e.clientX - r.left) / V.k, (e.clientY - r.top) / V.k]; };
const under = (x, y) => [...V.ui].reverse().find(u => x >= u.x && x <= u.x + u.w && y >= u.y && y <= u.y + u.h);
function down(e) {
  touched();  e.preventDefault(); V.cv.focus({ preventScroll: true }); if (V.ac && V.ac.state === 'suspended') V.ac.resume();
  const [x, y] = at(e), u = under(x, y); V.touch = e.pointerType !== 'mouse'; if (e.button) return;
  try { V.cv.setPointerCapture(e.pointerId); } catch {}
  const h = { u, x, y, x0: x, y0: y, cx: V.cam.dx, cy: V.cam.dy, moved: false }; V.held.set(e.pointerId, h);
  if (u) { if (u.off) return; if (u.hold) { if (u.hold === 'fire') fireDown(); else { V.keys.add(u.hold); V.mouse = null; if (u.hold === 'up') aimBy(1); if (u.hold === 'down') aimBy(-1); V.since = V.clock; } } return; }
  if (!myTurn()) { h.pan = true; return; }
  if (!V.touch) { aimAt(x, y); h.fire = true; fireDown(); return; }
  const p = toScreen(me().x, me().y - GUN); h.aim = Math.hypot(x - p[0], y - p[1]) < 95; h.pan = !h.aim;
}
function move(e) {
  touched();  const [x, y] = at(e), h = V.held.get(e.pointerId);
  if (h) {
    h.x = x; h.y = y; if (Math.hypot(x - h.x0, y - h.y0) > 8) h.moved = true;
    if (h.aim) aimAt(x, y); else if (h.pan && h.moved) { V.cam.dx = h.cx - (x - h.x0) / V.s; V.cam.dy = h.cy - (y - h.y0) / V.s; } return;
  }
  if (e.pointerType !== 'mouse') return;
  const u = under(x, y); V.over = u; V.cv.style.cursor = u ? u.off ? 'default' : 'pointer' : myTurn() ? 'crosshair' : 'default'; if (u || !myTurn()) return;
  // 用键盘调过以后，鼠标轻轻碰一下不改角度，真的挪了才跟着鼠标
  if (!V.mouse) { V.mouse = { x, y, ok: false }; return; }
  if (!V.mouse.ok && Math.hypot(x - V.mouse.x, y - V.mouse.y) < 16) return; V.mouse.ok = true; aimAt(x, y);
}
function up(e) {
  touched();  const h = V.held.get(e.pointerId); if (!h) return; V.held.delete(e.pointerId);
  if (h.u) { if (h.u.hold) { if (h.u.hold === 'fire') fireUp(); else V.keys.delete(h.u.hold); } else if (!h.u.off && under(h.x, h.y) && under(h.x, h.y).id === h.u.id) h.u.tap(); return; }
  if (h.fire) fireUp(); else if (V.touch && !h.moved) aimAt(h.x, h.y);
}
function cancel(e) { touched(); const h = V.held.get(e.pointerId); V.held.delete(e.pointerId); if (!h) return; if (h.fire || h.u && h.u.hold === 'fire') { V.charging = false; V.charge = 0; if (V.hum) { V.hum.stop(); V.hum = null; } } else if (h.u && h.u.hold) V.keys.delete(h.u.hold); }

// ---------- 声音：平时关着，打开了才建 ----------
function audio() { if (!store.snd) return null; try { if (!V.ac) { V.ac = new (window.AudioContext || window.webkitAudioContext)(); V.gain = V.ac.createGain(); V.gain.gain.value = .22; V.gain.connect(V.ac.destination); } if (V.ac.state === 'suspended') V.ac.resume().catch(() => {}); return V.ac; } catch { return null; } }
function beep(f, d = .1, to = f, type = 'triangle', vol = 1, wait = 0) {
  const a = audio(); if (!a) return null; const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + wait;
  o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + d); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + d); o.connect(g); g.connect(V.gain); o.start(t); o.stop(t + d); return o;
}
function hum() { const a = audio(); if (!a) return; const o = a.createOscillator(), g = a.createGain(); o.type = 'square'; g.gain.value = .12; o.frequency.setValueAtTime(110, a.currentTime); o.frequency.linearRampToValueAtTime(330, a.currentTime + 2); o.connect(g); g.connect(V.gain); o.start(); V.hum = o; }
function splash(big) {
  const a = audio(); if (!a) return; const n = a.sampleRate * .35 | 0, b = a.createBuffer(1, n, a.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const s = a.createBufferSource(), f = a.createBiquadFilter(); s.buffer = b; f.type = 'lowpass'; f.frequency.setValueAtTime(big ? 1300 : 2200, a.currentTime); f.frequency.exponentialRampToValueAtTime(160, a.currentTime + .33); s.connect(f); f.connect(V.gain); s.start(); beep(big ? 120 : 180, .25, 40, 'sine', 1.4);
}

// ---------- 规则那边发生了什么 → 画面、声音 ----------
const who = i => V.m.bot < 0 ? NAME[i] : i === V.m.bot ? LEVELS[V.m.level || 0].name : '你';
const any = a => a[Math.random() * a.length | 0];
const pop = (x, y, text, color, size = 24) => V.pops.push({ x, y, text, color, size, t: 0 });
const say = (i, kind) => { V.says[i] = { text: any(SAY[kind][i]), t: kind === 'hurt' ? -.55 : -.1 }; };
function event(e) {
  const m = V.m, f = m.f[e.i];
  if (e.t === 'turn') {
    V.at = performance.now(); V.mouse = null; V.cam.dx = V.cam.dy = 0; store.save = pack(m); keep();
    V.banner = { t: 0, i: e.i, text: m.bot < 0 ? `轮到${NAME[e.i]}` : e.i === m.bot ? `${who(e.i)}在瞄准` : '到你了' };
  } else if (e.t === 'fire') { if (V.hum) { V.hum.stop(); V.hum = null; } V.kick[e.i] = 1; beep(e.k === 'big' ? 130 : 210, .16, 60, 'square', .5); const o = m.f[e.i]; for (let n = 0; n < 7; n++) bit(o.x + o.face * Math.cos(rad(o.ang)) * 58, o.y - GUN - Math.sin(rad(o.ang)) * 58, o.face * (40 + Math.random() * 90), -30 - Math.random() * 70, '#fff', 3 + Math.random() * 3, .45); }
  else if (e.t === 'charge') hum();
  else if (e.t === 'hole') cut(e);
  else if (e.t === 'bore') beep(300, .4, 500, 'sawtooth', .35);
  else if (e.t === 'blast') {
    V.freeze = .05; V.shake = Math.min(1, e.R / 70); splash(e.R > 60); V.pops.push({ blob: seeded(e.x * 31 + e.y | 0), x: e.x, y: e.y, R: e.R, i: e.i, t: 0 });
    for (let n = 0; n < 10 + e.R / 3; n++) { const a = -Math.PI * Math.random(), v = 80 + Math.random() * 230; bit(e.x, e.y - 6, Math.cos(a) * v, Math.sin(a) * v, INK[e.i], 2.5 + Math.random() * 5, 3, true); }
  } else if (e.t === 'hurt') { V.pulse[e.i] = 1; pop(f.x, f.y - 88, '-' + e.n, INK[e.by === e.i ? 1 - e.i : e.by], e.n >= 30 ? 34 : 26); say(e.i, 'hurt'); if (e.by !== e.i && Math.random() < .6) say(e.by, 'hit'); }
  else if (e.t === 'heal') { pop(f.x, f.y - 88, '+' + e.n, '#2f7d4f', 28); beep(420, .12, 640); beep(640, .16, 860, 'triangle', 1, .12); }
  else if (e.t === 'miss') { if (Math.random() < .55) say(e.i, 'miss'); }
  else if (e.t === 'land') { if (e.v > 200) V.pulse[e.i] = Math.max(V.pulse[e.i], .5); }
  else if (e.t === 'fell') pop(clamp(f.x, 60, W - 60), H - 60, '掉下去了', K, 28);
  else if (e.t === 'over') {
    store.save = null; if (m.bot >= 0 && e.w >= 0) store.rec[m.level][e.w === m.bot ? 1 : 0]++; keep(); letGo();
    const good = m.bot < 0 || e.w === 1 - m.bot; [0, 1, 2, 3].forEach(n => beep(good ? [392, 494, 587, 784][n] : [392, 349, 311, 262][n], .22, undefined, 'triangle', .9, n * .14));
  }
}
function bit(x, y, vx, vy, color, r, life, ink) { if (V.bits.length < 220) V.bits.push({ x, y, vx, vy, color, r, life, ink, t: 0 }); }

// ---------- 每一帧 ----------
function frame(now) {
  if (!V.on) return; V.raf = requestAnimationFrame(frame); const slow = sending(), gap = slow ? 32 : V.mode === 1 ? 48 : 11;
  if (V.last && now - V.last < gap && !(V.dirty && !slow)) return; const real = V.last ? (now - V.last) / 1000 : 0; V.last = now; V.dirty = false;
  try {
    V.stop = !!pageDialog(); if (V.stop || document.hidden) { if (V.charging || V.keys.size) letGo(); } else tick(Math.min(.05, real), Math.min(.3, real));
    draw(); V.mode = V.stop ? 0 : lively(slow); if (!V.mode && !V.dirty) { cancelAnimationFrame(V.raf); V.raf = 0; }
  } catch (e) { broken(e); }
}
function broken(e) { console.error('小游戏出错，已关掉', e); store.save = null; keep(); close(); V = null; }   // 游戏坏了也不影响日报
// 2：有东西在动；1：轮到人想，只有纸片在飘，慢慢画；0：不动，不用画
function lively(slow) {
  const m = V.m, rest = V.bits.length || V.pops.length || V.shake > 0 || V.moving || V.pulse.some(x => x > 0) || V.kick.some(x => x > 0) || m.f.some((f, i) => V.show[i] !== f.hp);
  if (V.scr !== 'play') return V.moving ? 2 : 0;
  if (rest || V.look || V.banner || V.says.some(Boolean) || V.charging || V.keys.size || V.held.size) return 2;
  if (m.phase === 'over') return m.t < 1.4 || m.f.some(f => f.air) ? 2 : 0;
  if (!myTurn() || me().air) return 2;
  return !slow && performance.now() - V.at < 5000 ? 1 : 0;
}
function tick(dt, real) {
  V.clock += dt; const m = V.m;
  for (const s of V.scraps) { s.x += ((m ? m.wind : 1) * 17 + 4) * dt; s.y += 14 * dt; s.r += dt * 1.6; if (s.x > W + 40) s.x = -30; if (s.x < -40) s.x = W + 30; if (s.y > 700) s.y = -120; }
  if (!m) return;
  V.shake = Math.max(0, V.shake - dt * 3.2); V.look = Math.max(0, V.look - dt);
  for (const i of [0, 1]) { V.pulse[i] = Math.max(0, V.pulse[i] - dt * 2.6); V.kick[i] = Math.max(0, V.kick[i] - dt * 4); V.show[i] += (m.f[i].hp - V.show[i]) * Math.min(1, dt * 7); if (Math.abs(m.f[i].hp - V.show[i]) < .2) V.show[i] = m.f[i].hp; if (V.says[i] && (V.says[i].t += dt) > 1.7) V.says[i] = null; }
  for (const b of V.bits) { b.t += dt; b.vy += 420 * dt; b.vx += windA(m) * dt; b.x += b.vx * dt; b.y += b.vy * dt; if (b.ink && b.t > .08 && solid(m, b.x, b.y)) { stain(b); b.t = 99; } }
  V.bits = V.bits.filter(b => b.t < b.life && b.y < H + 40); for (const p of V.pops) p.t += dt; V.pops = V.pops.filter(p => p.t < (p.blob ? .42 : 1.25));
  if (V.banner && (V.banner.t += dt) > 1.5) V.banner = null;
  if (V.scr === 'play') {
    if (myTurn()) {
      const f = me(), dir = (V.keys.has('right') ? 1 : 0) - (V.keys.has('left') ? 1 : 0);
      if (dir && !V.charging) { V.steps = (V.steps || 0) + dt * 62; while (V.steps >= 1) { V.steps--; const x = f.x; walk(m, m.turn, dir); V.roll[f.i] += (f.x - x) / 12; } V.cam.dx = V.cam.dy = 0; }
      const ud = (V.keys.has('up') ? 1 : 0) - (V.keys.has('down') ? 1 : 0); if (ud && V.clock - V.since > .28 && !V.charging) { V.turnAcc = (V.turnAcc || 0) + dt * 42; while (V.turnAcc >= 1) { V.turnAcc--; aimBy(ud); } }
      if (V.charging) V.charge += real;   // 电脑慢、帧数少，力度也按真的时间走
    }
    if (V.freeze > 0) V.freeze -= dt; else if (!V.look) { V.acc += dt * SPEED; const x = m.f.map(f => f.x); while (V.acc >= STEP) { V.acc -= STEP; step(m); } if (m.bot === m.turn && m.phase === 'aim') V.roll[m.turn] += (m.f[m.turn].x - x[m.turn]) / 12; }
    const e = m.ev; m.ev = []; e.forEach(event); if (V.charging && m.phase !== 'aim') letGo();
  }
  camera(dt);
}
function camera(dt) {
  const m = V.m, c = V.cam, s = m.shots[0], f = m.f[m.turn], hot = V.pops.find(p => p.blob); let x, y;
  if (V.look > .55) { const o = m.f[1 - m.turn]; x = o.x; y = o.y; }   // 开局先看一眼对手在哪
  else if (s) { x = s.x + s.vx * .12; y = s.y; } else if (m.phase === 'settle' || m.phase === 'over') { x = hot ? hot.x : V.stay ? V.stay.x : f.x; y = hot ? hot.y : V.stay ? V.stay.y : f.y; } else { x = f.x + f.face * V.vw * .12; y = f.y; }
  if (hot) V.stay = { x: hot.x, y: hot.y }; else if (m.phase === 'aim') V.stay = null;
  const low = H - V.vh, tx = V.vw >= W ? (W - V.vw) / 2 : clamp(x - V.vw / 2 + c.dx, 0, W - V.vw), ty = Math.min(low, (s ? Math.min(low, y - V.vh * .22) : clamp(y - V.vh * .62, -200, low)) + c.dy);
  if (!s && m.phase === 'aim') { c.dx = clamp(c.dx, -W, W); c.dy = clamp(c.dy, -700, 700); }
  const k = V.jump ? 1 : 1 - Math.exp(-dt * (s ? 9 : 5)); V.jump = false; const gx = tx - c.x, gy = Math.max(ty, -1500) - c.y;
  V.moving = Math.abs(gx) > .4 || Math.abs(gy) > .4; c.x += V.moving ? gx * k : gx; c.y += V.moving ? gy * k : gy; if (k === 1) V.moving = false;
}
const toWorld = (px, py) => ({ x: px / V.s + V.cam.x, y: (py - V.top) / V.s + V.cam.y });
const toScreen = (x, y) => [(x - V.cam.x) * V.s, (y - V.cam.y) * V.s + V.top];

// ---------- 地面：一叠一叠的彩纸，炸开的坑边上沾着墨 ----------
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function paintLand() {
  const g = V.m.g, cv = canvas(W * TS, H * TS), c = cv.getContext('2d'); c.scale(TS, TS);
  const line = d => { c.beginPath(); c.moveTo(-10, H + 10); for (let i = 0; i < MW; i += 2) c.lineTo(i * 2, g.top[i] + d); c.lineTo(W + 10, g.top[MW - 1] + d); c.lineTo(W + 10, H + 10); c.closePath(); };
  let d = 0; for (const [h, col] of [[15, '#fff'], [20, '#f3a6b6'], [6, '#fff'], [26, YEL], [6, '#fff'], [34, '#7fc4d8'], [6, '#fff'], [58, '#c3ccd0'], [7, '#fff'], [70, '#8b979d'], [400, '#59646b']]) { c.fillStyle = col; line(d); c.fill(); d += h; }
  // 纸边：几条细线，看得出是一张张叠起来的
  c.lineWidth = 1; c.strokeStyle = 'rgba(31,34,38,.13)'; for (const n of [24, 30, 47, 54, 62, 82, 91, 100, 122, 134, 147, 160, 190, 206, 222, 262, 288, 316]) { c.beginPath(); for (let i = 0; i < MW; i += 3) c.lineTo(i * 2, g.top[i] + n); c.stroke(); }
  c.lineWidth = 3; c.strokeStyle = K; line(0); c.stroke();
  for (const [x, y, w, h] of g.slabs) { const n = 6; for (let i = 0; i < n; i++) { c.fillStyle = ['#fff', '#f3a6b6', '#fff', YEL, '#fff', '#7fc4d8'][i]; c.fillRect(x, y + h * i / n, w, h / n + .5); } c.strokeStyle = K; c.lineWidth = 3; c.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3); c.fillStyle = K; for (const q of [.2, .8]) c.fillRect(x + w * q - 5, y, 10, h); }
  for (const [x, y, R] of g.rolls) {
    c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, R, 0, 7); c.fill(); c.lineWidth = 5; c.strokeStyle = '#7fc4d8';
    for (let r = R - 8; r > 40; r -= 13) { c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); }
    c.fillStyle = YEL; c.beginPath(); c.arc(x, y, 34, 0, 7); c.fill(); c.strokeStyle = K; c.lineWidth = 3; c.stroke(); c.fillStyle = '#59646b'; c.beginPath(); c.arc(x, y, 20, 0, 7); c.fill(); c.stroke(); c.beginPath(); c.arc(x, y, R - 1.5, 0, 7); c.stroke();
  }
  V.land = cv; V.lc = c; V.rev++; for (const [x, y, R, i] of V.m.holes) cut({ x, y, R, i }); paintBack();
}
function cut({ x, y, R, i }) {
  const c = V.lc; if (!c) return; V.rev++; c.save(); c.globalCompositeOperation = 'source-atop'; c.lineWidth = R < 20 ? 5 : 11; c.strokeStyle = INK[i]; c.beginPath(); c.arc(x, y, R + (R < 20 ? 1 : 2), 0, 7); c.stroke();
  c.lineWidth = 2.5; c.strokeStyle = K; c.beginPath(); c.arc(x, y, R + 1, 0, 7); c.stroke(); c.globalCompositeOperation = 'destination-out'; c.beginPath(); c.arc(x, y, R, 0, 7); c.fill(); c.restore();
}
function stain(b) { const c = V.lc; V.rev++; c.save(); c.globalCompositeOperation = 'source-atop'; c.fillStyle = b.color; c.beginPath(); c.arc(b.x, b.y, b.r * 1.5, 0, 7); c.fill(); if (b.r > 4) c.fillRect(b.x - 1.5, b.y, 3, b.r * 4); c.restore(); }
// 远处：印刷车间，只有两种颜色加网点
function paintBack() {
  const cv = canvas(1900, 1000), c = cv.getContext('2d'), A = '#bcd4d8', B = '#abc7cc'; c.fillStyle = A;
  for (let y = 300, r = .6; y < 1000; y += 17, r = Math.min(4.4, r + .13)) for (let x = (y / 17 % 2) * 8.5; x < 1900; x += 17) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
  const printer = (x, y, s) => { c.save(); c.translate(x, y); c.scale(s, s); c.fillStyle = B; c.fillRect(0, 0, 520, 92); c.fillRect(24, 92, 24, 190); c.fillRect(472, 92, 24, 190); c.fillRect(0, 270, 80, 14); c.fillRect(440, 270, 80, 14); c.fillStyle = '#d9e8ea'; c.fillRect(24, 18, 330, 26); c.fillStyle = A; c.fillRect(90, 92, 340, 150); c.fillStyle = '#d9e8ea'; for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) c.fillRect(106 + i * 80, 104 + j * 66, 66, 52); c.fillStyle = B; c.beginPath(); c.arc(390, 31, 11, 0, 7); c.fill(); c.restore(); };
  const shelf = (x, y, n) => { c.fillStyle = B; c.fillRect(x, y - 190, 12, 400); c.fillRect(x + n * 82 + 8, y - 190, 12, 400); for (const q of [-100, 10, 120]) { c.fillRect(x, y + q, n * 82 + 20, 9); for (let i = 0; i < n; i++) { if ((i * 7 + q / 10) % 5 === 0) continue; const r = 24 + (i * 13 + q) % 13; c.beginPath(); c.arc(x + 52 + i * 82, y + q - r, r, 0, 7); c.fill(); c.fillStyle = '#d9e8ea'; c.beginPath(); c.arc(x + 52 + i * 82, y + q - r, r * .36, 0, 7); c.fill(); c.fillStyle = B; } } };
  shelf(90, 470, 4); printer(620, 330, 1.05); shelf(1330, 470, 5); c.strokeStyle = B; c.lineWidth = 3; for (const x of [560, 1240]) { c.beginPath(); c.arc(x, 170, 22, 0, 7); c.moveTo(x - 36, 170); c.lineTo(x + 36, 170); c.moveTo(x, 134); c.lineTo(x, 206); c.stroke(); }
  V.bg = cv;
}

// ---------- 画人：卷卷是一卷纸，掉血会变薄；墨墨是墨盒，掉血墨会变少 ----------
function fighter(c, f, o) {
  const T = V.clock, hit = V.pulse[f.i] || 0, kick = V.kick[f.i] || 0, hp = clamp(V.show[f.i], 0, 100), dead = f.hp <= 0, turn = o.turn, ch = o.charge || 0;
  c.save(); c.translate(f.x + (ch > 60 ? Math.sin(T * 70) * ch / 90 : 0), f.y + 2); if (dead) { c.translate(0, -8); c.rotate(f.face * -1.35); c.translate(0, 8); }
  c.scale(1.25, 1.25); const sq = 1 + Math.sin(T * 3 + f.i * 2) * .015 - hit * Math.sin(hit * 9) * .16; c.scale(1 / Math.sqrt(sq), sq); c.lineJoin = 'round'; c.lineCap = 'round';
  // 炮管
  c.save(); c.translate(0, -28); c.scale(f.face, 1); c.rotate(-rad(f.ang)); const L = 50 - kick * 13; c.fillStyle = YEL; c.fillRect(1.5, -5.5, L, 15); c.strokeStyle = K; c.lineWidth = 3; c.strokeRect(0, -7.5, L, 15); c.fillStyle = '#e09a1b'; c.fillRect(L * .62, -6, 3, 12); c.fillStyle = K; c.fillRect(L - 5, -9.5, 7, 19); c.restore();
  // 轮子
  for (const x of [-13, 13]) { c.save(); c.translate(x, -7); c.rotate(V.roll[f.i]); c.fillStyle = K; c.beginPath(); c.arc(0, 0, 8, 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, 3, 0, 7); c.fill(); c.fillRect(-1, -7, 2, 4); c.restore(); }
  c.strokeStyle = K; c.lineWidth = 3; let fy = -31;
  if (f.i === 0) {
    const R = 17 + hp * .075, w = V.m ? V.m.wind : 1, y = -8 - R; fy = y;
    c.save(); c.translate(-f.face * R * .5, y - R * .85); const wv = q => Math.sin(T * 5 + q) * 3; c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(w * 3 - f.face * 8, -9 + wv(0), w * 5 - f.face * 17, -3 + wv(1)); c.lineTo(w * 5 - f.face * 18, 6 + wv(1)); c.quadraticCurveTo(w * 3 - f.face * 8, 1 + wv(0), -f.face * 6, 7); c.closePath(); c.fillStyle = '#fff'; c.fill(); c.stroke(); c.restore();
    c.fillStyle = INK[0]; c.beginPath(); c.arc(2, y + 2, R, 0, 7); c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 2; for (let r = R - 3.5; r > 14.5; r -= 4) { c.beginPath(); c.arc(1.5, y + 1.5, r, T * .3, T * .3 + 5.6); c.stroke(); }
    c.strokeStyle = K; c.lineWidth = 3; c.beginPath(); c.arc(0, y, R, 0, 7); c.stroke(); c.fillStyle = '#fff'; c.beginPath(); c.arc(0, y, 14.5, 0, 7); c.fill(); c.lineWidth = 2; c.stroke();
  } else {
    const box = () => { c.beginPath(); c.moveTo(-19, -10); c.lineTo(-19, -46); c.quadraticCurveTo(-19, -51, -14, -51); c.lineTo(14, -51); c.quadraticCurveTo(19, -51, 19, -46); c.lineTo(19, -10); c.closePath(); };
    c.fillStyle = K; c.fillRect(-9, -60, 18, 10); c.fillStyle = YEL; c.fillRect(-6, -57, 12, 5);
    c.save(); c.translate(2, 2); box(); c.fillStyle = '#fff'; c.fill(); c.clip(); const top = -12 - 38 * hp / 100; c.fillStyle = INK[1]; c.beginPath(); c.moveTo(-22, 0); for (let x = -22; x <= 22; x += 4) c.lineTo(x, top + Math.sin(T * 4 + x / 6) * (1.2 + hit * 4)); c.lineTo(22, 0); c.fill(); c.restore();
    c.fillStyle = '#fff'; c.beginPath(); c.ellipse(0, -31, 14.5, 12.5, 0, 0, 7); c.fill(); c.lineWidth = 2; c.stroke(); c.lineWidth = 3; box(); c.stroke();
  }
  // 脸：眼睛盯着炮弹
  const E = 5.6, shot = V.m && V.m.shots[0]; let ex = f.face * 1.6, ey = -.6; if (shot) { const a = Math.atan2(shot.y - f.y + 30, shot.x - f.x); ex = Math.cos(a) * 2; ey = Math.sin(a) * 2; } else if (turn) { ex = Math.cos(rad(f.ang)) * f.face * 2; ey = -Math.sin(rad(f.ang)) * 2; }
  c.lineWidth = 2; c.strokeStyle = c.fillStyle = K; const blink = (T + f.i * 1.7) % 3.7 < .11;
  for (const s of [-1, 1]) {
    c.beginPath();
    if (dead) { c.moveTo(s * E - 2.5, fy - 5); c.lineTo(s * E + 2.5, fy); c.moveTo(s * E + 2.5, fy - 5); c.lineTo(s * E - 2.5, fy); c.stroke(); }
    else if (hit > .1) { c.moveTo(s * (E + 2.6), fy - 5); c.lineTo(s * (E - 2), fy - 2.5); c.lineTo(s * (E + 2.6), fy); c.stroke(); }
    else if (o.win) { c.arc(s * E, fy - 1, 2.8, Math.PI, 0); c.stroke(); }
    else if (blink) { c.moveTo(s * E - 2.6, fy - 2.5); c.lineTo(s * E + 2.6, fy - 2.5); c.stroke(); }
    else { c.ellipse(s * E + ex, fy - 2.5 + ey, 2.3, ch > 5 ? 1.7 : 3.1, 0, 0, 7); c.fill(); if (ch > 5) { c.beginPath(); c.moveTo(s * (E + 3.5), fy - 7.5); c.lineTo(s * (E - 3), fy - 5.4); c.stroke(); } }
  }
  c.beginPath(); if (dead) { c.moveTo(-3, fy + 6); c.lineTo(3, fy + 6); } else if (hit > .1) c.ellipse(0, fy + 5.5, 2.6, 3.4, 0, 0, 7); else if (o.win) c.arc(0, fy + 3, 4.6, 0, Math.PI); else if (ch > 5) { c.moveTo(-4, fy + 5.5); c.lineTo(-1.4, fy + 4); c.lineTo(1.4, fy + 5.5); c.lineTo(4, fy + 4); } else c.arc(0, fy + 2.6, 3.2, .25, Math.PI - .25); c.stroke();
  c.restore();
}
function shot(c, s) {
  const a = Math.atan2(s.vy, s.vx); c.save(); c.translate(s.x, s.y); c.strokeStyle = K; c.lineWidth = 2.5; c.lineJoin = 'round'; c.fillStyle = INK[s.i];
  if (s.k === 'big') { c.rotate(s.t * 6); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(-14, -13); c.lineTo(14, -13); c.lineTo(10, 14); c.lineTo(-10, 14); c.closePath(); c.fill(); c.stroke(); c.fillStyle = INK[s.i]; c.beginPath(); c.ellipse(0, -13, 14, 5, 0, 0, 7); c.fill(); c.stroke(); c.fillRect(-11, -3, 22, 8); }
  else if (s.k === 'drill') { c.rotate(a); c.fillStyle = '#c3ccd0'; c.beginPath(); c.moveTo(17, 0); c.lineTo(-3, -8); c.lineTo(-3, 8); c.closePath(); c.fill(); c.stroke(); const o = s.t * 40 % 6; c.beginPath(); c.moveTo(2 + o, -5 + o * .35); c.lineTo(5 + o, 5 - o * .5); c.stroke(); c.fillStyle = INK[s.i]; c.fillRect(-13, -8, 11, 16); c.strokeRect(-13, -8, 11, 16); }
  else { const q = s.k === 'tri' ? .68 : 1; c.rotate(a); c.scale(q, q); c.beginPath(); c.moveTo(-19, 0); c.quadraticCurveTo(-5, -10, 3, -9); c.arc(3, 0, 9, -Math.PI / 2, Math.PI / 2); c.quadraticCurveTo(-5, 10, -19, 0); c.fill(); c.stroke(); c.fillStyle = '#fff'; c.beginPath(); c.arc(6, -3, 2.4, 0, 7); c.fill(); }
  c.restore();
}
function icon(c, k, x, y, col) {
  c.save(); c.translate(x, y); c.lineWidth = 2; c.strokeStyle = K; c.fillStyle = col; c.lineJoin = 'round'; const drop = (dx, dy, q) => { c.beginPath(); c.moveTo(dx, dy - 11 * q); c.quadraticCurveTo(dx + 8 * q, dy - 1 * q, dx + 7 * q, dy + 3 * q); c.arc(dx, dy + 3 * q, 7 * q, 0, Math.PI); c.quadraticCurveTo(dx - 8 * q, dy - 1 * q, dx, dy - 11 * q); c.fill(); c.stroke(); };
  if (k === 'ink') drop(0, 0, 1); else if (k === 'tri') { drop(-8, 2, .62); drop(0, -3, .62); drop(8, 2, .62); }
  else if (k === 'big') { c.beginPath(); c.moveTo(-10, -7); c.lineTo(10, -7); c.lineTo(7, 10); c.lineTo(-7, 10); c.closePath(); c.fill(); c.stroke(); c.beginPath(); c.arc(0, -7, 9, Math.PI, 0); c.stroke(); }
  else if (k === 'drill') { c.fillRect(-5, -11, 10, 8); c.strokeRect(-5, -11, 10, 8); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(-6, -3); c.lineTo(6, -3); c.lineTo(0, 11); c.closePath(); c.fill(); c.stroke(); c.beginPath(); c.moveTo(-3, 3); c.lineTo(3, .5); c.stroke(); }
  else { c.fillStyle = YEL; c.beginPath(); c.arc(0, 0, 10, 0, 7); c.fill(); c.stroke(); c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, 4.5, 0, 7); c.fill(); c.stroke(); c.beginPath(); c.moveTo(3, 10); c.lineTo(12, 10); c.stroke(); }
  c.restore();
}
const text = (c, t, x, y, size, col = K, al = 'left', bold = true, max) => { c.font = `${bold ? '700 ' : ''}${size}px ${FONT}`; c.textAlign = al; c.textBaseline = 'middle'; c.fillStyle = col; if (max && c.measureText(t).width > max) { while (t.length > 2 && c.measureText(t + '…').width > max) t = t.slice(0, -1); t += '…'; } c.fillText(t, x, y); };
const outlined = (c, t, x, y, size, col, al = 'center') => { c.font = `700 ${size}px ${FONT}`; c.textAlign = al; c.textBaseline = 'middle'; c.lineWidth = size / 4.5; c.strokeStyle = '#fff'; c.lineJoin = 'round'; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); };

// 不动的底：天、车间、地面。镜头和地面都没变就存成一张，直接贴，不用每帧重画
function ground(c, ox, oy, bx, by) {
  const z = V.P * V.s, w = V.cv.width, h = V.cv.height; c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#cfe2e4'; c.fillRect(0, 0, w, h);
  c.setTransform(z, 0, 0, z, ox, oy); if (V.bg) c.drawImage(V.bg, -150 + bx * .55, -90 + by * .55); c.drawImage(V.land, 0, 0, W, H); if (V.scr !== 'play') { c.fillStyle = '#59646b'; c.fillRect(-900, H - 1, W + 1800, 900); }
}
function draw() {
  const c = V.c, m = V.m; V.ui = [];
  if (!m) { V.m = newMatch({ seed: 20261 }); V.demo = true; paintLand(); V.m.ev = []; V.jump = true; camera(0); return draw(); }
  const calm = V.calm ??= !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches), q = calm ? 0 : V.shake * V.shake * 7 * V.P, P = V.P, z = P * V.s, top = Math.round(V.top * P);
  const ox = Math.round(-V.cam.x * z + Math.sin(V.clock * 91) * q), oy = Math.round(-V.cam.y * z + Math.cos(V.clock * 77) * q), is = [ox, oy, V.rev, V.scr === 'play', V.is].join();
  c.save(); c.setTransform(P, 0, 0, P, 0, 0); c.beginPath(); c.rect(0, V.top, V.W, V.H - V.top - (V.scr === 'play' ? V.bot : 0)); c.clip();
  if (is !== V.view) { V.view = is; V.same = false; ground(c, ox, top + oy, -ox / z, -oy / z); }
  else {
    if (!V.same) { const l = V.layer || (V.layer = canvas(1, 1)), h = V.cv.height - top; if (l.width !== V.cv.width || l.height !== h) { l.width = V.cv.width; l.height = h; } ground(l.getContext('2d', { alpha: false }), ox, oy, -ox / z, -oy / z); V.same = true; }
    c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(V.layer, 0, top);
  }
  c.setTransform(z, 0, 0, z, ox, top + oy);
  for (const s of V.scraps) { c.save(); c.translate(s.x, s.y); c.rotate(s.r); c.scale(1, Math.cos(s.r * 1.7)); c.fillStyle = s.c; c.fillRect(-s.s / 2, -s.s / 2, s.s, s.s * .8); c.restore(); }
  if (myTurn()) {
    const f = me(), o = gun(f), a = rad(f.ang);
    if (f.trace && f.trace.length > 4) { c.fillStyle = INK[f.i]; c.globalAlpha = .38; for (let i = 2; i < f.trace.length; i += 4) { c.beginPath(); c.arc(f.trace[i], f.trace[i + 1], 2.6, 0, 7); c.fill(); } c.globalAlpha = 1; }   // 上一炮怎么飞的
    if (f.kind !== 'tape') { c.fillStyle = K; for (let i = 0; i < 6; i++) { const d = 78 + i * 15; c.beginPath(); c.arc(o.x + Math.cos(a) * f.face * d, o.y - Math.sin(a) * d, 3.2 - i * .35, 0, 7); c.fill(); } }
    const y = f.y - 104 + Math.sin(V.clock * 5) * 4; c.fillStyle = INK[f.i]; c.strokeStyle = K; c.lineWidth = 2.5; c.beginPath(); c.moveTo(f.x - 9, y - 9); c.lineTo(f.x + 9, y - 9); c.lineTo(f.x, y + 4); c.closePath(); c.fill(); c.stroke();
  }
  for (const f of m.f) if (f.y < H + 60) fighter(c, f, { turn: m.turn === f.i && m.phase === 'aim', charge: m.turn === f.i ? V.charging ? gauge(V.charge) : m.phase === 'aim' && m.bot === f.i ? m.pow : 0 : 0, win: m.phase === 'over' && m.winner === f.i });
  for (const s of m.shots) shot(c, s);
  for (const b of V.bits) { c.fillStyle = b.color; c.beginPath(); c.arc(b.x, b.y, b.r, 0, 7); c.fill(); }
  for (const p of V.pops) if (p.blob) {   // 墨炸开的样子
    const g = 1 - (1 - Math.min(1, p.t / .16)) ** 3, fade = clamp((p.t - .2) / .22, 0, 1), r = seeded(p.x * 31 + p.y | 0), pts = []; for (let i = 0; i < 20; i++) { const R = p.R * g * (i % 2 ? .66 + r() * .26 : .98 + r() * .55), a = i / 20 * 6.2832; pts.push([p.x + Math.cos(a) * R, p.y + Math.sin(a) * R]); }
    const mid = i => { const a = pts[i % 20], b = pts[(i + 1) % 20]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
    c.beginPath(); c.moveTo(...mid(0)); for (let i = 1; i <= 20; i++) c.quadraticCurveTo(...pts[i % 20], ...mid(i)); c.moveTo(p.x + p.R * 1.3 * fade, p.y); c.arc(p.x, p.y, p.R * 1.3 * fade, 0, 6.2832, true); c.fillStyle = INK[p.i]; c.strokeStyle = K; c.lineWidth = 3; c.fill('evenodd'); if (fade < .1) c.stroke();
  }
  for (const [i, s] of V.says.entries()) if (s && s.t > 0 && m.f[i].hp > 0) bubble(c, m.f[i], s);
  for (const p of V.pops) if (p.text) { c.globalAlpha = clamp((1.25 - p.t) * 4, 0, 1); outlined(c, p.text, p.x, p.y - 34 * (1 - (1 - Math.min(1, p.t * 1.6)) ** 2), p.size / Math.min(1, Math.max(.7, V.s)), p.color); c.globalAlpha = 1; }
  c.restore(); c.setTransform(P, 0, 0, P, 0, 0);
  if (V.scr === 'play') {
    // 看不见的：对手在哪边、炮弹飞多高
    const o = m.f[1 - m.turn], [ox, oy] = toScreen(o.x, o.y - 30); if (m.phase === 'aim' && o.hp > 0 && (ox < 0 || ox > V.W)) { const l = ox < 0, y = clamp(oy, V.top + 40, V.H - V.bot - 40); tag(c, l ? 10 : V.W - 10, y, l ? `← ${who(o.i)}` : `${who(o.i)} →`, l ? 'left' : 'right', PALE[o.i]); }
    const s = m.shots[0]; if (s) { const [sx, sy] = toScreen(s.x, s.y); if (sy < V.top + 4) tag(c, clamp(sx, 50, V.W - 50), V.top + 22, '↑ 还在天上', 'center', '#fff'); }
  }
  // 上下两排：没变就留着上一帧的
  const cover = V.scr !== 'play' || m.phase === 'over', now = JSON.stringify([V.is, V.scr, V.stop, store.snd, m.turn, m.phase, m.wind, m.bot, m.f.map(f => [f.hp, f.ang, f.kind, f.legs, f.left, f.last]), V.show.map(x => x.toFixed(2)), V.charging && gauge(V.charge).toFixed(2), m.pow, V.over && V.over.id, [...V.held.values()].map(h => h.u && h.u.id), [...V.keys], V.touch]);
  if (cover || now !== V.barsAre) { bars(c, m); V.barsUi = V.ui.slice(); V.barsAre = cover ? '' : now; } else V.ui = V.barsUi.slice();
  if (V.banner && V.scr === 'play' && m.phase === 'aim') { const b = V.banner, k = Math.min(1, b.t * 6) * clamp((1.5 - b.t) * 5, 0, 1); c.globalAlpha = k; const w = 190, x = V.W / 2 - w / 2, y = V.top + (V.low ? 8 : 24) - (1 - k) * 6; slab(c, x, y, w, 42, PALE[b.i]); text(c, b.text, V.W / 2, y + 22, 20, K, 'center'); c.globalAlpha = 1; }
  if (V.scr === 'menu') menu(c); else if (m.phase === 'over' && m.t > 1.2) over(c);
  if (V.note) note(c); if (V.stop) { slab(c, V.W / 2 - 90, V.H / 2 - 22, 180, 44, YEL); text(c, '先停着', V.W / 2, V.H / 2, 19, K, 'center'); }
}
function bubble(c, f, s) {
  const k = Math.min(1, s.t * 9), z = 1 / Math.min(1, Math.max(.7, V.s)); c.save(); c.translate(f.x, f.y - 98); c.scale(k * z, k * z); c.font = `700 17px ${FONT}`; const w = c.measureText(s.text).width + 22;
  c.beginPath(); c.moveTo(-w / 2, -32); c.lineTo(w / 2, -32); c.lineTo(w / 2, -4); c.lineTo(8, -4); c.lineTo(0, 7); c.lineTo(-4, -4); c.lineTo(-w / 2, -4); c.closePath(); c.fillStyle = '#fff'; c.fill(); c.strokeStyle = K; c.lineWidth = 2.5; c.lineJoin = 'round'; c.stroke(); text(c, s.text, 0, -17.5, 17, K, 'center'); c.restore();
}
function slab(c, x, y, w, h, col) { c.fillStyle = col; c.fillRect(x, y, w, h); c.strokeStyle = K; c.lineWidth = 2; c.strokeRect(x + 1, y + 1, w - 2, h - 2); }
function tag(c, x, y, t, al, col) { c.font = `700 14px ${FONT}`; const w = c.measureText(t).width + 18, l = al === 'left' ? x : al === 'right' ? x - w : x - w / 2; slab(c, l, y - 14, w, 28, col); text(c, t, l + w / 2, y + 1, 14, K, 'center'); }
// 一个按钮：画出来，同时记下它在哪，按下去就找得到
function button(c, id, x, y, w, h, label, o = {}) {
  const u = { id, x, y, w, h, ...o }; V.ui.push(u); const hot = [...V.held.values()].some(p => p.u && p.u.id === id) || o.hold && V.keys.has(o.hold) || o.hold === 'fire' && V.charging, hov = V.over && V.over.id === id && !V.touch;
  c.save(); if (o.off) c.globalAlpha = .38; if (hot && !o.off) { x += 1; y += 2; } slab(c, x, y, w, h, o.col ? o.col : hot || hov ? '#e6eef0' : '#fff'); if (!hot && !o.off && !o.flat) { c.fillStyle = K; c.fillRect(x + 3, y + h, w - 1, 3); }
  if (label) text(c, label, x + w / 2, y + h / 2 + 1, o.size || 15, o.ink || K, 'center', true, w - 8); if (o.art) o.art(x, y); c.restore(); return u;
}
function health(c, i, x, y, w, h) {
  const m = V.m, f = m.f[i], on = m.turn === i && m.phase === 'aim' && V.scr === 'play', name = who(i);
  text(c, name, i ? x + w : x, y + 7, 15, on ? INK[i] : K, i ? 'right' : 'left', true, w - 44); text(c, String(f.hp), i ? x : x + w, y + 7, 15, K, i ? 'left' : 'right');
  const by = y + 18, bh = h - 18, p = clamp(V.show[i], 0, 100) / 100 * (w - 4); c.fillStyle = '#e4e9eb'; c.fillRect(x, by, w, bh); c.fillStyle = INK[i]; c.fillRect(i ? x + w - 2 - p : x + 2, by + 2, p, bh - 4); c.strokeStyle = K; c.lineWidth = 2; c.strokeRect(x + 1, by + 1, w - 2, bh - 2);
}
function wind(c, x, y) {   // 箭头越多风越大
  const n = V.m.wind, k = Math.abs(n); text(c, n ? `风 ${k}` : '没风', x - 4, y, 16, K, 'right'); for (let i = 0; i < 5; i++) { const ax = x + 8 + i * 13, on = n > 0 ? i < k : i >= 5 - k; c.beginPath(); if (n >= 0) { c.moveTo(ax, y - 7); c.lineTo(ax + 9, y); c.lineTo(ax, y + 7); } else { c.moveTo(ax + 9, y - 7); c.lineTo(ax, y); c.lineTo(ax + 9, y + 7); } c.closePath(); c.fillStyle = on ? K : '#d5dcdf'; c.fill(); }
}
function bars(c, m) {
  const w = V.W, h = V.H, T = V.top, B = V.bot, f = V.scr === 'play' && m.bot >= 0 ? m.f[1 - m.bot] : m.f[m.turn], can = myTurn();
  c.fillStyle = '#fff'; c.fillRect(0, 0, w, T); c.fillStyle = K; c.fillRect(0, T - 2, w, 2); if (V.scr === 'play') { c.fillRect(0, h - B, w, 2); c.fillStyle = '#fff'; c.fillRect(0, h - B + 2, w, B); }
  const bh = V.wide ? T - 20 : 32, by = V.wide ? 8 : 6, ew = V.wide ? 96 : 74; let rx = w - 10;
  button(c, 'close', rx -= ew, by, ew, bh, V.wide ? '关掉 Esc' : '关掉', { tap: close, col: K, ink: '#fff', size: 14 }); rx -= 8;
  button(c, 'snd', rx -= 64, by, 64, bh, store.snd ? '声音开' : '声音关', { tap: () => { store.snd = !store.snd; keep(); if (store.snd) beep(520, .1, 780); }, size: 14 }); rx -= 8;
  if (V.scr === 'play') button(c, 'menu', rx -= 56, by, 56, bh, '菜单', { tap: toMenu, size: 14 });
  if (V.scr !== 'play') { text(c, '卷筒炮', 14, V.wide ? T / 2 : 22, 20); if (V.wide) { text(c, '日报照常在后面跑，按 Esc 马上回去', 96, T / 2 + 1, 14, '#5b666d', 'left', false, rx - 110); } else text(c, '日报照常在后面跑，点「关掉」马上回去', 14, 63, 14, '#5b666d', 'left', false, w - 28); return; }
  if (V.wide) { const left = 14, room = rx - 14 - left, hw = Math.min(300, (room - 170) / 2), hy = V.low ? 3 : 7, hh = T - hy * 2 - 2; health(c, 0, left, hy, hw, hh); wind(c, left + hw + 72, T / 2 - 1); health(c, 1, left + hw + 170, hy, hw, hh); }
  else { wind(c, 62, 23); const hw = (w - 44) / 2; health(c, 0, 14, 46, hw, 36); health(c, 1, w - 14 - hw, 46, hw, 36); }
  // 下面一排
  const guns = (x, y, bw, hh) => ORDER.forEach((k, i) => { const n = f.left[k], d = KINDS[k], small = hh < 46 || bw < 66;
    button(c, 'k' + k, x + i * (bw + 6), y, bw, hh, '', { off: !can || !n, tap: () => pick(k), col: f.kind === k && n ? PALE[f.i] : '', art: (X, Y) => { icon(c, k, X + bw / 2 - (n > 90 ? 0 : 9), Y + (small && hh < 46 ? hh / 2 : hh * .36), INK[f.i]); if (n <= 90) text(c, '×' + n, X + bw / 2 + 5, Y + (small && hh < 46 ? hh / 2 : hh * .36), 13); if (!(small && hh < 46)) text(c, d.name, X + bw / 2, Y + hh - 12, 13, K, 'center', true, bw - 4); if (V.wide && !V.touch && hh >= 46) text(c, i + 1, X + 6, Y + 11, 11, '#7b878d'); } }); });
  const heal = f.kind === 'tape', fire = (x, y, fw, hh) => button(c, 'fire', x, y, fw, hh, heal ? '贴胶带 +30' : V.charging ? '松手开炮' : fw > 105 ? '按住蓄力' : '开炮', { hold: 'fire', off: !can, col: YEL, size: 17 });
  const legs = (x, y, bw, hh) => { button(c, 'l', x, y, bw, hh, '◀', { hold: 'left', off: !can || V.charging }); button(c, 'r', x + bw + 6, y, bw, hh, '▶', { hold: 'right', off: !can || V.charging }); c.fillStyle = '#d5dcdf'; c.fillRect(x, y + hh + 5, bw * 2 + 6, 4); c.fillStyle = K; c.fillRect(x, y + hh + 5, (bw * 2 + 6) * clamp(f.legs / 220, 0, 1), 4); };
  const angle = (x, y, bw, hh) => { button(c, 'dn', x, y, bw, hh, '▼', { hold: 'down', off: !can || V.charging }); text(c, Math.round(f.ang) + '°', x + bw + 29, y + hh / 2 + 1, 19, K, 'center'); button(c, 'up', x + bw + 58, y, bw, hh, '▲', { hold: 'up', off: !can || V.charging }); };
  const power = (x, y, pw, hh) => {
    const p = V.charging ? gauge(V.charge) : m.phase === 'aim' && m.bot === m.turn ? m.pow : 0, col = INK[m.turn]; c.fillStyle = '#e4e9eb'; c.fillRect(x, y, pw, hh); c.fillStyle = col; c.fillRect(x, y, pw * p / 100, hh); c.fillStyle = 'rgba(31,34,38,.3)'; for (let i = 1; i < 10; i++) c.fillRect(x + pw * i / 10 - .5, y + (i === 5 ? 0 : hh * .55), 1, hh); c.fillStyle = '#fff'; c.fillRect(x - 1, y + hh, pw + 2, hh); c.strokeStyle = K; c.lineWidth = 2; c.strokeRect(x + 1, y + 1, pw - 2, hh - 2);
    if (f.last) { const lx = x + pw * f.last.pow / 100; c.fillStyle = K; c.beginPath(); c.moveTo(lx, y + hh - 9); c.lineTo(lx - 7, y + hh + 4); c.lineTo(lx + 7, y + hh + 4); c.closePath(); c.fill(); }
    if (hh > 20) { if (V.charging || p) outlined(c, String(Math.round(p)), x + pw / 2, y + hh / 2, 17, K); else text(c, '力度', x + 8, y + hh / 2 + 1, 13, '#5b666d'); }
    if (hh > 20) text(c, f.last ? `上一炮 ${Math.round(f.last.ang)}°，力度 ${Math.round(f.last.pow)}` : pw > 200 ? '力度到顶会往回走，松开就打' : '松开就打', x + pw / 2, y + hh + 15, 13, '#5b666d', 'center', false, pw);
  };
  if (V.wide) {
    const y = h - B + (V.low ? 8 : 11), hh = B - (V.low ? 20 : 25), sm = w < 1000, gw = sm ? 60 : 78, bw = sm ? 38 : 44; guns(12, y, gw, hh); let x = 12 + 5 * (gw + 6) + 8; legs(x, y, bw, hh - (V.low ? 4 : 4)); x += bw * 2 + 6 + 14; angle(x, y, bw, hh - 4); x += bw * 2 + 58 + 14; const fw = sm ? 92 : 132; fire(w - 12 - fw, y, fw, hh); power(x, y + 2, w - 12 - fw - 14 - x, hh > 40 ? hh - 26 : hh - 14);
  } else { const y = h - B + 8, gw = (w - 20 - 24) / 5; power(10, y, w - 20, 20); guns(10, y + 30, gw, 50); const y2 = y + 90, bw = Math.min(46, (w - 20 - 58 - 6 - 90 - 20) / 4), hh = 50; legs(10, y2, bw, hh); angle(10 + bw * 2 + 16, y2, bw, hh); const fx = 10 + bw * 4 + 16 + 58 + 10; fire(fx, y2, w - 10 - fx, hh + 9); }
}
function panel(c, w, h, title) { w = Math.min(w, V.W - 20); const top = V.top + 6, room = V.H - V.top - 12, x = (V.W - w) / 2, y = top + Math.max(0, (room - h) / 2); c.fillStyle = 'rgba(31,34,38,.28)'; c.fillRect(0, V.top, V.W, V.H - V.top); V.ui = V.ui.filter(u => ['close', 'snd'].includes(u.id)); slab(c, x, y, w, h, '#fff'); c.fillStyle = INK[0]; c.fillRect(x + 2, y + 2, (w - 4) / 3, 7); c.fillStyle = INK[1]; c.fillRect(x + 2 + (w - 4) / 3, y + 2, (w - 4) / 3, 7); c.fillStyle = YEL; c.fillRect(x + 2 + (w - 4) * 2 / 3, y + 2, (w - 4) / 3, 7); if (title) text(c, title, x + w / 2, y + (V.low ? 32 : 46), V.low ? 22 : 30, K, 'center'); return [x + 18, y, w - 36]; }
function menu(c) {
  const going = !V.demo && V.m.phase !== 'over', saved = !going && store.save, more = going || saved, L = V.low, g = L ? 40 : 52, h = (L ? 52 : 82) + (more ? g : 0) + g + (L ? 24 : 36) + g + (L ? 8 : 70); let [x, y, w] = panel(c, 460, h, '卷筒炮'); y += L ? 50 : 78; const bh = L ? 32 : 42;
  if (more) { button(c, 'go', x, y, w, bh, '接着打这一局', { main: true, col: YEL, size: 17, tap: () => { if (going) { V.scr = 'play'; return; } try { const s = store.save; V.demo = false; play(unpack(s), s.level); } catch { store.save = null; keep(); } } }); y += g; }
  const bw = (w - 16) / 3; LEVELS.forEach((l, i) => { button(c, 'lv' + i, x + i * (bw + 8), y, bw, bh, l.name, { main: !more && i === 0, size: 17, tap: () => { V.demo = false; start(1, i); } }); const [a, b] = store.rec[i]; text(c, a + b ? `赢 ${a}，输 ${b}` : ['跟电脑打，好打', '有点准', '很准'][i], x + i * (bw + 8) + bw / 2, y + bh + (L ? 11 : 17), 13, '#5b666d', 'center', false, bw); }); y += g + (L ? 18 : 30);
  button(c, 'two', x, y, w, bh, '两个人打，轮流用这台电脑', { size: 17, tap: () => { V.demo = false; start(-1, 0); } }); y += g + 6; if (L) return;
  const tip = V.touch || !V.wide ? ['按住「按住蓄力」，松手就打出去', '点一下地图瞄准，划一下看别处'] : ['← → 走路，↑ ↓ 调角度，按住空格蓄力，松开开炮', '用鼠标也行：指着方向，按住左键，松开开炮']; tip.forEach((t, i) => text(c, t, x + w / 2, y + 10 + i * 24, 14, '#5b666d', 'center', false, w));
}
function over(c) {
  const m = V.m, bot = m.bot >= 0, won = m.winner, L = V.low, t = won < 0 ? '一起没墨了，平手' : bot ? won === m.bot ? `${LEVELS[m.level].name}赢了` : '你赢了！' : `${NAME[won]}赢了！`; let [x, y, w] = panel(c, 420, L ? 150 : 204, t);
  const f = bot ? [m.f[1 - m.bot]] : m.f; f.forEach((p, i) => text(c, `${bot ? '你' : NAME[p.i]}打了 ${p.shots} 炮，中了 ${p.hits} 炮`, x + w / 2, y + (L ? 58 : 84) + i * 22 - (f.length > 1 ? 9 : 0), 15, '#5b666d', 'center', false, w)); y += L ? 92 : 128; const bw = (w - 10) / 2;
  button(c, 'again', x, y, bw, L ? 40 : 48, '再来一局', { main: true, col: YEL, size: 17, tap: () => start(m.bot, m.level) }); button(c, 'other', x + bw + 10, y, bw, L ? 40 : 48, '换个打法', { size: 17, tap: toMenu });
}
function note(c) {
  const w = Math.min(V.W - 20, 760), x = (V.W - w) / 2, y = V.top + 8, h = V.wide ? 44 : 76; slab(c, x, y, w, h, YEL); const bw = 78; text(c, '网页有提醒：' + V.note, x + 12, y + 22, 15, K, 'left', true, V.wide ? w - bw * 2 - 40 : w - 24);
  const by = V.wide ? y + 6 : y + 38; button(c, 'back', x + w - bw * 2 - 14, by, bw, 32, '回去看', { tap: close, size: 14, flat: true }); button(c, 'ok', x + w - bw - 6, by, bw, 32, '知道了', { tap: () => { V.note = ''; }, size: 14, flat: true });
}

window.MishuGame = { open, close, _core: Core, get _view() { return V; } };
})();
