'use strict';

// 经验与背包只存在当前浏览器。旧版没有存档，无需迁移。
const GROWTH_KEY = 'lantern-town:progression:v1';
const EQUIP_SLOTS = { weapon: '武器', armor: '护甲', charm: '饰品' };
const SHOP_GEAR = {
  ironSword:   { name: '铁匠长剑', slot: 'weapon', hero: 'noah', atk: 5, rarity: '良品' },
  frostSword:  { name: '霜牙剑', slot: 'weapon', hero: 'noah', atk: 9, rarity: '稀有' },
  amberStaff:  { name: '余烬法杖', slot: 'weapon', hero: 'cecilia', atk: 5, rarity: '良品' },
  moonStaff:   { name: '月纹法杖', slot: 'weapon', hero: 'cecilia', atk: 9, rarity: '稀有' },
  leather:     { name: '巡林皮甲', slot: 'armor', hp: 18, def: 2, rarity: '良品' },
  stoneArmor:  { name: '玄岩胸甲', slot: 'armor', hp: 32, def: 4, rarity: '稀有' },
  sporeCharm:  { name: '星孢护符', slot: 'charm', hp: 12, atk: 3, rarity: '良品' },
  crystalCharm:{ name: '蜜晶吊坠', slot: 'charm', hp: 20, atk: 5, rarity: '稀有' },
};
const GEAR_BY_MON = {
  slime: ['crystalCharm', 'ironSword'], sporeling: ['sporeCharm', 'amberStaff'],
  wolf: ['frostSword', 'leather'], moth: ['moonStaff', 'sporeCharm'], golem: ['stoneArmor', 'crystalCharm'],
};
const XP_BY_MON = { slime: 18, sporeling: 16, wolf: 24, moth: 22, golem: 45 };
const MAX_LEVEL = 30, MAX_XP = 100000;
const xpNext = level => 36 + (level - 1) * 24;
const HERO_KEYS = ['noah', 'cecilia'];
const GROWTH = readGrowth();
let growthOpen = false, growthHero = 'noah', skillPressed = -1;

function readGrowth() {
  const p = { owned: [], heroes: { noah: { xp: 0, equip: {} }, cecilia: { xp: 0, equip: {} } }, reward: 0 };
  try {
    const src = JSON.parse(localStorage.getItem(GROWTH_KEY));
    if (!src) return p;
    p.owned = [...new Set(Array.isArray(src.owned) ? src.owned.filter(id => Object.hasOwn(SHOP_GEAR, id)) : [])];
    p.reward = Number.isSafeInteger(src.reward) ? Math.min(1e6, Math.max(0, src.reward)) : 0;
    for (const key of HERO_KEYS) {
      const h = src.heroes?.[key];
      p.heroes[key].xp = Number.isSafeInteger(h?.xp) ? Math.min(MAX_XP, Math.max(0, h.xp)) : 0;
      for (const slot of Object.keys(EQUIP_SLOTS)) {
        const id = h?.equip?.[slot], item = p.owned.includes(id) && SHOP_GEAR[id];
        if (item?.slot === slot && (!item.hero || item.hero === key) &&
            !HERO_KEYS.some(other => Object.values(p.heroes[other].equip).includes(id))) p.heroes[key].equip[slot] = id;
      }
    }
  } catch {}
  return p;
}

function saveGrowth() {
  try { localStorage.setItem(GROWTH_KEY, JSON.stringify(GROWTH)); } catch {}
}
function growthLevel(key) {
  let level = 1, left = GROWTH.heroes[key].xp;
  while (level < MAX_LEVEL && left >= xpNext(level)) left -= xpNext(level++);
  return { level, left, next: level === MAX_LEVEL ? null : xpNext(level) };
}
function growthStats(key) {
  const { level } = growthLevel(key);
  const s = { hp: 8 * (level - 1), atk: 2 * (level - 1), def: Math.floor((level - 1) / 3) };
  for (const id of Object.values(GROWTH.heroes[key].equip)) {
    const it = SHOP_GEAR[id];
    for (const stat of ['hp', 'atk', 'def']) s[stat] += it[stat] ?? 0;
  }
  return s;
}
function syncGrowth(a, refill = false) {
  const old = a.maxHp;
  a.gear = growthStats(a.key);
  a.maxHp = CHARS[a.key].maxHp + a.gear.hp;
  if (!a.dead) a.hp = refill ? a.maxHp : Math.max(1, Math.min(a.maxHp, a.hp + a.maxHp - old));
}
function awardGrowth(enemy) {
  const xp = XP_BY_MON[enemy.type] ?? 15;
  GROWTH.reward++;
  for (const a of party) {
    const before = growthLevel(a.key).level;
    GROWTH.heroes[a.key].xp = Math.min(MAX_XP, GROWTH.heroes[a.key].xp + xp);
    const {level} = growthLevel(a.key);
    if (level > before) {
      syncGrowth(a, true);
      spawnSparkles(a.x, a.y - 26, '#fff29b', 30);
      floaters.push({ x: a.x, y: a.y - 84, color: '#fff29b', text: `升级！ Lv.${level}`, t: 0 });
    }
  }
  floaters.push({ x: enemy.x, y: enemy.y - 54, color: '#a9eaff', text: `+${xp} 队伍经验`, t: 0 });
  saveGrowth();
}

function chooseGearDrop(e) {
  const exclude = new Set([...GROWTH.owned, ...drops.map(d => d.item).filter(Boolean)]);
  // 第一件由首只怪物保底，之后怪物各有自己的掉落表。
  if (!GROWTH.owned.length && !drops.some(d => d.kind === 'gear')) return player().key === 'noah' ? 'ironSword' : 'amberStaff';
  const pool = GEAR_BY_MON[e.type].filter(id => !exclude.has(id));
  return pool.length && Math.random() < (ENEMY_TYPES[e.type].heavy ? 0.45 : 0.22)
    ? pool[Math.floor(Math.random() * pool.length)] : null;
}
function equipGear(key, id) {
  if (!HERO_KEYS.includes(key) || !GROWTH.owned.includes(id)) return;
  const item = SHOP_GEAR[id];
  if (item.hero && item.hero !== key) return;
  const worn = GROWTH.heroes[key].equip;
  if (worn[item.slot] === id) delete worn[item.slot];
  else {
    for (const other of HERO_KEYS) {
      if (GROWTH.heroes[other].equip[item.slot] === id) delete GROWTH.heroes[other].equip[item.slot];
    }
    worn[item.slot] = id;
  }
  party.forEach(a => syncGrowth(a));
  saveGrowth();
  drawGrowthPanel();
}

const SKILLS = {
  noah: [
    { name: '裂风斩', icon: '斩', lv: 1, cd: 4, color: '#bfe8ff', desc: '扫击前方扇形，对多个敌人造成伤害。' },
    { name: '破阵突刺', icon: '突', lv: 2, cd: 7, color: '#f4dca1', desc: '向前冲刺，途中穿击敌人，遇墙停下。' },
    { name: '守誓之盾', icon: '盾', lv: 3, cd: 13, color: '#82e7ef', desc: '给全队减伤 50%，持续 5 秒。' },
  ],
  cecilia: [
    { name: '流火三矢', icon: '火', lv: 1, cd: 4, color: '#ffad61', desc: '发出三枚扇形火弹。' },
    { name: '日轮法阵', icon: '阵', lv: 2, cd: 8, color: '#ffce76', desc: '在最近敌人脚下施法，短暂蓄力后爆发范围伤害。' },
    { name: '晨辉治愈', icon: '愈', lv: 3, cd: 14, color: '#a9ecb2', desc: '恢复全队生命，不能复活倒下的角色。' },
  ],
};

function growthNotify(a, msg, color = '#ffe0a8') {
  floaters.push({ x: a.x, y: a.y - 72, text: msg, t: 0, color });
}
function lineClear(x, y, tx, ty) {
  const n = Math.ceil(Math.hypot(tx - x, ty - y) / Math.min(3, WCELL * .75));
  for (let i = 1; i <= n; i++) if (!walkable(x + (tx - x) * i / n, y + (ty - y) * i / n)) return false;
  return true;
}
function aimSkill(a, range) {
  return targets().filter(o => !o.dead && o.state !== 'dying' && !(o.spawnIn > 0) &&
    dist(o, a) <= range && lineClear(a.x, a.y, o.x, o.y)).sort((x, y) => dist(x, a) - dist(y, a))[0];
}
function queueSkill(a, slot) {
  if (!a || a.dead || gameOver || a.state === 'roll' || a.state === 'attack') return;
  const s = SKILLS[a.key][slot];
  if (!s || a.skillCd[slot] > 0) return;
  if (growthLevel(a.key).level < s.lv) return growthNotify(a, `Lv.${s.lv} 解锁`);
  const target = aimSkill(a, a.key === 'noah' ? 125 : 300);
  if (target && !(slot === 2)) a.dir = dirFrom(target.x - a.x, target.y - a.y, a.dir);
  startAttack(a, [0, 0], target);
  a.skillCast = slot;
  a.skillCd[slot] = s.cd;
}
function effectRing(x, y, r, color, life = 0.5) {
  rings.push({ x, y, r, color, life, t: 0 });
}
function executeSkill(a, slot) {
  const s = SKILLS[a.key][slot];
  const hit = (o, range, x = a.x, y = a.y) => lineClear(x, y, o.x, o.y) &&
    damageTarget(o, rollDmg(range, a), x, y);
  const range = a.key === 'noah' ? (slot === 0 ? 110 : 140) : 285;
  const target = aimSkill(a, range);
  const [dx, dy] = DIRV[a.dir];
  const angle = target ? Math.atan2(target.y - a.y, target.x - a.x) : Math.atan2(dy, dx);
  const ux = Math.cos(angle), uy = Math.sin(angle);
  if (a.key === 'noah') {
    if (slot === 0) {
      for (const o of targets()) {
        const d = dist(a, o);
        if (d <= 108 && (d < 6 || ((o.x - a.x) * ux + (o.y - a.y) * uy) / d >= 0.35)) hit(o, [25, 34]);
      }
      effectRing(a.x + ux * 30, a.y + uy * 30, 78, s.color);
      for (let i = -3; i <= 3; i++) {
        const t = angle + i * 0.23;
        spawnSparkles(a.x + Math.cos(t) * 65, a.y + Math.sin(t) * 65 - 15, s.color, 4);
      }
    } else if (slot === 1) {
      const seen = new Set(), distance = target ? Math.min(128, Math.max(40, dist(a, target) - 12)) : 108;
      for (let i = 0; i < 22; i++) {
        for (const o of targets()) if (!seen.has(o) && dist(a, o) < 33 && hit(o, [30, 41])) seen.add(o);
        const stepx = ux * distance / 22, stepy = uy * distance / 22;
        if (blocked(a.x + stepx, a.y + stepy)) break;
        if (i % 3 === 0) {
          spawnSparkles(a.x, a.y - 14, s.color, 3);
          a.ghosts.push({x: a.x, y: a.y, life: 0.25});
        }
        a.x += stepx; a.y += stepy;
        if (a === player()) trail.push([a.x, a.y]);
      }
      a.inv = Math.max(a.inv, 0.25);
      effectRing(a.x, a.y, 45, s.color);
    } else {
      for (const ally of party) if (!ally.dead) {
        ally.shield = 5;
        effectRing(ally.x, ally.y, 48, s.color, 0.85);
        growthNotify(ally, '守护 · 减伤 50%', s.color);
      }
    }
  } else if (slot === 0) {
    for (const offset of [-0.32, 0, 0.32]) {
      const t = angle + offset, speed = 420;
      projectiles.push({team: 'player', owner: a, x: a.x, y: a.y, h: 27,
        vx: Math.cos(t) * speed, vy: Math.sin(t) * speed, speed, life: 0.88, dmg: [14, 20], r: 10, color: s.color});
    }
    spawnSparkles(a.x + ux * 18, a.y + uy * 18 - 22, s.color, 14);
  } else if (slot === 1) {
    let x = target ? target.x : a.x + ux * 82, y = target ? target.y : a.y + uy * 82;
    if (!lineClear(a.x, a.y, x, y)) { x = a.x; y = a.y; }
    sigils.push({x, y, t: 0.4, owner: a, color: s.color});
    effectRing(x, y, 95, s.color, 0.4);
  } else {
    for (const ally of party) if (!ally.dead) {
      const restored = Math.min(ally.maxHp - ally.hp, Math.round(ally.maxHp * 0.28) + 8);
      ally.hp += restored;
      growthNotify(ally, restored >= 1 ? `+${Math.round(restored)} HP` : '生命已满', s.color);
      effectRing(ally.x, ally.y, 58, s.color, 0.8);
      spawnSparkles(ally.x, ally.y - 30, s.color, 20);
    }
  }
  growthNotify(a, s.name, s.color);
}
function updateSigils(dt) {
  for (let i = sigils.length - 1; i >= 0; i--) {
    const z = sigils[i];
    z.t -= dt;
    if (z.t > 0) continue;
    for (const o of targets()) if (dist(o, z) <= 95 && lineClear(z.x, z.y, o.x, o.y)) {
      damageTarget(o, rollDmg([36, 46], z.owner), z.x, z.y);
    }
    effectRing(z.x, z.y, 106, z.color, 0.6);
    spawnSparkles(z.x, z.y - 12, z.color, 38);
    sigils.splice(i, 1);
  }
}

function toggleGrowth(open = !growthOpen) {
  if (!party || gameOver) return;
  growthOpen = open;
  if (open) {
    if (settingsOpen) toggleSettings(false);
    growthHero = player().key;
    drawGrowthPanel();
  }
  keys.clear(); touchMove.x = touchMove.y = 0;
  attackPressed = swapPressed = rollPressed = restartPressed = false; skillPressed = -1;
  document.getElementById('knob').style.transform = '';
  document.getElementById('growth').hidden = !open;
  const el = document.getElementById(open ? 'growthClose' : 'gearBag');
  el.focus({preventScroll: true});
}
function drawGrowthPanel() {
  const key = growthHero, p = GROWTH.heroes[key], stats = growthStats(key), prog = growthLevel(key);
  const body = document.getElementById('growthBody');
  const bonus = item => ['atk', 'hp', 'def'].filter(stat => item[stat]).map(stat => ({atk:'攻击',hp:'生命',def:'护甲'}[stat] + ' +' + item[stat])).join(' · ');
  body.innerHTML = `<nav aria-label="选择角色">${HERO_KEYS.map(k => `<button data-hero="${k}" aria-pressed="${k===key}">${CHARS[k].name}</button>`).join('')}</nav>
  <p class="growthSummary">Lv.${prog.level} <span>${prog.next === null ? '已满级' : `经验 ${prog.left}/${prog.next}`}</span><br>最大生命 ${CHARS[key].maxHp + stats.hp} · 额外攻击 +${stats.atk} · 护甲 ${stats.def}</p>
  <h4>已装备</h4><div class="equipSlots">${Object.entries(EQUIP_SLOTS).map(([s,label]) => `<div><small>${label}</small><br>${SHOP_GEAR[p.equip[s]]?.name || (s === 'weapon' ? (key === 'noah' ? '练习短剑' : '琥珀法杖') : '空')}</div>`).join('')}</div>
  <h4>背包 <small>同一件装备一次只能穿在一名角色身上</small></h4>
  <div class="equipItems">${GROWTH.owned.length ? GROWTH.owned.map(id => {
    const it = SHOP_GEAR[id], worn = p.equip[it.slot] === id;
    const other = HERO_KEYS.find(k => k !== key && GROWTH.heroes[k].equip[it.slot] === id);
    return `<div class="equipItem ${it.rarity === '稀有' ? 'rare' : ''}"><div><b>${it.name}</b> <small>${it.rarity} · ${bonus(it)}</small></div><button data-item="${id}" ${it.hero && it.hero !== key ? 'disabled' : ''}>${it.hero && it.hero !== key ? CHARS[it.hero].name + '专用' : worn ? '卸下' : other ? '转移' : '装备'}</button></div>`;
  }).join('') : '<p class="growthEmpty">去南门外的森林打怪，靠近掉落的装备即可拾取。</p>'}</div>
  <h4>技能</h4><div class="skillInfo">${SKILLS[key].map((s, i) => `<p><b>${i + 1} · ${s.name}</b> <small>${s.cd}秒冷却${prog.level < s.lv ? ` · Lv.${s.lv} 解锁` : ''}</small><br>${s.desc}</p>`).join('')}</div>`;
}
let growthBarCache = '';
function updateSkillBar() {
  const a = player(), level = growthLevel(a.key).level;
  const status = SKILLS[a.key].map((s, i) => level < s.lv ? 'Lv.' + s.lv : a.skillCd[i] > 0 ? Math.ceil(a.skillCd[i]) + '秒' : '');
  const stamp = a.key + ':' + status.join('|');
  if (stamp === growthBarCache) return;
  growthBarCache = stamp;
  SKILLS[a.key].forEach((s, i) => {
    const el = document.getElementById('skill' + i);
    el.innerHTML = `<kbd>${i + 1}</kbd><b>${s.icon}</b><small>${status[i] || s.name}</small>`;
    el.style.setProperty('--skillColor', s.color);
    el.setAttribute('aria-label', s.name + (status[i] ? ' ' + status[i] : ''));
    el.title = s.name + '：' + s.desc;
    el.disabled = !!status[i];
  });
}
function setupGrowthUI() {
  document.getElementById('gearBag').addEventListener('click', () => toggleGrowth(true));
  document.getElementById('growthClose').addEventListener('click', () => toggleGrowth(false));
  document.getElementById('growth').addEventListener('click', e => { if (e.target.id === 'growth') toggleGrowth(false); });
  document.getElementById('growthBody').addEventListener('click', e => {
    const hero = e.target.closest('[data-hero]')?.dataset.hero;
    if (HERO_KEYS.includes(hero)) { growthHero = hero; drawGrowthPanel(); document.querySelector('[data-hero="' + hero + '"]').focus(); }
    const item = e.target.closest('[data-item]')?.dataset.item;
    if (item) { equipGear(growthHero, item); document.querySelector('[data-item="' + item + '"]')?.focus(); }
  });
  for (let i = 0; i < 3; i++) document.getElementById('skill' + i).addEventListener('click', () => { skillPressed = i; });
}
