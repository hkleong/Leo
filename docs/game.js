'use strict';
// ===== 小镇冒险：走动 + 攻击 + 敌人 =====
// 地图：img 为底图，walk 为可行走遮罩（白=可走，每像素对应底图 cell×cell 像素），
// scale 为底图在世界中的放大倍数（让人物与房屋比例合适）。坐标都以底图像素写，乘 scale 为世界坐标。
// enemy 为怪物可走遮罩（只在森林），spawnMinY 以下（底图像素）才刷怪。
const LANTERN = 'assets/lantern_v2/';
const MAPS = {
  lantern: { tiles: Array.from({ length: 15 }, (_, i) => ({
      src: LANTERN + 'tile-' + String(i + 1).padStart(2, '0') + '.webp',
      x: (i % 3) * 1280, y: Math.floor(i / 3) * 720,
    })), walk: LANTERN + 'walk.png', enemy: LANTERN + 'enemy.png',
    w: 3840, h: 3600, cell: 4, scale: 1.2, start: [1920, 1380], dummies: [], spawnMinY: 2335,
    canopy: { img: LANTERN + 'forest-canopy.webp', x: 640, y: 2160 },
    cityRect: [200, 203, 3640, 1996], occluders: [] },

  world: { img: 'assets/world.webp', walk: 'assets/world_walk.png', enemy: 'assets/world_enemy.png',
    w: 2560, h: 2880, scale: 1.2, cell: 4, start: [1280, 1000],
    dummies: [[1180, 1000], [1380, 1000]], spawnMinY: 1450,
    canopy: { img: 'assets/world_canopy.webp', y: 0 }, // 城外与南边森林的树冠：始终画在角色之上
    props: { img: 'assets/world_props.webp', json: 'assets/world_props.json' }, // 城内树木：按底边与角色前后排序
    occluders: [] }, // 城门遮挡改由 world_props（结构层抠出的城门）负责
  city: { img: 'assets/city.webp', walk: 'assets/city_walk.png', w: 1536, h: 1024, scale: 2, cell: 4,
    start: [768, 640], dummies: [[700, 640], [840, 640]],
    // 前景遮挡：[x0, y0, x1, y1, 基线y]。脚底在基线以北的角色会被这块底图盖住（穿过城门时被门楼挡住）
    occluders: [[690, 28, 850, 100, 130], [690, 812, 850, 880, 910], [48, 410, 140, 500, 560], [1396, 410, 1490, 500, 560]] },
  town: { img: 'assets/town.webp', walk: 'assets/town_walk.png', w: 1672, h: 941, scale: 1, cell: 4,
    start: [835, 470], dummies: [[835, 300], [385, 700]], occluders: [] },
};
const MAP = MAPS[{ '#town': 'town', '#city': 'city', '#legacy': 'world' }[location.hash] || 'lantern'];
const MAP_W = MAP.w * MAP.scale, MAP_H = MAP.h * MAP.scale;
const WCELL = MAP.cell * MAP.scale; // 遮罩一格在世界里的边长
let walkGrid = null, gridW = 0, gridH = 0, walkCells = [];
let enemyGrid = null, spawnCells = []; // 怪物可走格子 / 刷怪格子
const CELL = 160;                 // 精灵表单元格尺寸
const FOOT_X = 80, FOOT_Y = 148;  // 单元格内脚底锚点
const SPRITE_SCALE = 0.45;        // 角色在地图上的缩放
const ROW = { down: 0, right: 1, left: 1, up: 2 };
const HEADINGS8 = ['right', 'downRight', 'down', 'downLeft', 'left', 'upLeft', 'up', 'upRight'];
const DIAG_ROWS = { downRight: 0, downLeft: 0, upRight: 1, upLeft: 1 };
const LEFT_HEADINGS = new Set(['left','upLeft','downLeft']);
function heading8(x, y, previous) {
  if (Math.hypot(x,y) <= 0.05) return previous;
  const theta = Math.atan2(y,x);
  const sector = (Math.round(theta * 4 / Math.PI) + 8) % 8;
  const last = HEADINGS8.indexOf(previous);
  // Hysteresis prevents the analog stick flickering near sector boundaries.
  if (last >= 0 && sector !== last && Math.cos(theta-last*Math.PI/4) > Math.cos(Math.PI/7.2)) return previous;
  return HEADINGS8[sector];
}
const DIRV = { down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] };

// idle：静止站姿表，横向 3 格：正面 / 右侧 / 背面
const CHARS = {
  noah: {
    name: '诺亚', weapon: '短剑 · 挥砍 + 剑气', speed: 150, color: '#7fc8ff', maxHp: 120,
    walk: 'assets/noah_walk.png', attack: 'assets/noah_attack.png', idleSheet: 'assets/noah_idle.png',
    atkFps: 14, hitFrame: 1, kind: 'melee', dmg: [14, 20], reach: 34, aimRange: 200,
    wave: { dmg: [10, 15], speed: 420, range: 190 }, // 剑气：射程为火球的一半
  },
  cecilia: {
    name: '塞西莉亚', weapon: '琥珀法杖 · 火球', speed: 140, color: '#ffb347', maxHp: 90,
    walk: 'assets/cecilia_walk.png', attack: 'assets/cecilia_attack.png', idleSheet: 'assets/cecilia_idle.png',
    atkFps: 10, hitFrame: 2, kind: 'ranged', dmg: [20, 28], reach: 380, aimRange: 380,
  },
};

// 野外怪物（精灵表 5 列×3 行，单格 128：静止、移动1、移动2、攻击起手、攻击出招；行：正/右/背）
// kind: lunge=蓄力后扑击, ranged=远程弹幕, pulse=近身释放范围脉冲
const MON_CELL = 128, MON_FOOT_X = 64, MON_FOOT_Y = 117;
const ENEMY_TYPES = {
  slime:     { name: '蜜晶史莱姆', sheet: 'mon_slime', kind: 'lunge', hp: 45, speed: 55, chase: 260, dmg: [8, 12], w: 14,
               scale: 0.6, h: 55, range: 70, windup: 0.42, lungeSpeed: 330, color: '#f2b13a', weight: 30 },
  sporeling: { name: '孢帽菇灵', sheet: 'mon_sporeling', kind: 'ranged', hp: 35, speed: 45, chase: 300, dmg: [7, 10], w: 13,
               scale: 0.58, h: 70, windup: 0.5, color: '#c7e07a', weight: 25 },
  wolf:      { name: '霜牙狼', sheet: 'mon_wolf', kind: 'lunge', hp: 60, speed: 95, chase: 340, dmg: [10, 14], w: 16,
               scale: 0.62, h: 76, range: 95, windup: 0.35, lungeSpeed: 440, color: '#a9c8ff', weight: 20 },
  moth:      { name: '月蚀蛾灵', sheet: 'mon_moth', kind: 'pulse', hp: 40, speed: 70, chase: 300, dmg: [9, 13], w: 13,
               scale: 0.6, h: 72, range: 55, windup: 0.6, pulseR: 78, color: '#b48bf0', fly: true, weight: 15 },
  golem:     { name: '玄岩石像魔', sheet: 'mon_golem', kind: 'lunge', hp: 140, speed: 35, chase: 230, dmg: [18, 24], w: 20,
               scale: 0.72, h: 100, range: 62, windup: 0.6, lungeSpeed: 260, heavy: true, color: '#7fd8c8', weight: 10, minKills: 4 },
};

// 城镇 NPC（坐标为底图像素）。mode: idle 站岗 / patrol 来回巡逻 / wander 在城里乱跑
const NPC_DEFS = [
  { key: 'blacksmith', name: '铁匠', at: [2160, 715], face: 'down', mode: 'idle', line: '炉火正旺！想打一把好剑就来找我。' },
  { key: 'shopkeeper', name: '杂货铺老板', at: [540, 1000], face: 'down', mode: 'idle', line: '新到的蜂蜜和药草，便宜卖啦～' },
  { key: 'innkeeper', name: '旅店掌柜', at: [450, 722], face: 'down', mode: 'idle', line: '走累了就进来歇歇脚吧，热汤管够。' },
  { key: 'guard', name: '巡城卫兵', at: [1280, 1150], face: 'down', mode: 'patrol', path: [[1280, 1150], [1280, 990]],
    line: '南边森林有怪物出没，出城千万小心。' },
  { key: 'courier', name: '街头跑腿', at: [900, 733], face: 'right', mode: 'wander', line: '让一让！急件急件！' },
];
const LANTERN_NPCS = {
  blacksmith: [3305, 1203], shopkeeper: [910, 1398], innkeeper: [440, 982],
  guard: [1920, 1870], courier: [1138, 1060],
};
const NPC_SCALE = 0.58;
const CITY_RECT = [210, 190, 2356, 1185]; // 城内范围（底图像素），跑腿不会跑出城
const MAX_ENEMIES = 12;
// 闪避：朝面朝方向快速平移一段距离（约 110 像素），期间无敌
const ROLL_TIME = 0.2, ROLL_SPEED = 550, ROLL_CD = 0.45;
// 暂时关闭木桩和怪物（改成 true 即恢复）
const ENABLE_DUMMIES = false, ENABLE_ENEMIES = true;

// 掉落物：chance 为每只敌人掉落概率
const DROPS = {
  coin:  { name: '金币', chance: 0.75 },
  heart: { name: '红心', chance: 0.22 },
  power: { name: '力量宝石', chance: 0.07, buff: 10 },
  haste: { name: '疾风羽毛', chance: 0.07, buff: 8 },
};

// ---------- 资源 ----------
const images = {};
function loadImage(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('加载失败: ' + src));
    img.src = src;
  });
}

// ---------- 画布与相机 ----------
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
let viewW = 0, viewH = 0, zoom = 1, dpr = 1;
const IS_TOUCH = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
let rotated = false; // 手机竖握时整个游戏转 90°，画面始终是横屏
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = window.innerWidth, H = window.innerHeight;
  rotated = IS_TOUCH && H > W;
  document.documentElement.classList.toggle('rot', rotated);
  document.documentElement.style.setProperty('--W', W + 'px');
  document.documentElement.style.setProperty('--H', H + 'px');
  viewW = rotated ? H : W; viewH = rotated ? W : H;
  canvas.width = Math.round(viewW * dpr); canvas.height = Math.round(viewH * dpr);
  zoom = Math.min(Math.max(viewH / 520, viewW / MAP_W, viewH / MAP_H), 3);
}
window.addEventListener('resize', resize);
resize();
const cam = { x: 0, y: 0, shake: 0 };

// ---------- 输入 ----------
const keys = new Set();
let attackPressed = false, swapPressed = false, restartPressed = false, rollPressed = false;
const touchMove = { x: 0, y: 0 };
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k === 'escape') { if (growthOpen) toggleGrowth(false); else toggleSettings(); return; }
  if (k === 'i' && !e.repeat && (!settingsOpen || growthOpen)) { e.preventDefault(); toggleGrowth(); return; }
  if (settingsOpen || growthOpen) return;
  if (['1','2','3'].includes(k) && !e.repeat) { e.preventDefault(); skillPressed = Number(k) - 1; return; }
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'tab'].includes(k)) e.preventDefault();
  keys.add(k);
  if (e.repeat) return;
  if (k === 'j' || k === ' ') attackPressed = true;
  if (k === 'k' || k === 'shift' || k === 'l') rollPressed = true;
  if (k === 'q' || k === 'tab') swapPressed = true;
  if (k === 'r' || k === 'enter') restartPressed = true;
});
window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

function inputVector() {
  let x = 0, y = 0;
  if (keys.has('a') || keys.has('arrowleft')) x -= 1;
  if (keys.has('d') || keys.has('arrowright')) x += 1;
  if (keys.has('w') || keys.has('arrowup')) y -= 1;
  if (keys.has('s') || keys.has('arrowdown')) y += 1;
  x += touchMove.x; y += touchMove.y;
  const len = Math.hypot(x, y);
  if (len > 1) { x /= len; y /= len; }
  return [x, y];
}

(function setupTouch() {
  if (!IS_TOUCH) return;
  document.body.classList.add('touch');
  // 第一次触摸时尝试全屏并锁定横屏（安卓浏览器支持；iPhone 不支持锁定，靠旋转画面）
  window.addEventListener('touchend', () => {
    const el = document.documentElement;
    if (document.fullscreenElement || !el.requestFullscreen) return;
    el.requestFullscreen({ navigationUI: 'hide' })
      .then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'))
      .catch(() => {});
  }, { once: true });
  const stick = document.getElementById('stick'), knob = document.getElementById('knob');
  let id = null;
  const update = t => {
    const r = stick.getBoundingClientRect();
    let dx = t.clientX - (r.left + r.width / 2), dy = t.clientY - (r.top + r.height / 2);
    if (rotated) [dx, dy] = [dy, -dx]; // 屏幕方向 -> 旋转后的游戏方向
    const max = r.width / 2, len = Math.hypot(dx, dy);
    if (len > max) { dx *= max / len; dy *= max / len; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const n = Math.hypot(dx, dy) / max;
    touchMove.x = n < 0.2 ? 0 : dx / max; touchMove.y = n < 0.2 ? 0 : dy / max;
  };
  stick.addEventListener('touchstart', e => { e.preventDefault(); id = e.changedTouches[0].identifier; update(e.changedTouches[0]); });
  stick.addEventListener('touchmove', e => {
    e.preventDefault();
    for (const t of e.changedTouches) if (t.identifier === id) update(t);
  });
  const end = e => {
    for (const t of e.changedTouches) if (t.identifier === id) {
      id = null; touchMove.x = touchMove.y = 0; knob.style.transform = '';
    }
  };
  stick.addEventListener('touchend', end); stick.addEventListener('touchcancel', end);
  document.getElementById('atk').addEventListener('touchstart', e => { e.preventDefault(); attackPressed = true; });
  document.getElementById('roll').addEventListener('touchstart', e => { e.preventDefault(); rollPressed = true; });
  document.getElementById('swap').addEventListener('touchstart', e => { e.preventDefault(); swapPressed = true; });
})();
document.getElementById('over').addEventListener('click', () => { restartPressed = true; });

// ---------- 碰撞 ----------
function walkable(x, y) {
  const gx = Math.floor(x / WCELL), gy = Math.floor(y / WCELL);
  if (gx < 0 || gy < 0 || gx >= gridW || gy >= gridH) return false;
  return walkGrid[gy * gridW + gx] === 1;
}
// 脚底矩形内按不超过 6px 的间隔取样，任何一点不可走即视为撞墙
function hitsWorld(x, y, hw, hh) {
  const nx = Math.ceil(hw * 2 / 6), ny = Math.ceil(hh * 2 / 6);
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) {
    if (!walkable(x - hw + hw * 2 * i / nx, y - hh + hh * 2 * j / ny)) return true;
  }
  return false;
}
function readMask(img) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, img.width, img.height).data;
  const out = new Uint8Array(img.width * img.height);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4] > 127 ? 1 : 0;
  return out;
}
function loadWalkGrid(walkImg, enemyImg) {
  gridW = walkImg.width; gridH = walkImg.height;
  walkGrid = readMask(walkImg);
  enemyGrid = enemyImg ? readMask(enemyImg) : walkGrid;
  walkCells = []; spawnCells = [];
  const minGy = (MAP.spawnMinY || 0) / MAP.cell;
  for (let i = 0; i < walkGrid.length; i++) {
    if (walkGrid[i]) walkCells.push(i);
    if (enemyGrid[i] && Math.floor(i / gridW) >= minGy) spawnCells.push(i);
  }
}
// 怪物只能在森林里活动，进不了城
function enemyWalkable(x, y) {
  const gx = Math.floor(x / WCELL), gy = Math.floor(y / WCELL);
  if (gx < 0 || gy < 0 || gx >= gridW || gy >= gridH) return false;
  return enemyGrid[gy * gridW + gx] === 1;
}
function hitsEnemyZone(x, y, hw, hh) {
  for (const [dx, dy] of [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh], [0, 0]]) if (!enemyWalkable(x + dx, y + dy)) return true;
  return false;
}
function blocked(x, y) {
  if (hitsWorld(x, y, 11, 6)) return true;
  for (const d of dummies) if (!d.dead && Math.hypot(d.x - x, (d.y - y) * 1.6) < 20) return true;
  return false;
}
// 带碰撞的移动（分轴滑动）
function moveWith(o, dx, dy, test) {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / (WCELL * .8)));
  const sx = dx / steps, sy = dy / steps;
  for (let i = 0; i < steps; i++) {
    if (sx && !test(o.x + sx, o.y)) o.x += sx;
    if (sy && !test(o.x, o.y + sy)) o.y += sy;
  }
}

// ---------- 状态 ----------
let party, leader, trail, dummies, enemies, projectiles, particles, floaters, kills, spawnTimer, gameOver, drops, coins, rings, npcs;
const buffs = { power: 0, haste: 0 };
let sigils = [];

function makeActor(key, x, y) {
  const actor = { heading: 'down', gear: null, shield: 0, skillCd: [0, 0, 0], skillCast: -1, key, x, y, dir: 'down', state: 'idle', frame: 0, t: 0, hitDone: false,
    hp: CHARS[key].maxHp, maxHp: CHARS[key].maxHp, inv: 0, hurt: 0, kvx: 0, kvy: 0,
    lastHit: 99, dead: false, revive: 0, aiCd: 0, target: null,
    following: false, svx: 0, svy: 0, still: 1,
    roll: 0, rollCd: 0, rvx: 0, rvy: 0, ghosts: [], ghostT: 0 };
  syncGrowth(actor, true);
  return actor;
}

function reset() {
  const [sx0, sy0] = MAP.start.map(v => v * MAP.scale);
  party = [makeActor('noah', sx0, sy0), makeActor('cecilia', sx0 - 36, sy0)];
  leader = 0; trail = [];
  dummies = (ENABLE_DUMMIES ? MAP.dummies : []).map(([x, y]) => ({ dummy: true, x: x * MAP.scale, y: y * MAP.scale, hp: 100, maxHp: 100, flash: 0, shake: 0, dead: false, respawn: 0, fade: 1 }));
  enemies = []; projectiles = []; particles = []; floaters = []; rings = []; sigils = [];
  skillPressed = -1;
  npcs = MAP.canopy ? NPC_DEFS.map(makeNpc) : [];
  kills = 0; spawnTimer = 1.5; gameOver = false; drops = []; coins = 0; buffs.power = buffs.haste = 0;
  document.getElementById('over').style.display = 'none';
  if (ENABLE_ENEMIES) for (let i = 0; i < 8; i++) spawnEnemy();
  hudCache = '';
}

const player = () => party[leader];
const follower = () => party[1 - leader];
const rand = (a, b) => a + Math.random() * (b - a);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// 带粘性的朝向：斜向移动时保持当前朝向，避免左右/上下来回跳
function stickyDir(x, y, cur) {
  const ax = Math.abs(x), ay = Math.abs(y);
  if (ax < 0.01 && ay < 0.01) return cur;
  const horiz = cur === 'left' || cur === 'right';
  if (horiz ? ax >= ay * 0.7 : ax > ay * 1.43) return x > 0 ? 'right' : 'left';
  return y > 0 ? 'down' : 'up';
}
function dirFrom(x, y, fallback) {
  if (Math.abs(x) < 0.01 && Math.abs(y) < 0.01) return fallback;
  return Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up');
}

// ---------- NPC ----------
function nearestWalkable(x, y) { // 找离 (x, y) 最近的可走格子中心（世界坐标）
  if (!hitsWorld(x, y, 8, 5)) return [x, y];
  for (let r = WCELL; r < 300; r += WCELL) for (let a = 0; a < 16; a++) {
    const nx = x + Math.cos(a / 16 * Math.PI * 2) * r, ny = y + Math.sin(a / 16 * Math.PI * 2) * r;
    if (!hitsWorld(nx, ny, 8, 5)) return [nx, ny];
  }
  return [x, y];
}
function makeNpc(def) {
  const k = MAP.scale;
  const at = MAP.tiles ? LANTERN_NPCS[def.key] : def.at;
  const [x, y] = nearestWalkable(at[0] * k, at[1] * k);
  const path = MAP.tiles && def.key === 'guard' ? [[1920, 1870], [1920, 1930]] : def.path;
  return { def, x, y, dir: def.face, moving: false, animT: 0, t: rand(0, 2), wx: 0, wy: 0, pi: 1, wait: 0, talk: 0,
    path: path ? path.map(([px, py]) => nearestWalkable(px * k, py * k)) : null };
}
function inCity(x, y) {
  const k = MAP.scale, [x0, y0, x1, y1] = MAP.cityRect || CITY_RECT;
  return x > x0 * k && x < x1 * k && y > y0 * k && y < y1 * k;
}
function updateNpc(n, dt) {
  const p = player(), d = dist(n, p);
  n.animT += dt; n.t -= dt;
  let mx = 0, my = 0, sp = 0;
  if (n.def.mode === 'patrol') {
    if (n.wait > 0) n.wait -= dt;
    else {
      const [tx, ty] = n.path[n.pi], dx = tx - n.x, dy = ty - n.y, l = Math.hypot(dx, dy);
      if (l < 3) { n.pi = (n.pi + 1) % n.path.length; n.wait = 1.6; }
      else { mx = dx / l; my = dy / l; sp = 42; }
    }
  } else if (n.def.mode === 'wander') {
    if (n.t <= 0) {
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]], pick = dirs[Math.floor(Math.random() * 4)];
      const rest = Math.random() < 0.25;
      n.wx = rest ? 0 : pick[0]; n.wy = rest ? 0 : pick[1]; n.t = rand(0.8, 2.4);
    }
    mx = n.wx; my = n.wy; sp = 80;
  }
  if (d < 70) { mx = my = 0; } // 玩家靠近时停下来说话
  if (mx || my) {
    const nx = n.x + mx * sp * dt, ny = n.y + my * sp * dt;
    if (!hitsWorld(nx, ny, 8, 5) && inCity(nx, ny)) { n.x = nx; n.y = ny; n.dir = stickyDir(mx, my, n.dir); }
    else n.t = 0; // 撞墙换方向
  }
  n.moving = !!(mx || my);
  if (d < 70) n.dir = stickyDir(p.x - n.x, p.y - n.y, n.dir);
  else if (!n.moving && n.def.mode === 'idle') n.dir = n.def.face;
  n.talk = Math.max(0, Math.min(1, n.talk + (d < 80 ? dt * 4 : -dt * 3)));
}
function drawNpc(n) {
  const img = images['npc_' + n.def.key];
  const col = n.moving ? 1 + (Math.floor(n.animT * 6) % 2) : 0, s = NPC_SCALE;
  drawShadow(n.x, n.y, 13);
  ctx.save(); ctx.translate(n.x, n.y);
  if (n.dir === 'left') ctx.scale(-1, 1);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(img, col * MON_CELL, ROW[n.dir] * MON_CELL, MON_CELL, MON_CELL, -MON_FOOT_X * s, -MON_FOOT_Y * s, MON_CELL * s, MON_CELL * s);
  ctx.restore();
}
// 名字与对话气泡（画在最上层）
function drawNpcLabel(n) {
  const p = player(), d = dist(n, p);
  if (d > 160) return;
  const top = n.y - 60;
  ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.globalAlpha = Math.min(1, (160 - d) / 50);
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(40,24,12,.85)'; ctx.strokeText(n.def.name, n.x, top);
  ctx.fillStyle = '#ffe3a8'; ctx.fillText(n.def.name, n.x, top);
  if (n.talk > 0) {
    ctx.globalAlpha = n.talk;
    ctx.font = '12px system-ui, sans-serif';
    const w = ctx.measureText(n.def.line).width + 16, h = 22, bx = n.x - w / 2, by = top - 32 - (1 - n.talk) * 6;
    ctx.fillStyle = 'rgba(255,250,238,.96)'; ctx.strokeStyle = '#8a5a32'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(bx, by, w, h, 7); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(n.x - 5, by + h); ctx.lineTo(n.x, by + h + 6); ctx.lineTo(n.x + 5, by + h); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#3a2412'; ctx.fillText(n.def.line, n.x, by + 15);
  }
  ctx.globalAlpha = 1;
}

// ---------- 敌人 ----------
function randomRoadPoint() { // 随机取一个森林刷怪格子的中心
  const i = spawnCells[Math.floor(Math.random() * spawnCells.length)];
  return [(i % gridW + 0.5) * WCELL, (Math.floor(i / gridW) + 0.5) * WCELL];
}
function spawnEnemy() {
  if (!spawnCells.length) return;
  const p = player();
  for (let tries = 0; tries < 30; tries++) {
    const [x, y] = randomRoadPoint();
    if (Math.hypot(x - p.x, y - p.y) < 380 || hitsEnemyZone(x, y, 14, 8)) continue;
    const pool = Object.entries(ENEMY_TYPES).filter(([, t]) => (t.minKills || 0) <= kills);
    let r = Math.random() * pool.reduce((n, [, t]) => n + t.weight, 0), type = pool[0][0];
    for (const [k, t] of pool) { r -= t.weight; if (r <= 0) { type = k; break; } }
    const T = ENEMY_TYPES[type];
    enemies.push({ type, x, y, hp: T.hp, maxHp: T.hp, state: 'wander', t: rand(0, 1), wx: 0, wy: 0,
      vx: 0, vy: 0, flash: 0, dir: 'down', moving: false, animT: rand(0, 2), strikeT: 0, lx: 0, ly: 0, hitDone: false, cd: rand(0.5, 1.5), fade: 1, spawnIn: 0.5 });
    spawnSparkles(x, y - 10, T.color, 10);
    return;
  }
}

function updateEnemy(e, dt) {
  const T = ENEMY_TYPES[e.type];
  e.flash = Math.max(0, e.flash - dt);
  if (e.state === 'dying') { e.fade -= dt * 3; return; }
  if (e.spawnIn > 0) { e.spawnIn -= dt; return; }
  const p = player();
  const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1;
  const test = (x, y) => hitsEnemyZone(x, y, T.w * 0.7, 6);
  e.t -= dt; e.cd -= dt; e.animT += dt; e.strikeT = Math.max(0, e.strikeT - dt);
  // 击退
  if (Math.abs(e.vx) + Math.abs(e.vy) > 1) {
    moveWith(e, e.vx * dt, e.vy * dt, test);
    e.vx *= Math.pow(0.002, dt); e.vy *= Math.pow(0.002, dt);
  }
  const canSee = !gameOver && d < T.chase;
  let mx = 0, my = 0, sp = T.speed;
  switch (e.state) {
    case 'wander':
      if (e.t <= 0) {
        const a = Math.random() * Math.PI * 2, go = Math.random() < 0.6;
        e.wx = go ? Math.cos(a) : 0; e.wy = go ? Math.sin(a) : 0; e.t = rand(0.8, 2);
      }
      mx = e.wx; my = e.wy; sp *= 0.5;
      if (canSee) e.state = 'chase';
      break;
    case 'chase':
      if (!canSee || d > T.chase * 1.4) { e.state = 'wander'; e.t = 0; break; }
      if (T.kind === 'ranged') {
        if (d > 190) { mx = dx / d; my = dy / d; }
        else if (d < 110) { mx = -dx / d; my = -dy / d; sp *= 0.8; }
        if (d < 240 && e.cd <= 0) { e.state = 'windup'; e.t = T.windup; }
      } else {
        mx = dx / d; my = dy / d;
        if (d < T.range && e.cd <= 0) { e.state = 'windup'; e.t = T.windup; }
      }
      break;
    case 'windup': // 蓄力：原地压扁、闪红，给玩家反应时间
      if (e.t <= 0) {
        e.strikeT = 0.3;
        if (T.kind === 'ranged') { // 喷孢子
          const a = Math.atan2(dy, dx);
          projectiles.push({ team: 'enemy', x: e.x, y: e.y + 1, h: 16, vx: Math.cos(a) * 220, vy: Math.sin(a) * 220, life: 1.6, dmg: T.dmg, r: 7, color: T.color, spore: true });
          e.state = 'recover'; e.t = 0.4; e.cd = rand(1.4, 2);
        } else if (T.kind === 'pulse') { // 月纹脉冲：一圈范围伤害
          rings.push({ x: e.x, y: e.y - 10, r: T.pulseR, t: 0, life: 0.45, color: T.color });
          if (!gameOver && Math.hypot(dx, dy * 1.2) < T.pulseR) hurtPlayer(Math.round(rand(...T.dmg)), e.x, e.y);
          e.state = 'recover'; e.t = 0.5; e.cd = rand(1.6, 2.2);
        } else {
          e.lx = dx / d; e.ly = dy / d; e.state = 'lunge'; e.t = 0.26; e.hitDone = false;
        }
      }
      break;
    case 'lunge': // 扑击
      mx = e.lx; my = e.ly; sp = T.lungeSpeed;
      if (!e.hitDone && !gameOver && Math.hypot(p.x - e.x, (p.y - e.y) * 1.3) < T.w + 12) {
        e.hitDone = true; hurtPlayer(Math.round(rand(...T.dmg)), e.x, e.y);
      }
      if (e.t <= 0) { e.state = 'recover'; e.t = 0.6; e.cd = rand(1, 1.6); }
      break;
    case 'recover':
      if (e.t <= 0) e.state = canSee ? 'chase' : 'wander';
      break;
  }
  if (mx || my) {
    const before = [e.x, e.y];
    moveWith(e, mx * sp * dt, my * sp * dt, test);
    if (e.state === 'wander' && e.x === before[0] && e.y === before[1]) e.t = 0; // 撞墙换方向
  }
  e.moving = !!(mx || my);
  // 朝向：战斗中面向玩家，闲逛时面向移动方向
  if (e.state === 'wander') { if (e.moving) e.dir = stickyDir(mx, my, e.dir); }
  else if (e.state !== 'lunge') e.dir = stickyDir(dx, dy, e.dir);
  // 敌人之间互相推开
  for (const o of enemies) {
    if (o === e || o.state === 'dying') continue;
    const ox = e.x - o.x, oy = e.y - o.y, od = Math.hypot(ox, oy);
    const min = T.w + ENEMY_TYPES[o.type].w;
    if (od > 0.01 && od < min) moveWith(e, ox / od * (min - od) * 0.5, oy / od * (min - od) * 0.5, test);
  }
}

// ---------- 伤害 ----------
function damageTarget(o, amount, fromX, fromY) {
  if (o.dead || o.state === 'dying' || o.spawnIn > 0) return false;
  o.hp -= amount; o.flash = 0.15;
  floaters.push({ x: o.x + rand(-8, 8), y: o.y - (o.dummy ? 58 : 34), text: String(amount), t: 0, color: amount >= 20 ? '#ffcf5a' : '#fff' });
  cam.shake = Math.max(cam.shake, 0.1);
  if (o.dummy) {
    o.shake = 0.25;
    if (o.hp <= 0) { o.hp = 0; o.dead = true; o.respawn = 3; o.fade = 1; spawnSparkles(o.x, o.y - 30, '#e8c57a', 24); }
    return true;
  }
  const OT = ENEMY_TYPES[o.type];
  const a = Math.atan2(o.y - fromY, o.x - fromX), kb = OT.heavy ? 120 : 260;
  o.vx = Math.cos(a) * kb; o.vy = Math.sin(a) * kb;
  if (o.state === 'windup' && !OT.heavy) { o.state = 'recover'; o.t = 0.35; } // 打断蓄力（石像魔除外）
  if (o.hp <= 0) {
    o.hp = 0; o.state = 'dying'; o.fade = 1; kills++;
    awardGrowth(o);
    spawnDrops(o);
    spawnSparkles(o.x, o.y - 10, OT.color, 26);
  }
  return true;
}

function hurtPlayer(amount, fromX, fromY) {
  const p = player();
  if (p.inv > 0 || p.dead) return;
  amount = Math.max(1, Math.round((amount - p.gear.def) * (p.shield > 0 ? 0.5 : 1)));
  p.hp -= amount; p.inv = 0.9; p.hurt = 0.25; p.lastHit = 0;
  const a = Math.atan2(p.y - fromY, p.x - fromX);
  p.kvx = Math.cos(a) * 220; p.kvy = Math.sin(a) * 220;
  floaters.push({ x: p.x, y: p.y - 70, text: '-' + amount, t: 0, color: '#ff6b6b' });
  cam.shake = 0.25;
  if (p.hp <= 0) {
    p.hp = 0; p.dead = true; p.revive = 12; p.state = 'idle';
    spawnSparkles(p.x, p.y - 30, '#ffffff', 20);
    if (!follower().dead) swapLeader(true);
    else { gameOver = true; document.getElementById('over').style.display = 'flex'; document.getElementById('kills').textContent = kills; }
  }
}

function swapLeader(forced) {
  if (!forced && (follower().dead || gameOver)) return;
  leader = 1 - leader;
  trail.length = 0;
  const f = follower();
  if (f.state !== 'attack') { f.state = 'idle'; f.roll = 0; }
  player().inv = Math.max(player().inv, 0.6);
  spawnSparkles(player().x, player().y - 30, CHARS[player().key].color, 14);
}

function startRoll(a, ix, iy) {
  if (a.dead || a.state === 'roll' || a.rollCd > 0) return;
  if (a.state === 'attack' && !a.hitDone) return; // 出手后才能用闪避取消后摇
  const [dx, dy] = DIRV[a.dir]; // 只朝面朝方向
  a.rvx = dx * ROLL_SPEED; a.rvy = dy * ROLL_SPEED;
  a.state = 'roll'; a.roll = ROLL_TIME; a.rollCd = ROLL_TIME + ROLL_CD; a.t = 0; a.frame = 0;
  a.inv = Math.max(a.inv, ROLL_TIME + 0.05);
  a.kvx = a.kvy = 0;
  for (let i = 0; i < 6; i++) particles.push({ x: a.x + rand(-8, 8), y: a.y, vx: -a.rvx * 0.1 + rand(-20, 20), vy: rand(-25, -5), life: 0.4, t: 0, color: 'rgba(210,190,160,0.8)', r: rand(2, 4), flat: true });
}

function nearestEnemy(a, range) {
  let best = null, bd = range;
  for (const e of enemies) {
    if (e.state === 'dying' || e.spawnIn > 0) continue;
    const d = dist(a, e);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

// 攻击自动锁定附近怪物：人物不转身，攻击自己飞向怪物；附近没有怪物时才朝面朝方向出手
function startAttack(a, [ix, iy], target) {
  if (a.state === 'attack' || a.state === 'roll' || a.dead) return;
  const t = target || nearestEnemy(a, CHARS[a.key].aimRange);
  a.target = t;
  a.skillCast = -1;
  if (!t && (Math.abs(ix) > 0.1 || Math.abs(iy) > 0.1)) a.dir = dirFrom(ix, iy, a.dir);
  a.state = 'attack'; a.frame = 0; a.t = 0; a.hitDone = false;
}

function rollDmg(r, owner) { return Math.round((rand(...r) + (owner?.gear.atk || 0)) * (buffs.power > 0 ? 1.5 : 1)); }
function targets() { return [...dummies, ...enemies]; }

function doHit(a) {
  if (a.skillCast >= 0) {
    executeSkill(a, a.skillCast);
    a.skillCast = -1; a.target = null;
    return;
  }
  const c = CHARS[a.key];
  const [dx, dy] = DIRV[a.dir];
  const t = a.target && a.target.state !== 'dying' ? a.target : null; // 锁定目标（用它的当前位置）
  const ang = t ? Math.atan2(t.y - a.y, t.x - a.x) : Math.atan2(dy, dx);
  // 有目标时延长飞行时间，保证能追上目标
  const lifeFor = (speed, base, x, y) => t ? Math.max(base, (Math.hypot(t.x - x, t.y - y) + 40) / speed) : base;
  const cx = Math.cos(ang), cy = Math.sin(ang);
  if (c.kind === 'melee') {
    const hx = a.x + cx * c.reach, hy = a.y + cy * 26;
    const hitSet = new Set();
    for (const o of targets()) {
      if (Math.hypot(o.x - hx, (o.y - hy) * 1.2) < 44 && damageTarget(o, rollDmg(c.dmg, a), a.x, a.y)) hitSet.add(o);
    }
    if (hitSet.size) spawnSparkles(hx, hy - 20, '#bfe6ff', 8);
    // 剑气：穿透，近身已砍中的不再重复伤害
    const w = c.wave;
    const wx = a.x + cx * 18, wy = a.y + cy * 10 + 1, wl = lifeFor(w.speed, w.range / w.speed, wx, wy);
    projectiles.push({ team: 'player', owner: a, kind: 'wave', x: wx, y: wy, h: 24, ang, speed: w.speed, target: t,
      vx: cx * w.speed, vy: cy * w.speed, life: wl, maxLife: wl, dmg: w.dmg, r: 16, pierce: true, hitSet });
  } else {
    const ox = { down: 18, up: 14, left: -36, right: 36 }[a.dir];
    const h = { down: 2, up: 42, left: 28, right: 28 }[a.dir];
    // 火球从法杖所在位置（面朝方向）发出，再飞向目标
    const fx = a.x + ox, fy = a.y + 2 - (a.dir === 'up' ? 10 : 0);
    const fa = t ? Math.atan2(t.y - fy, t.x - fx) : ang;
    projectiles.push({ team: 'player', owner: a, x: fx, y: fy, h, speed: 430, target: t, vx: Math.cos(fa) * 430, vy: Math.sin(fa) * 430,
      life: lifeFor(430, 0.9, fx, fy), dmg: c.dmg, r: 14, color: '#ffb347' });
  }
  a.target = null;
}

function spawnSparkles(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const ang = Math.random() * Math.PI * 2, sp = rand(30, 110);
    particles.push({ x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 30, life: rand(0.35, 0.7), t: 0, color, r: rand(1.5, 3) });
  }
}

// ---------- 掉落物 ----------
function spawnDrops(e) {
  const list = [];
  const coinN = ENEMY_TYPES[e.type].heavy ? 3 + Math.floor(Math.random() * 3) : Math.random() < DROPS.coin.chance ? 1 + (Math.random() < 0.3 ? 1 : 0) : 0;
  for (let i = 0; i < coinN; i++) list.push('coin');
  const lowHp = player().hp / player().maxHp < 0.4;
  if (Math.random() < DROPS.heart.chance * (lowHp ? 1.8 : 1)) list.push('heart');
  if (Math.random() < DROPS.power.chance * (ENEMY_TYPES[e.type].heavy ? 3 : 1)) list.push('power');
  if (Math.random() < DROPS.haste.chance) list.push('haste');
  const gear = chooseGearDrop(e);
  if (gear) list.push('gear');
  for (const kind of list) {
    const a = Math.random() * Math.PI * 2, sp = rand(30, 80);
    drops.push({ kind, item: kind === 'gear' ? gear : null, x: e.x, y: e.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.6, z: 0, vz: rand(120, 170), age: 0, life: kind === 'gear' ? 120 : 15, t: rand(0, 6) });
  }
}

function updateDrops(dt) {
  const p = player();
  for (const d of drops) {
    d.t += dt; d.life -= dt; d.age += dt;
    if (d.vz !== 0 || d.z > 0) { // 弹出、落地弹跳
      d.z += d.vz * dt; d.vz -= 520 * dt;
      if (d.z <= 0) { d.z = 0; d.vz = Math.abs(d.vz) > 60 ? -d.vz * 0.35 : 0; }
      const nx = d.x + d.vx * dt, ny = d.y + d.vy * dt;
      if (!hitsWorld(nx, ny, 4, 3)) { d.x = nx; d.y = ny; } else { d.vx = d.vy = 0; }
      d.vx *= Math.pow(0.05, dt); d.vy *= Math.pow(0.05, dt);
    }
    if (d.age < 0.4 || gameOver || p.dead) continue;
    const dx = p.x - d.x, dy = p.y - d.y, dd = Math.hypot(dx, dy) || 1;
    if (dd < 70) { const m = (1 - dd / 70) * 320 + 60; d.x += dx / dd * m * dt; d.y += dy / dd * m * dt; } // 靠近自动吸附
    if (dd < 16) { pickUp(d); d.life = 0; }
  }
  for (let i = drops.length - 1; i >= 0; i--) if (drops[i].life <= 0) drops.splice(i, 1);
}

function pickUp(d) {
  const p = player();
  let text, color;
  if (d.kind === 'coin') { coins++; text = '+1 金币'; color = '#ffd54a'; }
  else if (d.kind === 'heart') {
    const heal = 30; p.hp = Math.min(p.maxHp, p.hp + heal);
    const f = follower(); if (!f.dead) f.hp = Math.min(f.maxHp, f.hp + 10);
    text = '+' + heal + ' HP'; color = '#ff7a8a';
  } else if (d.kind === 'gear') {
    if (!GROWTH.owned.includes(d.item)) GROWTH.owned.push(d.item);
    text = '获得 ' + SHOP_GEAR[d.item].name; color = '#fbd77e'; saveGrowth();
  } else {
    buffs[d.kind] = DROPS[d.kind].buff;
    text = d.kind === 'power' ? '攻击力 ×1.5！' : '移动加速！'; color = d.kind === 'power' ? '#ff9a4a' : '#7ee0c8';
  }
  floaters.push({ x: p.x, y: p.y - 72, text, t: 0, color });
  spawnSparkles(d.x, d.y - 8, color, d.kind === 'coin' ? 5 : 12);
}

function drawDrop(d) {
  if (d.life < 3 && Math.floor(d.life * 8) % 2) return; // 快消失时闪烁
  const bob = d.z > 0 ? d.z : Math.sin(d.t * 4) * 1.5 + 2;
  drawShadow(d.x, d.y, 5);
  ctx.save(); ctx.translate(d.x, d.y - 7 - bob);
  if (d.kind === 'coin') {
    const w = Math.abs(Math.cos(d.t * 5)) * 5 + 1; // 旋转的硬币
    ctx.fillStyle = '#b8860b'; ctx.beginPath(); ctx.ellipse(0, 0, w + 1, 6, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffd54a'; ctx.beginPath(); ctx.ellipse(0, 0, w, 5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff6c0'; ctx.fillRect(-w * 0.3, -3, Math.max(1, w * 0.3), 3);
  } else if (d.kind === 'heart') {
    ctx.fillStyle = '#e8364f'; ctx.strokeStyle = '#7a1424'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, 6);
    ctx.bezierCurveTo(-9, -1, -6, -9, 0, -4); ctx.bezierCurveTo(6, -9, 9, -1, 0, 6);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffd0d8'; ctx.fillRect(-5, -5, 2, 2);
  } else if (d.kind === 'gear') {
    ctx.fillStyle = d.item && SHOP_GEAR[d.item].rarity === '稀有' ? '#ae85ff' : '#ffc963';
    ctx.strokeStyle = '#4d3158'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-7, -4); ctx.lineTo(0, -9); ctx.lineTo(7, -4);
    ctx.lineTo(6, 4); ctx.lineTo(0, 7); ctx.lineTo(-6, 4); ctx.closePath(); ctx.fill(); ctx.stroke();
  } else {
    const glow = d.kind === 'power' ? '255,150,60' : '120,230,200';
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 12); g.addColorStop(0, `rgba(${glow},.55)`); g.addColorStop(1, `rgba(${glow},0)`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 12, 0, 7); ctx.fill();
    ctx.lineWidth = 1.2;
    if (d.kind === 'power') { // 力量宝石
      ctx.fillStyle = '#ff6a2a'; ctx.strokeStyle = '#7a2a0a';
      ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(5, -1); ctx.lineTo(0, 7); ctx.lineTo(-5, -1); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffd2a8'; ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(2, -1); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
    } else { // 疾风羽毛
      ctx.rotate(-0.6);
      ctx.fillStyle = '#e8fff8'; ctx.strokeStyle = '#3a8f7a';
      ctx.beginPath(); ctx.ellipse(0, -1, 3.5, 7, 0, 0, 7); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(0, 9); ctx.stroke();
    }
  }
  ctx.restore();
}

// ---------- 角色更新 ----------
function animate(a, dt, mx, my) {
  const c = CHARS[a.key];
  if (a.state === 'attack') {
    a.t += dt;
    a.frame = Math.floor(a.t * c.atkFps);
    if (!a.hitDone && a.frame >= c.hitFrame) { a.hitDone = true; doHit(a); }
    if (a.frame >= 4) { a.state = 'idle'; a.frame = 0; a.t = 0; }
    return;
  }
  if (Math.abs(mx) > 0.05 || Math.abs(my) > 0.05) {
    a.heading = heading8(mx, my, a.heading);
    a.dir = DIAG_ROWS[a.heading] !== undefined ? stickyDir(mx, my, a.dir) : a.heading;
    if (a.state !== 'walk') { a.state = 'walk'; a.t = 0; }
    a.t += dt;
    a.frame = Math.floor(a.t * 8) % 4;
  } else {
    a.state = 'idle'; a.frame = 0; a.t = 0;
  }
}

function tickVitals(a, dt) {
  a.shield = Math.max(0, a.shield - dt);
  a.skillCd = a.skillCd.map(cd => Math.max(0, cd - dt));
  a.inv = Math.max(0, a.inv - dt); a.hurt = Math.max(0, a.hurt - dt); a.lastHit += dt;
  if (a.dead) {
    a.revive -= dt;
    if (a.revive <= 0) { a.dead = false; a.hp = Math.round(a.maxHp * 0.5); spawnSparkles(a.x, a.y - 30, '#fff3c4', 18); }
  } else if (a.lastHit > 4 && a.hp < a.maxHp) {
    a.hp = Math.min(a.maxHp, a.hp + dt * 3); // 脱战回血
  }
}

function update(dt) {
  if (gameOver) {
    if (restartPressed) reset();
    restartPressed = attackPressed = swapPressed = false;
  }
  if (swapPressed) { swapPressed = false; swapLeader(false); }
  restartPressed = false;
  const p = player();
  if (!gameOver) for (const a of party) tickVitals(a, dt);

  let [ix, iy] = gameOver ? [0, 0] : inputVector();
  if (skillPressed >= 0) { const i = skillPressed; skillPressed = -1; if (!gameOver) queueSkill(p, i); }
  if (attackPressed) { attackPressed = false; if (!gameOver) startAttack(p, [ix, iy]); }
  const px = p.x, py = p.y;
  // 被击退
  if (Math.abs(p.kvx) + Math.abs(p.kvy) > 1) {
    moveWith(p, p.kvx * dt, p.kvy * dt, blocked);
    p.kvx *= Math.pow(0.001, dt); p.kvy *= Math.pow(0.001, dt);
  }
  if (rollPressed) { rollPressed = false; if (!gameOver) startRoll(p, ix, iy); }
  p.rollCd = Math.max(0, p.rollCd - dt);
  if (p.state === 'roll') {
    moveWith(p, p.rvx * dt, p.rvy * dt, blocked);
    p.roll -= dt;
    p.ghostT -= dt;
    if (p.ghostT <= 0) { p.ghostT = 0.03; p.ghosts.push({ x: p.x, y: p.y, life: 0.3 }); }
    if (Math.random() < 0.5) particles.push({ x: p.x + rand(-6, 6), y: p.y, vx: rand(-15, 15), vy: rand(-20, -5), life: 0.35, t: 0, color: 'rgba(210,190,160,0.7)', r: rand(1.5, 3), flat: true });
    if (p.roll <= 0) { p.state = 'idle'; p.frame = 0; p.t = 0; }
  } else {
    const beforeMoveX = p.x, beforeMoveY = p.y;
    if (p.state !== 'attack' && !gameOver) {
      const sp = CHARS[p.key].speed * (buffs.haste > 0 ? 1.35 : 1) * dt;
      moveWith(p, ix * sp, iy * sp, blocked);
    }
    animate(p, dt, (p.x-beforeMoveX)/dt, (p.y-beforeMoveY)/dt);
  }
  for (const a of party) {
    for (const gh of a.ghosts) gh.life -= dt;
    while (a.ghosts.length && a.ghosts[0].life <= 0) a.ghosts.shift();
  }
  buffs.power = Math.max(0, buffs.power - dt); buffs.haste = Math.max(0, buffs.haste - dt);
  updateDrops(dt);
  if (p.x !== px || p.y !== py) {
    const lastStep = trail[trail.length - 1];
    if (!lastStep || Math.hypot(p.x - lastStep[0], p.y - lastStep[1]) >= 3) trail.push([p.x, p.y]);
    if (trail.length > 900) trail.shift();
  }

  updateFollower(dt);
  for (const n of npcs) updateNpc(n, dt);
  for (const r of rings) r.t += dt;
  for (let i = rings.length - 1; i >= 0; i--) if (rings[i].t >= rings[i].life) rings.splice(i, 1);

  for (const e of enemies) updateEnemy(e, dt);
  for (let i = enemies.length - 1; i >= 0; i--) if (enemies[i].state === 'dying' && enemies[i].fade <= 0) enemies.splice(i, 1);
  spawnTimer -= dt;
  const alive = enemies.filter(e => e.state !== 'dying').length;
  const cap = Math.min(MAX_ENEMIES, 8 + Math.floor(kills / 5));
  if (ENABLE_ENEMIES && spawnTimer <= 0 && alive < cap) { spawnEnemy(); spawnTimer = rand(1.5, 3.5); }

  updateSigils(dt);
  updateProjectiles(dt);

  for (const pt of particles) { pt.t += dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; if (!pt.flat) pt.vy += 160 * dt; }
  for (let i = particles.length - 1; i >= 0; i--) if (particles[i].t >= particles[i].life) particles.splice(i, 1);
  for (const fl of floaters) { fl.t += dt; fl.y -= 34 * dt; }
  for (let i = floaters.length - 1; i >= 0; i--) if (floaters[i].t > 0.9) floaters.splice(i, 1);

  for (const d of dummies) {
    d.flash = Math.max(0, d.flash - dt); d.shake = Math.max(0, d.shake - dt);
    if (d.dead) {
      d.fade = Math.max(0, d.fade - dt * 2);
      d.respawn -= dt;
      if (d.respawn <= 0) { d.dead = false; d.hp = d.maxHp; d.fade = 1; spawnSparkles(d.x, d.y - 30, '#fff3c4', 12); }
    }
  }
  cam.shake = Math.max(0, cam.shake - dt);

  const vw = viewW / zoom, vh = viewH / zoom;
  const tx = vw >= MAP_W ? (MAP_W - vw) / 2 : Math.min(Math.max(p.x - vw / 2, 0), MAP_W - vw);
  const ty = vh >= MAP_H ? (MAP_H - vh) / 2 : Math.min(Math.max(p.y - 30 - vh / 2, 0), MAP_H - vh);
  const k = 1 - Math.exp(-dt * 8);
  cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
  updateHud();
}

// 跟随者：沿领队足迹走；附近有敌人时自动出手
function updateFollower(dt) {
  const p = player(), f = follower();
  f.aiCd -= dt;
  if (f.state === 'attack') { animate(f, dt, 0, 0); f.svx = f.svy = 0; return; }
  if (!f.dead && f.aiCd <= 0) {
    const c = CHARS[f.key];
    const best = nearestEnemy(f, c.kind === 'melee' ? 150 : 280);
    if (best) {
      startAttack(f, [0, 0], best);
      f.aiCd = c.kind === 'melee' ? 0.9 : 1.3;
      return;
    }
  }
  const d = dist(p, f);
  // 迟滞：离远了才开始跟，追到足迹目标点才停，避免在阈值附近反复走停
  if (!f.following && d > 52) f.following = true;
  if (d <= 34) f.following = false;
  let mvx = 0, mvy = 0;
  if (f.following && trail.length) {
    let target = [f.x, f.y];
    let end = trail.length - 1;
    while (end > 0 && Math.hypot(trail[end][0] - p.x, trail[end][1] - p.y) < 40) end--;
    // Find a visible waypoint on the real path rather than cutting through roofs.
    const clear = ([x, y]) => {
      const n = Math.max(1, Math.ceil(Math.hypot(x-f.x, y-f.y) / (WCELL * .8)));
      for (let j = 1; j <= n; j++) {
        if (blocked(f.x + (x-f.x)*j/n, f.y + (y-f.y)*j/n)) return false;
      }
      return true;
    };
    for (let i = end; i >= 0; i--) {
      if (Math.hypot(trail[i][0]-f.x, trail[i][1]-f.y) <= 4 && i < end) continue;
      if (clear(trail[i])) { target = trail[i]; if (i > 0) trail.splice(0, i); break; }
    }
    const tx = target[0] - f.x, ty = target[1] - f.y, tl = Math.hypot(tx, ty);
    if (tl > 0.5) {
      const spd = CHARS[f.key].speed * (buffs.haste > 0 ? 1.35 : 1) * (d > 120 ? 2 : 1.2);
      const step = Math.min(tl, spd * dt);
      mvx = tx / tl * step; mvy = ty / tl * step;
      const fx = f.x, fy = f.y;
      moveWith(f, mvx, mvy, blocked);
      mvx = f.x - fx; mvy = f.y - fy;
    } else if (p.state !== 'walk' && p.state !== 'roll') f.following = false;
    while (trail.length > 1 && Math.hypot(trail[0][0] - f.x, trail[0][1] - f.y) < 4) trail.shift();
  } else if (!trail.length) f.following = false;
  // 平滑后的速度决定朝向和是否播放走路动画
  const k = 1 - Math.exp(-dt * 10);
  f.svx += (mvx / dt - f.svx) * k; f.svy += (mvy / dt - f.svy) * k;
  f.still = Math.hypot(mvx, mvy) / dt > 12 ? 0 : f.still + dt;
  if (f.still < 0.18) {
    f.heading = heading8(f.svx, f.svy, f.heading);
    f.dir = DIAG_ROWS[f.heading] !== undefined ? stickyDir(f.svx, f.svy, f.dir) : f.heading;
    if (f.state !== 'walk') { f.state = 'walk'; f.t = 0; }
    f.t += dt; f.frame = Math.floor(f.t * 8) % 4;
  } else {
    f.state = 'idle'; f.frame = 0; f.t = 0;
    if (p.state === 'idle' && d < 80) {
      f.dir = stickyDir(p.x - f.x, p.y - f.y, f.dir);
      f.heading = heading8(p.x - f.x, p.y - f.y, f.heading);
    }
  }
}

function updateProjectiles(dt) {
  for (const pr of projectiles) {
    // 追踪：朝锁定目标转向（剑气打中目标后不再追踪，继续直飞）
    const tg = pr.target;
    if (tg && tg.state !== 'dying' && !(pr.hitSet && pr.hitSet.has(tg))) {
      const cur = Math.atan2(pr.vy, pr.vx), want = Math.atan2(tg.y - pr.y, tg.x - pr.x);
      let diff = want - cur; while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
      const turn = 14 * dt, na = cur + Math.max(-turn, Math.min(turn, diff));
      pr.vx = Math.cos(na) * pr.speed; pr.vy = Math.sin(na) * pr.speed;
      if (pr.kind === 'wave') pr.ang = na;
    }
    pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.life -= dt;
    const c2 = pr.kind === 'wave' ? ['#e6f6ff', '#7fc8ff'] : pr.team === 'player' ? ['#ffb347', '#ff6a2a'] : ['#c9a3ff', '#7d4fc9'];
    if (pr.kind !== 'wave' || Math.random() < 0.6) particles.push({ x: pr.x + rand(-3, 3), y: pr.y - pr.h + rand(-3, 3), vx: rand(-15, 15), vy: rand(-30, -5), life: 0.3, t: 0, color: c2[Math.random() < 0.5 ? 0 : 1], r: rand(1.5, 3.5), flat: true });
    if (pr.team === 'player') {
      for (const o of targets()) {
        if (pr.pierce && pr.hitSet.has(o)) continue;
        if (Math.hypot(o.x - pr.x, (o.y - pr.y) * 1.4) < (pr.pierce ? 30 : 26) && damageTarget(o, rollDmg(pr.dmg, pr.owner), pr.x - pr.vx, pr.y - pr.vy)) {
          if (pr.pierce) { pr.hitSet.add(o); spawnSparkles(o.x, o.y - 14, '#bfe6ff', 8); continue; }
          pr.life = 0; spawnSparkles(pr.x, pr.y - pr.h, '#ffa23a', 18); break;
        }
      }
    } else {
      const p = player();
      if (!gameOver && Math.hypot(p.x - pr.x, (p.y - pr.y) * 1.4) < 18) {
        hurtPlayer(Math.round(rand(...pr.dmg)), pr.x - pr.vx, pr.y - pr.vy);
        pr.life = 0; spawnSparkles(pr.x, pr.y - pr.h, '#c9a3ff', 12);
      }
    }
    // 撞到房屋/墙体：连续 0.05 秒处在不可走区域才算撞上，路边的花坛不挡
    pr.wallT = walkable(pr.x, pr.y) ? 0 : (pr.wallT || 0) + dt;
    if (pr.life > 0 && pr.wallT > 0.05) { pr.life = 0; spawnSparkles(pr.x, pr.y - pr.h, pr.color || '#bfe6ff', 10); }
  }
  for (let i = projectiles.length - 1; i >= 0; i--) if (projectiles[i].life <= 0) projectiles.splice(i, 1);
}

// ---------- HUD ----------
let hudCache = '', atkIconKey = '';
const WEAPON_ICONS = {
  // 诺亚：短剑
  noah: `<svg viewBox="0 0 48 48"><g transform="rotate(45 24 24)">
    <path d="M24 2l4.5 6v22h-9V8z" fill="#eef3f8" stroke="#2d2118" stroke-width="2" stroke-linejoin="round"/>
    <path d="M24 6v23" stroke="#b9c6d4" stroke-width="2"/>
    <rect x="13" y="29.5" width="22" height="5" rx="2" fill="#f2c14e" stroke="#2d2118" stroke-width="2"/>
    <rect x="21" y="34.5" width="6" height="8" fill="#7a4a26" stroke="#2d2118" stroke-width="2"/>
    <circle cx="24" cy="44.5" r="3" fill="#f2c14e" stroke="#2d2118" stroke-width="2"/></g></svg>`,
  // 塞西莉亚：琥珀法杖
  cecilia: `<svg viewBox="0 0 48 48"><g transform="rotate(35 24 24)">
    <rect x="21.5" y="16" width="5" height="31" rx="2.5" fill="#8a5a32" stroke="#2d2118" stroke-width="2"/>
    <path d="M15 14c0-6 4-10 9-10s9 4 9 10" fill="none" stroke="#f2c14e" stroke-width="3.2" stroke-linecap="round"/>
    <circle cx="24" cy="11" r="9" fill="#ffb347" opacity=".35"/>
    <circle cx="24" cy="11" r="6" fill="#ffa62b" stroke="#2d2118" stroke-width="2"/>
    <circle cx="22" cy="9" r="2" fill="#fff3c4"/></g></svg>`,
};
function updateHud() {
  const parts = party.map((a, i) => {
    const c = CHARS[a.key], pct = Math.max(0, a.hp / a.maxHp * 100);
    const level = growthLevel(a.key);
    const status = a.dead ? `倒下 ${Math.ceil(a.revive)}s` : `${Math.ceil(a.hp)}/${a.maxHp}`;
    return `<div class="card pc${i === leader ? ' on' : ''}${a.dead ? ' down' : ''}">` +
      `<div class="row"><b style="color:${c.color}">${i === leader ? '<span class="lead">▶</span>' : ''}${c.name} <em>Lv.${level.level}</em></b><small>${status}</small></div>` +
      `<div class="bar"><i style="width:${pct.toFixed(1)}%;background:${pct > 50 ? '#7ed957' : pct > 25 ? '#f2c94c' : '#eb5757'}"></i></div></div>`;
  }).join('');
  const mini = (ENABLE_ENEMIES ? `<div class="card">击败 <b>${kills}</b></div><div class="card">金币 <b>${coins}</b></div>` : '') +
    (buffs.power > 0 ? `<div class="card" style="color:#ff9a4a">力量×1.5 <b>${Math.ceil(buffs.power)}s</b></div>` : '') +
    (buffs.haste > 0 ? `<div class="card" style="color:#7ee0c8">疾风 <b>${Math.ceil(buffs.haste)}s</b></div>` : '');
  const html = parts + (mini ? `<div class="mini">${mini}</div>` : '');
  if (html !== hudCache) { hudCache = html; document.getElementById('hud').innerHTML = html; }
  // 攻击按钮显示当前队长的武器
  updateSkillBar();
  const key = player().key;
  if (atkIconKey !== key) { atkIconKey = key; document.getElementById('atk').innerHTML = WEAPON_ICONS[key]; }
}

// ---------- 绘制 ----------
function drawShadow(x, y, w) {
  ctx.fillStyle = 'rgba(30, 20, 10, 0.28)';
  ctx.beginPath(); ctx.ellipse(x, y, w, w * 0.38, 0, 0, Math.PI * 2); ctx.fill();
}

function drawActor(a) {
  const c = CHARS[a.key];
  let img, sx, sy;
  const heading = a.state === 'attack' || a.state === 'roll' ? a.dir : a.heading;
  const diagonal = DIAG_ROWS[heading], flip = LEFT_HEADINGS.has(heading);
  if (a.state === 'attack') { img = images[a.key + '_attack']; sx = Math.min(a.frame, 3) * CELL; sy = ROW[a.dir] * CELL; }
  else if (diagonal !== undefined) { img = images[a.key + '_diag']; sx = (a.state === 'walk' ? a.frame : 1) * CELL; sy = diagonal * CELL; }
  else if (a.state === 'walk') { img = images[a.key + '_walk']; sx = a.frame * CELL; sy = ROW[heading] * CELL; }
  else { img = images[a.key + '_idle']; sx = ROW[heading] * CELL; sy = 0; }
  const s = SPRITE_SCALE;
  // 闪避残影
  for (const gh of a.ghosts) {
    ctx.save(); ctx.globalAlpha = gh.life * 1.5; ctx.translate(gh.x, gh.y);
    if (flip) ctx.scale(-1, 1);
    ctx.filter = 'brightness(1.8) opacity(0.5)';
    ctx.drawImage(img, sx, sy, CELL, CELL, -FOOT_X * s, -FOOT_Y * s, CELL * s, CELL * s);
    ctx.restore();
  }
  drawShadow(a.x, a.y, 17);
  if (a.shield > 0 && !a.dead) {
    ctx.save();
    ctx.strokeStyle = '#81eaff'; ctx.lineWidth = 2;
    ctx.globalAlpha = 0.55 + Math.sin(performance.now() / 270) * 0.18;
    ctx.beginPath(); ctx.ellipse(a.x, a.y - 26, 27, 32, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  ctx.save();
  if (a.dead) ctx.globalAlpha = 0.35;
  else if (a.inv > 0 && a.state !== 'roll' && a === player() && Math.floor(a.inv * 16) % 2) ctx.globalAlpha = 0.45;
  ctx.translate(a.x, a.y);
  if (flip) ctx.scale(-1, 1);
  ctx.imageSmoothingEnabled = true;
  if (a.hurt > 0) ctx.filter = 'sepia(1) saturate(6) hue-rotate(-40deg) brightness(1.1)'; // 受伤泛红
  ctx.drawImage(img, sx, sy, CELL, CELL, -FOOT_X * s, -FOOT_Y * s, CELL * s, CELL * s);
  ctx.restore();
  if (a === player() && !gameOver) {
    ctx.fillStyle = c.color;
    ctx.beginPath();
    const by = a.y - 66 + Math.sin(performance.now() / 250) * 2;
    ctx.moveTo(a.x - 5, by); ctx.lineTo(a.x + 5, by); ctx.lineTo(a.x, by + 6); ctx.closePath(); ctx.fill();
  }
}

function drawEnemy(e) {
  const T = ENEMY_TYPES[e.type], img = images[T.sheet];
  let col = 0;
  if (e.state === 'windup') col = 3;
  else if (e.state === 'lunge' || e.strikeT > 0) col = 4;
  else if (e.moving) col = 1 + (Math.floor(e.animT * 6) % 2);
  let s = T.scale;
  if (e.spawnIn > 0) s *= 1 - e.spawnIn / 0.5;
  const hover = T.fly ? 10 + Math.sin(e.animT * 4) * 3 : 0;
  ctx.save();
  ctx.globalAlpha = e.state === 'dying' ? Math.max(0, e.fade) : 1;
  drawShadow(e.x, e.y, T.w * (T.fly ? 0.7 : 1.1));
  ctx.translate(e.x, e.y - hover);
  if (e.dir === 'left') ctx.scale(-1, 1);
  if (e.flash > 0) ctx.filter = 'brightness(2.6)';
  else if (e.state === 'windup' && Math.floor(performance.now() / 90) % 2) ctx.filter = 'sepia(1) saturate(5) hue-rotate(-35deg)'; // 蓄力闪红
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(img, col * MON_CELL, ROW[e.dir] * MON_CELL, MON_CELL, MON_CELL, -MON_FOOT_X * s, -MON_FOOT_Y * s, MON_CELL * s, MON_CELL * s);
  ctx.restore();
  if (e.state !== 'dying' && e.hp < e.maxHp) {
    const bw = Math.max(26, T.w * 2), by = e.y - hover - T.h * T.scale - 8;
    ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(e.x - bw / 2 - 1, by, bw + 2, 5);
    ctx.fillStyle = '#eb5757'; ctx.fillRect(e.x - bw / 2, by + 1, bw * e.hp / e.maxHp, 3);
  }
}

function drawRing(r) {
  const k = r.t / r.life;
  ctx.save();
  ctx.globalAlpha = 1 - k;
  ctx.strokeStyle = r.color; ctx.lineWidth = 4 * (1 - k) + 1;
  ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r * (0.3 + 0.7 * k), r.r * (0.3 + 0.7 * k) * 0.6, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = r.color; ctx.globalAlpha = (1 - k) * 0.18; ctx.fill();
  ctx.restore();
}

// 森林树冠：画在角色之上；在角色（以及附近怪物）头顶挖一个渐变透明的洞，躲在树下也看得见
let canopyCanvas = null, cctx = null, props = null;
function drawCanopy(tf) {
  const C = MAP.canopy, img = images.canopy;
  if (!C || !img) return;
  const k = MAP.scale, x0 = (C.x || 0) * k, y0 = C.y * k, vw = viewW / zoom, vh = viewH / zoom;
  if (cam.y + vh < y0) return;
  if (!canopyCanvas || canopyCanvas.width !== canvas.width || canopyCanvas.height !== canvas.height) {
    canopyCanvas = document.createElement('canvas'); canopyCanvas.width = canvas.width; canopyCanvas.height = canvas.height;
    cctx = canopyCanvas.getContext('2d');
  }
  cctx.setTransform(1, 0, 0, 1, 0, 0); cctx.clearRect(0, 0, canopyCanvas.width, canopyCanvas.height);
  cctx.setTransform(...tf); cctx.imageSmoothingEnabled = false;
  const sx0 = Math.max(0, Math.floor((cam.x - x0) / k) - 2), sy0 = Math.max(0, Math.floor((cam.y - y0) / k) - 2);
  const sx1 = Math.min(img.width, Math.ceil((cam.x + vw - x0) / k) + 2), sy1 = Math.min(img.height, Math.ceil((cam.y + vh - y0) / k) + 2);
  if (sx1 <= sx0 || sy1 <= sy0) return;
  cctx.drawImage(img, sx0, sy0, sx1 - sx0, sy1 - sy0, x0 + sx0 * k, y0 + sy0 * k, (sx1 - sx0) * k, (sy1 - sy0) * k);
  cctx.globalCompositeOperation = 'destination-out';
  const hole = (x, y, r, a) => {
    const g = cctx.createRadialGradient(x, y, r * 0.25, x, y, r);
    g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    cctx.fillStyle = g; cctx.beginPath(); cctx.arc(x, y, r, 0, Math.PI * 2); cctx.fill();
  };
  for (const a of party) if (a.y > y0 - 80) hole(a.x, a.y - 30, 64, 0.8);
  const p = player();
  for (const e of enemies) if (e.y > y0 - 80 && dist(e, p) < 420) hole(e.x, e.y - 20, 44, 0.65);
  cctx.globalCompositeOperation = 'source-over';
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(canopyCanvas, 0, 0); ctx.restore();
}

function drawDummy(d) {
  if (d.dead && d.fade <= 0) return;
  ctx.save();
  ctx.globalAlpha = d.dead ? d.fade : 1;
  const sh = d.shake > 0 ? Math.sin(d.shake * 80) * 3 * (d.shake / 0.25) : 0;
  drawShadow(d.x, d.y, 15);
  ctx.translate(d.x + sh, d.y);
  if (d.dead) ctx.rotate((1 - d.fade) * 1.2);
  ctx.fillStyle = '#7a4d2a'; ctx.fillRect(-3, -40, 6, 40);
  ctx.fillStyle = '#5e3a1f'; ctx.fillRect(-3, -40, 2, 40);
  ctx.fillStyle = '#8a5a32'; ctx.fillRect(-18, -34, 36, 5);
  ctx.fillStyle = d.flash > 0 ? '#ffffff' : '#d9b45a';
  ctx.beginPath(); ctx.ellipse(0, -26, 11, 14, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8f6a28'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.strokeStyle = '#a8432f'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-10, -22); ctx.lineTo(10, -22); ctx.stroke();
  ctx.fillStyle = d.flash > 0 ? '#ffffff' : '#e6c983';
  ctx.beginPath(); ctx.arc(0, -46, 8, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8f6a28'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.strokeStyle = '#c23b2a'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(0, -46, 4, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
  if (!d.dead && d.hp < d.maxHp) {
    ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(d.x - 16, d.y - 64, 32, 5);
    ctx.fillStyle = '#f2c94c'; ctx.fillRect(d.x - 15, d.y - 63, 30 * d.hp / d.maxHp, 3);
  }
}

function drawProjectile(pr) {
  const x = pr.x, y = pr.y - pr.h, r = pr.r;
  if (pr.kind === 'wave') { // 月牙形剑气
    drawShadow(pr.x, pr.y, 8);
    ctx.save();
    ctx.globalAlpha = Math.min(1, pr.life / 0.12) * 0.95;
    ctx.translate(x, y); ctx.rotate(pr.ang); ctx.lineCap = 'round';
    const grow = 1 + 0.45 * (1 - pr.life / pr.maxLife);
    ctx.scale(grow, grow);
    ctx.beginPath(); ctx.arc(-10, 0, 20, -1.2, 1.2);
    ctx.lineWidth = 11; ctx.strokeStyle = 'rgba(80,160,255,0.35)'; ctx.stroke();
    ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(150,210,255,0.95)'; ctx.stroke();
    ctx.lineWidth = 2.4; ctx.strokeStyle = '#ffffff'; ctx.stroke();
    ctx.restore();
    return;
  }
  drawShadow(pr.x, pr.y, r * 0.5);
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  if (pr.team === 'player') {
    g.addColorStop(0, 'rgba(255,255,220,1)'); g.addColorStop(0.35, 'rgba(255,190,70,0.95)'); g.addColorStop(1, 'rgba(255,90,20,0)');
  } else {
    g.addColorStop(0, 'rgba(250,240,255,1)'); g.addColorStop(0.4, 'rgba(180,130,240,0.95)'); g.addColorStop(1, 'rgba(110,60,190,0)');
  }
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

function render() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#1d1a17'; ctx.fillRect(0, 0, viewW, viewH);
  const sx = cam.shake > 0 ? rand(-2, 2) : 0, sy = cam.shake > 0 ? rand(-2, 2) : 0;
  const tf = [dpr * zoom, 0, 0, dpr * zoom, (-cam.x + sx) * dpr * zoom, (-cam.y + sy) * dpr * zoom];
  ctx.setTransform(...tf);
  ctx.imageSmoothingEnabled = false;
  if (MAP.tiles) {
    const k = MAP.scale, right = cam.x + viewW / zoom, bottom = cam.y + viewH / zoom;
    for (const [i, t] of MAP.tiles.entries()) {
      const x = t.x * k, y = t.y * k, w = 1280 * k, h = 720 * k;
      if (x+w < cam.x || y+h < cam.y || x > right || y > bottom) continue;
      ctx.drawImage(images['tile' + i], x, y, w, h);
    }
  } else ctx.drawImage(images.map, 0, 0, MAP_W, MAP_H);

  const list = [];
  for (const d of dummies) list.push({ y: d.y, draw: () => drawDummy(d) });
  for (const e of enemies) list.push({ y: e.y, draw: () => drawEnemy(e) });
  for (const n of npcs) list.push({ y: n.y, draw: () => drawNpc(n) });
  for (const r of rings) list.push({ y: r.y + 10, draw: () => drawRing(r) });
  for (const a of party) list.push({ y: a.y, draw: () => drawActor(a) });
  for (const pr of projectiles) list.push({ y: pr.y, draw: () => drawProjectile(pr) });
  for (const d of drops) list.push({ y: d.y - 1, draw: () => drawDrop(d) });
  const k = MAP.scale;
  for (const [x0, y0, x1, y1, base] of MAP.occluders) list.push({ y: base * k, draw: () => {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(images.map, x0, y0, x1 - x0, y1 - y0, x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k);
  } });
  if (props) {
    // 城门、房子：在视野内的才排序；人走到后面时直接盖住人（屋顶叠在人物上面）
    const vx0 = cam.x / k, vy0 = cam.y / k, vx1 = (cam.x + viewW / zoom) / k, vy1 = (cam.y + viewH / zoom) / k;
    for (const [ax, ay, w, h, wx, wy, base] of props) {
      if (wx > vx1 || wx + w < vx0 || wy > vy1 || wy + h < vy0) continue;
      list.push({ y: base * k, draw: () => {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(images.props, ax, ay, w, h, wx * k, wy * k, w * k, h * k);
      } });
    }
  }
  list.sort((a, b) => a.y - b.y);
  for (const o of list) o.draw();
  drawCanopy(tf);
  for (const n of npcs) drawNpcLabel(n);

  for (const pt of particles) {
    ctx.globalAlpha = 1 - pt.t / pt.life;
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (const fl of floaters) {
    ctx.globalAlpha = Math.min(1, 2 * (1 - fl.t / 0.9));
    ctx.lineWidth = 3; ctx.strokeStyle = '#3a1d0e';
    ctx.strokeText(fl.text, fl.x, fl.y); ctx.fillStyle = fl.color; ctx.fillText(fl.text, fl.x, fl.y);
  }
  ctx.globalAlpha = 1;
  // 低血量时屏幕边缘泛红
  const p = player();
  if (!p.dead && p.hp / p.maxHp < 0.3) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = ctx.createRadialGradient(viewW / 2, viewH / 2, Math.min(viewW, viewH) * 0.35, viewW / 2, viewH / 2, Math.max(viewW, viewH) * 0.75);
    g.addColorStop(0, 'rgba(200,0,0,0)'); g.addColorStop(1, `rgba(200,0,0,${0.25 + Math.sin(performance.now() / 200) * 0.08})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, viewW, viewH);
  }
}

// ---------- 主循环 ----------
let last = 0;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0);
  last = now;
  if (!settingsOpen && !growthOpen) update(dt);
  render();
  requestAnimationFrame(loop);
}

(async function start() {
  const list = { walk: MAP.walk };
  if (MAP.tiles) MAP.tiles.forEach((t, i) => { list['tile' + i] = t.src; });
  else list.map = MAP.img;
  if (MAP.enemy) list.enemy = MAP.enemy;
  if (MAP.canopy) list.canopy = MAP.canopy.img;
  if (MAP.props) list.props = MAP.props.img;
  for (const t of Object.values(ENEMY_TYPES)) list[t.sheet] = 'assets/' + t.sheet + '.png';
  for (const n of NPC_DEFS) list['npc_' + n.key] = 'assets/npc_' + n.key + '.png';
  for (const [k, c] of Object.entries(CHARS)) {
    list[k + '_diag'] = 'assets/' + k + '_diag_v1.png';
    list[k + '_walk'] = c.walk; list[k + '_attack'] = c.attack;
    if (c.idleSheet) list[k + '_idle'] = c.idleSheet;
  }
  try {
    await Promise.all(Object.entries(list).map(async ([k, src]) => { images[k] = await loadImage(src); }));
  } catch (e) {
    document.getElementById('loading').textContent = e.message;
    return;
  }
  loadWalkGrid(images.walk, images.enemy);
  if (MAP.props) props = await fetch(MAP.props.json).then(r => r.json()).catch(() => null);
  document.getElementById('loading').remove();
  setupGrowthUI();
  reset();
  const p = player();
  cam.x = p.x - viewW / zoom / 2; cam.y = p.y - viewH / zoom / 2;
  requestAnimationFrame(t => { last = t; requestAnimationFrame(loop); });
})();

window.__game = { get props() { return props; }, set props(v) { props = v; }, cam, get zoom() { return zoom; }, walkable, enemyWalkable, hitsWorld, get map() { return MAP; }, get npcs() { return npcs; }, spawnEnemy, get drops() { return drops; }, get coins() { return coins; }, buffs, get party() { return party; }, get enemies() { return enemies; }, get leader() { return leader; }, get kills() { return kills; }, hurtPlayer };

// ---------- 设置 / 网页应用 ----------
let settingsOpen = false;
function toggleSettings(open = !settingsOpen) {
  settingsOpen = open;
  document.getElementById('settings').classList.toggle('open', open);
  keys.clear(); touchMove.x = touchMove.y = 0;
  if (open) document.getElementById('ver').textContent = '版本 ' + APP_VERSION;
}
const APP_VERSION = '2026.12.11';
document.getElementById('gear').addEventListener('click', () => toggleSettings(true));
document.getElementById('closeSet').addEventListener('click', () => toggleSettings(false));
document.getElementById('settings').addEventListener('click', e => { if (e.target.id === 'settings') toggleSettings(false); });
document.getElementById('update').addEventListener('click', async () => {
  const btn = document.getElementById('update'), ver = document.getElementById('ver');
  btn.disabled = true; ver.textContent = '正在获取最新版本…';
  try {
    // 清掉离线缓存，让下次加载全部从网络拿最新文件
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.update().catch(() => {})));
    }
    if (window.caches) await Promise.all((await caches.keys()).map(k => caches.delete(k)));
    ver.textContent = '更新完成，正在重新加载…';
  } catch (e) {
    ver.textContent = '更新失败：' + e.message; btn.disabled = false; return;
  }
  setTimeout(() => location.reload(), 400);
});
// 注册离线缓存（在不支持或受限的环境里静默跳过）
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
