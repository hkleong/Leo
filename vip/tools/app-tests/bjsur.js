// server-only test of bjAct on the emulator: 3 players, bets, decisions, timeouts, settlement and chip movements
const FS = 'http://127.0.0.1:8089/v1/projects/imperialclub-53433/databases/(default)/documents';
const AU = 'http://127.0.0.1:9099';
const FN = 'http://127.0.0.1:5001/imperialclub-53433/asia-southeast1/bjAct';
const owner = { 'content-type': 'application/json', authorization: 'Bearer owner' };
const log = (...a) => console.log(...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = '1';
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
  await fetch(FS + '/bjTables/1', { method: 'DELETE', headers: owner }); await fetch(FS + '/bjPriv/1', { method: 'DELETE', headers: owner });
  const A = await user('sur' + Date.now() % 1e5, 500, 0);
  await act(A, 'sit', { seat: 2 });
  let done = 0, tried = 0;
  while (done < 3 && tried < 8) {
    tried++;
    const a0 = await acct(A);
    await act(A, 'bet', { amount: 10 });
    await sleep(4500); await act(A, 'tick');
    let t = await table();
    if (t.phase !== 'play') { log('round ended at deal (blackjack)'); show(t); await sleep(5500); await act(A, 'tick'); continue; }
    const h = t.seats[2].hands[0];
    if (tried === 1) { await act(A, 'hit'); t = await table(); if (t.phase === 'play') { log('surrender after a hit (should fail):'); await act(A, 'surrender'); await act(A, 'stand'); } show(await table()); await sleep(9000); await act(A, 'tick'); continue; }
    log('hand', cards(h.c), '→ surrender');
    await act(A, 'surrender');
    t = await table(); show(t);
    const a1 = await acct(A);
    log('  account change', +(a1.cc - a0.cc).toFixed(2), 'vipNet change', +(a1.vipNet - a0.vipNet).toFixed(2), 'result', t.seats[2].res);
    done++;
    await sleep(5500 + 1000); await act(A, 'tick');
  }
})();
