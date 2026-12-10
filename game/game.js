'use strict';
// ===== 小镇冒险：走动 + 攻击原型 =====
const MAP_W = 1672, MAP_H = 941;
const CELL = 160;              // 精灵表单元格尺寸
const FOOT_X = 80, FOOT_Y = 148; // 单元格内脚底锚点
const SPRITE_SCALE = 0.45;     // 角色在地图上的缩放
const ROW = { down: 0, right: 1, left: 1, up: 2 };
const DIRV = { down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] };

// 不可行走区域（地图像素坐标）：四个街区，花园中间小路可以进去
const SOLIDS = [
  [0, 0, 742, 407],        // 左上：旅馆 + 市集
  [926, 0, MAP_W, 407],    // 右上：教堂
  [0, 523, 338, 897],      // 左下：花园左侧
  [432, 523, 742, 897],    // 左下：花园右侧
  [338, 523, 432, 562],    // 花园顶墙
  [926, 523, MAP_W, 897],  // 右下：铁匠铺
];

const CHARS = {
  noah: {
    name: '诺亚', weapon: '短剑 · 挥砍', speed: 150, color: '#7fc8ff',
    walk: 'assets/noah_walk.png', attack: 'assets/noah_attack.png',
    atkFps: 14, hitFrame: 1, kind: 'melee', dmg: [12, 18],
  },
  cecilia: {
    name: '塞西莉亚', weapon: '琥珀法杖 · 火球', speed: 140, color: '#ffb347',
    walk: 'assets/cecilia_walk.png', attack: 'assets/cecilia_attack.png',
    atkFps: 10, hitFrame: 2, kind: 'ranged', dmg: [20, 28],
  },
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
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  viewW = window.innerWidth; viewH = window.innerHeight;
  canvas.width = Math.round(viewW * dpr); canvas.height = Math.round(viewH * dpr);
  // 竖直方向大约看到 520 像素的地图，且画面不小于地图
  zoom = Math.max(viewH / 520, viewW / MAP_W, viewH / MAP_H);
  zoom = Math.min(zoom, 3);
}
window.addEventListener('resize', resize);
resize();
const cam = { x: 0, y: 0, shake: 0 };

// ---------- 输入 ----------
const keys = new Set();
let attackPressed = false, swapPressed = false;
const touchMove = { x: 0, y: 0 };
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'tab'].includes(k)) e.preventDefault();
  if (e.repeat) { keys.add(k); return; }
  keys.add(k);
  if (k === 'j' || k === ' ' || k === 'k') attackPressed = true;
  if (k === 'q' || k === 'tab') swapPressed = true;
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

// 触屏：摇杆 + 按钮
(function setupTouch() {
  if (!('ontouchstart' in window) && !(navigator.maxTouchPoints > 0)) return;
  document.body.classList.add('touch');
  const stick = document.getElementById('stick'), knob = document.getElementById('knob');
  let id = null;
  const update = t => {
    const r = stick.getBoundingClientRect();
    let dx = t.clientX - (r.left + r.width / 2), dy = t.clientY - (r.top + r.height / 2);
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
  document.getElementById('swap').addEventListener('touchstart', e => { e.preventDefault(); swapPressed = true; });
})();

// ---------- 碰撞 ----------
const FOOT_HW = 11, FOOT_HH = 6; // 脚底碰撞盒半宽/半高
function blocked(x, y) {
  if (x - FOOT_HW < 4 || x + FOOT_HW > MAP_W - 4 || y - FOOT_HH < 30 || y + FOOT_HH > MAP_H - 2) return true;
  for (const [x0, y0, x1, y1] of SOLIDS) {
    if (x + FOOT_HW > x0 && x - FOOT_HW < x1 && y + FOOT_HH > y0 && y - FOOT_HH < y1) return true;
  }
  for (const d of dummies) {
    if (!d.dead && Math.hypot(d.x - x, (d.y - y) * 1.6) < 20) return true;
  }
  return false;
}

// ---------- 实体 ----------
function makeActor(key, x, y) {
  return { key, x, y, dir: 'down', state: 'idle', frame: 0, t: 0, hitDone: false, moving: false };
}

const dummies = [
  [835, 300], [600, 470], [1180, 470], [835, 680], [385, 700], [1400, 920],
].map(([x, y]) => ({ x, y, hp: 100, maxHp: 100, flash: 0, shake: 0, dead: false, respawn: 0, fade: 1 }));

const party = [makeActor('noah', 835, 470), makeActor('cecilia', 800, 470)];
let leader = 0;
const trail = []; // 领队走过的位置，跟随者沿此前进
const projectiles = [];
const particles = [];
const floaters = [];

function player() { return party[leader]; }
function follower() { return party[1 - leader]; }

function updateHud() {
  const c = CHARS[player().key];
  document.getElementById('who').innerHTML =
    `<b style="color:${c.color}">${c.name}</b><br>${c.weapon}`;
}

function swapLeader() {
  leader = 1 - leader;
  trail.length = 0;
  const f = follower();
  // 切换后原队长变成跟随者，站在原地
  f.state = 'idle'; f.moving = false;
  updateHud();
  spawnSparkles(player().x, player().y - 30, CHARS[player().key].color, 14);
}

function startAttack(a, [ix, iy]) {
  if (a.state === 'attack') return;
  if (Math.abs(ix) > 0.1 || Math.abs(iy) > 0.1) a.dir = dirFrom(ix, iy, a.dir);
  a.state = 'attack'; a.frame = 0; a.t = 0; a.hitDone = false;
}

function dirFrom(x, y, fallback) {
  if (Math.abs(x) < 0.01 && Math.abs(y) < 0.01) return fallback;
  return Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up');
}

function rand(a, b) { return a + Math.random() * (b - a); }

function damage(d, amount, fromX, fromY) {
  if (d.dead) return;
  d.hp -= amount; d.flash = 0.15; d.shake = 0.25;
  d.kx = Math.sign(d.x - fromX) || 0; d.ky = Math.sign(d.y - fromY) || 0;
  floaters.push({ x: d.x + rand(-8, 8), y: d.y - 58, text: String(amount), t: 0, color: amount >= 20 ? '#ffcf5a' : '#fff' });
  cam.shake = Math.max(cam.shake, 0.12);
  if (d.hp <= 0) {
    d.hp = 0; d.dead = true; d.respawn = 3; d.fade = 1;
    spawnSparkles(d.x, d.y - 30, '#e8c57a', 24);
  }
}

function doHit(a) {
  const c = CHARS[a.key];
  const [dx, dy] = DIRV[a.dir];
  if (c.kind === 'melee') {
    const hx = a.x + dx * 34, hy = a.y + dy * 28;
    for (const d of dummies) {
      if (Math.hypot(d.x - hx, (d.y - hy) * 1.2) < 42) damage(d, Math.round(rand(...c.dmg)), a.x, a.y);
    }
  } else {
    // 法杖顶端发射火球
    const ox = { down: 18, up: 14, left: -36, right: 36 }[a.dir];
    const oy = { down: 2, up: -40, left: -26, right: -26 }[a.dir];
    projectiles.push({ x: a.x + ox, y: a.y + 2 + (a.dir === 'up' ? -10 : 0), h: -oy + 2, vx: dx * 430, vy: dy * 430, life: 0.9, dmg: c.dmg });
  }
}

function spawnSparkles(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const ang = Math.random() * Math.PI * 2, sp = rand(30, 110);
    particles.push({ x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 30, life: rand(0.35, 0.7), t: 0, color, r: rand(1.5, 3) });
  }
}

// ---------- 更新 ----------
function updateActor(a, dt, ix, iy, isLeader) {
  const c = CHARS[a.key];
  if (a.state === 'attack') {
    a.t += dt;
    a.frame = Math.floor(a.t * c.atkFps);
    if (!a.hitDone && a.frame >= c.hitFrame) { a.hitDone = true; doHit(a); }
    if (a.frame >= 4) { a.state = 'idle'; a.frame = 0; a.t = 0; }
    return;
  }
  const moving = Math.abs(ix) > 0.05 || Math.abs(iy) > 0.05;
  if (moving) {
    a.dir = dirFrom(ix, iy, a.dir);
    if (isLeader) {
      const sp = c.speed * dt;
      const nx = a.x + ix * sp, ny = a.y + iy * sp;
      if (!blocked(nx, a.y)) a.x = nx;
      if (!blocked(a.x, ny)) a.y = ny;
    }
    a.state = 'walk';
    a.t += dt;
    a.frame = Math.floor(a.t * 8) % 4;
  } else {
    a.state = 'idle'; a.frame = 0; a.t = 0;
  }
}

function update(dt) {
  if (swapPressed) { swapPressed = false; swapLeader(); }
  const p = player();
  const [ix, iy] = inputVector();
  if (attackPressed) { attackPressed = false; startAttack(p, [ix, iy]); }
  const px = p.x, py = p.y;
  updateActor(p, dt, ix, iy, true);
  if (p.x !== px || p.y !== py) {
    trail.push([p.x, p.y]);
    if (trail.length > 400) trail.shift();
  }

  // 跟随者：保持距离，沿着领队的足迹走
  const f = follower();
  if (f.state !== 'attack') {
    const dist = Math.hypot(p.x - f.x, p.y - f.y);
    if (dist > 46 && trail.length) {
      let target = trail[0];
      for (let i = trail.length - 1; i >= 0; i--) {
        if (Math.hypot(trail[i][0] - p.x, trail[i][1] - p.y) >= 40) { target = trail[i]; break; }
      }
      const tx = target[0] - f.x, ty = target[1] - f.y, tl = Math.hypot(tx, ty);
      if (tl > 1) {
        const step = Math.min(tl, CHARS[f.key].speed * 1.15 * dt * (dist > 120 ? 1.8 : 1));
        f.x += tx / tl * step; f.y += ty / tl * step;
        updateActor(f, dt, tx / tl, ty / tl, false);
      } else updateActor(f, dt, 0, 0, false);
      // 丢弃跟随者已走过的足迹
      while (trail.length > 1 && Math.hypot(trail[0][0] - f.x, trail[0][1] - f.y) < 4) trail.shift();
    } else {
      updateActor(f, dt, 0, 0, false);
      if (f.state === 'idle' && dist < 60) f.dir = dirFrom(p.x - f.x, p.y - f.y, f.dir);
    }
  }

  // 火球
  for (const pr of projectiles) {
    pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.life -= dt;
    particles.push({ x: pr.x + rand(-3, 3), y: pr.y - pr.h + rand(-3, 3), vx: rand(-15, 15), vy: rand(-30, -5), life: 0.3, t: 0, color: Math.random() < 0.5 ? '#ffb347' : '#ff6a2a', r: rand(1.5, 3.5), flat: true });
    for (const d of dummies) {
      if (!d.dead && Math.hypot(d.x - pr.x, (d.y - pr.y) * 1.4) < 26) {
        damage(d, Math.round(rand(...pr.dmg)), pr.x - pr.vx, pr.y - pr.vy);
        pr.life = 0;
        spawnSparkles(pr.x, pr.y - pr.h, '#ffa23a', 18);
        break;
      }
    }
    for (const [x0, y0, x1, y1] of SOLIDS) {
      if (pr.life > 0 && pr.x > x0 && pr.x < x1 && pr.y > y0 + 10 && pr.y < y1 - 16) {
        pr.life = 0; spawnSparkles(pr.x, pr.y - pr.h, '#ffa23a', 10);
      }
    }
  }
  for (let i = projectiles.length - 1; i >= 0; i--) if (projectiles[i].life <= 0) projectiles.splice(i, 1);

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

  // 相机跟随
  const vw = viewW / zoom, vh = viewH / zoom;
  const tx = vw >= MAP_W ? (MAP_W - vw) / 2 : Math.min(Math.max(p.x - vw / 2, 0), MAP_W - vw);
  const ty = vh >= MAP_H ? (MAP_H - vh) / 2 : Math.min(Math.max(p.y - 30 - vh / 2, 0), MAP_H - vh);
  const k = 1 - Math.exp(-dt * 8);
  cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
}

// ---------- 绘制 ----------
function drawShadow(x, y, w) {
  ctx.fillStyle = 'rgba(30, 20, 10, 0.28)';
  ctx.beginPath(); ctx.ellipse(x, y, w, w * 0.38, 0, 0, Math.PI * 2); ctx.fill();
}

function drawActor(a) {
  const c = CHARS[a.key];
  const img = images[a.key + (a.state === 'attack' ? '_attack' : '_walk')];
  const col = Math.min(a.frame, 3), row = ROW[a.dir];
  const s = SPRITE_SCALE;
  drawShadow(a.x, a.y, 17);
  ctx.save();
  ctx.translate(a.x, a.y);
  if (a.dir === 'left') ctx.scale(-1, 1);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(img, col * CELL, row * CELL, CELL, CELL, -FOOT_X * s, -FOOT_Y * s, CELL * s, CELL * s);
  ctx.restore();
  if (a === player()) {
    ctx.fillStyle = c.color;
    ctx.beginPath();
    const by = a.y - 66 + Math.sin(performance.now() / 250) * 2;
    ctx.moveTo(a.x - 5, by); ctx.lineTo(a.x + 5, by); ctx.lineTo(a.x, by + 6); ctx.closePath(); ctx.fill();
  }
}

function drawDummy(d) {
  if (d.dead && d.fade <= 0) return;
  ctx.save();
  ctx.globalAlpha = d.dead ? d.fade : 1;
  const sh = d.shake > 0 ? Math.sin(d.shake * 80) * 3 * (d.shake / 0.25) : 0;
  drawShadow(d.x, d.y, 15);
  ctx.translate(d.x + sh, d.y);
  if (d.dead) ctx.rotate((1 - d.fade) * 1.2);
  // 木桩
  ctx.fillStyle = '#7a4d2a'; ctx.fillRect(-3, -40, 6, 40);
  ctx.fillStyle = '#5e3a1f'; ctx.fillRect(-3, -40, 2, 40);
  // 横杆
  ctx.fillStyle = '#8a5a32'; ctx.fillRect(-18, -34, 36, 5);
  // 稻草身体
  ctx.fillStyle = d.flash > 0 ? '#ffffff' : '#d9b45a';
  ctx.beginPath(); ctx.ellipse(0, -26, 11, 14, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8f6a28'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.strokeStyle = '#a8432f'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-10, -22); ctx.lineTo(10, -22); ctx.stroke();
  // 头
  ctx.fillStyle = d.flash > 0 ? '#ffffff' : '#e6c983';
  ctx.beginPath(); ctx.arc(0, -46, 8, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8f6a28'; ctx.lineWidth = 1.5; ctx.stroke();
  // 靶心
  ctx.strokeStyle = '#c23b2a'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(0, -46, 4, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#c23b2a'; ctx.fillRect(-1, -47, 2, 2);
  ctx.restore();
  // 血条
  if (!d.dead && d.hp < d.maxHp) {
    ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(d.x - 16, d.y - 64, 32, 5);
    ctx.fillStyle = d.hp > 50 ? '#7ed957' : d.hp > 25 ? '#f2c94c' : '#eb5757';
    ctx.fillRect(d.x - 15, d.y - 63, 30 * d.hp / d.maxHp, 3);
  }
}

function drawProjectile(pr) {
  const x = pr.x, y = pr.y - pr.h;
  drawShadow(pr.x, pr.y, 7);
  const g = ctx.createRadialGradient(x, y, 0, x, y, 14);
  g.addColorStop(0, 'rgba(255,255,220,1)');
  g.addColorStop(0.35, 'rgba(255,190,70,0.95)');
  g.addColorStop(1, 'rgba(255,90,20,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2); ctx.fill();
}

function render() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#1d1a17'; ctx.fillRect(0, 0, viewW, viewH);
  const sx = cam.shake > 0 ? rand(-2, 2) : 0, sy = cam.shake > 0 ? rand(-2, 2) : 0;
  ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, -cam.x * dpr * zoom + sx * dpr, -cam.y * dpr * zoom + sy * dpr);

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(images.town, 0, 0);

  // 按脚底 y 排序绘制
  const list = [];
  for (const d of dummies) list.push({ y: d.y, draw: () => drawDummy(d) });
  for (const a of party) list.push({ y: a.y, draw: () => drawActor(a) });
  for (const pr of projectiles) list.push({ y: pr.y, draw: () => drawProjectile(pr) });
  list.sort((a, b) => a.y - b.y);
  for (const o of list) o.draw();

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
}

// ---------- 主循环 ----------
let last = 0;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0);
  last = now;
  update(dt);
  render();
  requestAnimationFrame(loop);
}

(async function start() {
  const list = { town: 'assets/town.webp' };
  for (const [k, c] of Object.entries(CHARS)) { list[k + '_walk'] = c.walk; list[k + '_attack'] = c.attack; }
  try {
    await Promise.all(Object.entries(list).map(async ([k, src]) => { images[k] = await loadImage(src); }));
  } catch (e) {
    document.getElementById('loading').textContent = e.message;
    return;
  }
  document.getElementById('loading').remove();
  updateHud();
  const p = player();
  cam.x = p.x - viewW / zoom / 2; cam.y = p.y - viewH / zoom / 2;
  requestAnimationFrame(t => { last = t; requestAnimationFrame(loop); });
})();

// 调试用：在控制台查看状态
window.__game = { party, dummies, projectiles, get leader() { return leader; } };
