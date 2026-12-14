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
  const A = await user('alice', 1000, 30), B = await user('bob', 500, 0), C = await user('carl', 300, 0);
  const before = { A: await acct(A), B: await acct(B), C: await acct(C) };
  log('before', JSON.stringify(before));
  // sit
  await act(A, 'sit', { seat: 1 }); await act(B, 'sit', { seat: 3 }); await act(C, 'sit', { seat: 3 });   // seat 3 taken -> error
  await act(C, 'sit', { seat: 4 });
  await act(A, 'hit');   // not your turn -> error
  await act(A, 'bet', { amount: 5 });   // under 50 min (table 3) -> error
  await act(A, 'bet', { amount: 100 }); await act(B, 'bet', { amount: 60 });
  await act(C, 'bet', { amount: 50 }); await act(C, 'clear'); await act(C, 'bet', { amount: 80 });
  let t = await table(); show(t);
  log('A after bet', JSON.stringify(await acct(A)), '(30 NN used first, then 70 CC)');
  // everyone bet -> deal 4 s later
  await sleep(4500); await act(A, 'tick'); t = await table(); show(t);
  // play: each in turn; basic strategy-ish
  for (let k = 0; k < 20 && t.phase === 'play'; k++) {
    const s = t.seats[t.turn.s], h = s.hands[t.turn.h], u = [A, B, C].find((x) => x.uid === s.uid), pt = tot(h.c);
    const pair = h.c.length === 2 && h.c[0].r === h.c[1].r;
    const a = pair && ['A', '8'].includes(h.c[0].r) && s.hands.length === 1 ? 'split' : h.c.length === 2 && (pt === 10 || pt === 11) ? 'double' : pt < 17 ? 'hit' : 'stand';
    if (u === C && k > 3) { log('  carl waits out his turn'); await sleep(15500); await act(A, 'tick'); }
    else { log('  ' + u.name + ' ' + a); await act(u, a); }
    t = await table();
  }
  show(t);
  for (const [k, u] of Object.entries({ A, B, C })) {
    const now = await acct(u), s = t.seats.find((x) => x && x.uid === u.uid);
    const d = (now.cc + now.nn) - (before[k].cc + before[k].nn);
    log(k, 'chips', JSON.stringify(now), 'change', d, 'seat res', s && s.res, d === (s && s.res) ? 'OK' : 'MISMATCH');
  }
  log('wins', JSON.stringify(t.wins));
  // next round opens after the results
  await sleep(Math.max(0, t.deadline - Date.now()) + 300); await act(B, 'tick'); t = await table(); log('next:', t.phase, 'round', t.round, 'bets', t.seats.map((s) => s && s.bet));
  await act(A, 'leave'); t = await table(); log('after alice leaves', t.seats.map((s) => s && s.n));
})();
