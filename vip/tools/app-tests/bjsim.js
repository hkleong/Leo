// server-only test of bjAct on the emulator: 3 players, bets, decisions, timeouts, settlement and chip movements
const FS = 'http://127.0.0.1:8089/v1/projects/imperialclub-53433/databases/(default)/documents';
const AU = 'http://127.0.0.1:9099';
const FN = 'http://127.0.0.1:5001/imperialclub-53433/asia-southeast1/bjAct';
const owner = { 'content-type': 'application/json', authorization: 'Bearer owner' };
const log = (...a) => console.log(...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = process.argv[2] || '3';
async function user(name, chips, nn) {
  const r = await (await fetch(AU + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: name + Date.now() + '@ex.com', password: 'abcdef', returnSecureToken: true }) })).json();
  await fetch(FS + '/users/' + r.localId, { method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { name: { stringValue: name }, pid: { stringValue: name.toUpperCase().slice(0, 6) }, chips: { integerValue: String(chips) }, nn: { integerValue: String(nn) } } }) });
  return { name, uid: r.localId, tok: r.idToken };
}
const num = (v) => (v ? +(v.integerValue ?? v.doubleValue ?? 0) : 0);
async function acct(u) { const j = await (await fetch(FS + '/users/' + u.uid, { headers: owner })).json(); return { cc: num(j.fields.chips), nn: num(j.fields.nn), vipNet: num(j.fields.vipNet) }; }
async function act(u, action, extra) {
  const r = await fetch(FN, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + u.tok }, body: JSON.stringify({ data: { action, table: T, ...extra } }) });
  const j = await r.json(); if (j.error) log('  !', u.name, action, j.error.message); return j;
}
const dec = (v) => {
  if (!v) return null;
  if ('nullValue' in v) return null;
  if ('stringValue' in v) return v.stringValue; if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return +v.integerValue; if ('doubleValue' in v) return v.doubleValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(dec);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)]));
  if ('timestampValue' in v) return v.timestampValue;
  return null;
};
async function table() { const j = await (await fetch(FS + '/bjTables/' + T, { headers: owner })).json(); return j.fields ? dec({ mapValue: { fields: j.fields } }) : null; }
const cards = (c) => c.map((x) => x.r + x.s).join(' ');
const tot = (c) => { let t = 0, a = 0; for (const x of c) { t += x.r === 'A' ? 11 : ['10', 'J', 'Q', 'K'].includes(x.r) ? 10 : +x.r || 0; if (x.r === 'A') a++; } while (t > 21 && a) { t -= 10; a--; } return t; };
function show(t) {
  log(`  phase=${t.phase} round=${t.round} turn=${JSON.stringify(t.turn)} dealer=[${cards(t.dealer.c)}]${t.dealer.t ? ' =' + t.dealer.t : ''} shoeLeft=${t.shoeLeft}`);
  t.seats.forEach((s, i) => { if (s) log(`   seat ${i} ${s.n} bet=${s.bet} nnIn=${s.nnIn} ccIn=${s.ccIn}` + (s.hands ? ' hands: ' + s.hands.map((h) => `[${cards(h.c)}]=${tot(h.c)} ${h.st} b${h.b}${h.r != null ? ' r' + h.r : ''}`).join(' | ') : '') + (s.res != null ? ' res=' + s.res : '')); });
}
(async () => {
  const A = await user('ann', 3000, 200), B = await user('ben', 3000, 0), C = await user('cat', 3000, 50);
  const P = [A, B, C];
  await act(A, 'sit', { seat: 0 }); await act(B, 'sit', { seat: 2 }); await act(C, 'sit', { seat: 4 });
  let bad = 0, splits = 0, doubles = 0, bjs = 0, dealerBJ = 0;
  for (let round = 0; round < +(process.argv[3] || 10); round++) {
    const before = {}; for (const u of P) before[u.uid] = await acct(u);
    for (const u of P) await act(u, 'bet', { amount: 10 + 10 * Math.floor(Math.random() * 10) });
    await sleep(4300); await act(A, 'tick');
    let t = await table();
    for (let k = 0; k < 30 && t.phase === 'play'; k++) {
      const s = t.seats[t.turn.s], h = s.hands[t.turn.h], u = P.find((x) => x.uid === s.uid), pt = tot(h.c);
      const pair = h.c.length === 2 && (h.c[0].r === h.c[1].r);
      const r = Math.random();
      const a = pair && s.hands.length === 1 && r < 0.7 ? 'split' : h.c.length === 2 && r < 0.25 ? 'double' : pt < 16 && r < 0.8 ? 'hit' : 'stand';
      if (a === 'split') splits++; if (a === 'double') doubles++;
      await act(u, a); t = await table();
    }
    if (t.phase !== 'done') { log('round', round, 'not done:', t.phase); show(t); bad++; break; }
    if (t.dealer.bj) dealerBJ++;
    for (const u of P) {
      const now = await acct(u), s = t.seats.find((x) => x && x.uid === u.uid);
      if (s.hands && s.hands.some((h) => h.st === 'bj')) bjs++;
      const d = Math.round(((now.cc + now.nn) - (before[u.uid].cc + before[u.uid].nn)) * 100) / 100;
      if (d !== s.res) { bad++; log('MISMATCH round', round, u.name, d, s.res); show(t); }
      if (now.cc < 0 || now.nn < 0) { bad++; log('NEGATIVE', u.name, JSON.stringify(now)); }
    }
    if (round < 3 || t.seats.some((s) => s && s.hands && s.hands.length > 1)) show(t);
    await sleep(Math.max(0, t.deadline - Date.now()) + 300); await act(B, 'tick');
  }
  log('done: problems', bad, '| splits', splits, 'doubles', doubles, 'player BJ', bjs, 'dealer BJ', dealerBJ);
})();
